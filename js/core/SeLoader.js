/**
 * SeLoader.js
 * 文件加载模块：让用户选文件夹，建立虚拟文件系统，提供统一的读文件接口
 * 依赖：无
 * 暴露：window.SeLoader
 */
(function() {
    'use strict';

    // ========== 内部状态 ==========

    /** @type {Map<string, File>} 虚拟路径 → File 对象 */
    const fileMap = new Map();

    /** @type {Map<string, any>} 缓存已加载的资源，避免重复读取 */
    const cache = new Map();

    /** @type {boolean} 是否已选择文件夹 */
    let ready = false;

    // ========== 选文件夹 ==========

    /**
     * 触发文件夹选择对话框。
     * 返回 Promise，用户选完后 resolve，用户取消则 reject。
     * @returns {Promise<void>}
     */
    function pickFolder() {
        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.webkitdirectory = true; // 关键：允许选文件夹
            input.directory = true; // 兼容旧写法
            input.style.display = 'none';
            document.body.appendChild(input);

            let settled = false;
            let timer = null;

            /** 收尾：保证 Promise 只会被结算一次，并清理监听 */
            function finish(err) {
                if (settled) return;
                settled = true;
                window.removeEventListener('focus', onFocus);
                clearTimeout(timer);
                input.remove();
                if (err) reject(err);
                else resolve();
            }

            /** 真正处理选中的文件 */
            function handleFiles(files) {
                if (!files || files.length === 0) {
                    return finish(new Error('取消选择'));
                }

                fileMap.clear();
                cache.clear();

                for (const file of files) {
                    // webkitRelativePath 形如 "项目根/data/tilesets.json"
                    // 去掉第一层目录名，得到 "data/tilesets.json"
                    const parts = (file.webkitRelativePath || '').split('/');
                    if (parts.length < 2) continue; // 跳过根目录本身
                    const path = parts.slice(1).join('/');
                    fileMap.set(path, file);
                }

                ready = true;
                console.log(`[SeLoader] 已载入 ${fileMap.size} 个文件`);
                finish(null);
            }

            // 1) 标准路径：选完触发 change
            input.addEventListener('change', (e) => handleFiles(e.target.files));

            // 2) 现代浏览器：用户点"取消"会触发 cancel
            input.addEventListener('cancel', () => finish(new Error('取消选择')));

            // 3) 兜底：窗口重新获得焦点后延迟检查（有些浏览器/情况 change 会慢一步）
            function onFocus() {
                clearTimeout(timer);
                timer = setTimeout(() => {
                    if (settled) return;
                    if (input.files && input.files.length > 0) {
                        handleFiles(input.files);
                    } else {
                        finish(new Error('取消选择'));
                    }
                }, 1200);
            }
            window.addEventListener('focus', onFocus);

            try {
                input.click();
            } catch (e) {
                finish(e);
            }
        });
    }

    // ========== 内部工具 ==========

    /**
     * 取 File 对象，找不到就抛错
     * @param {string} path
     * @returns {File}
     */
    function getFile(path) {
        // 路径归一化：去掉开头的 "./" 或 "/"
        const normalized = path.replace(/^\.?\//, '');
        const file = fileMap.get(normalized);
        if (!file) {
            throw new Error(`[SeLoader] 找不到文件: ${path}`);
        }
        return file;
    }

    /**
     * 把 File 读成文本
     * @param {File} file
     * @returns {Promise<string>}
     */
    function readAsText(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsText(file);
        });
    }

    /**
     * 把 File 读成 DataURL（用于图片/音频）
     * @param {File} file
     * @returns {Promise<string>}
     */
    function readAsDataURL(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
    }

    // ========== 对外接口 ==========

    /**
     * 读取 JSON 文件
     * @param {string} path 相对项目根的路径，如 "data/tilesets.json"
     * @returns {Promise<Object>}
     */
    async function loadJSON(path) {
        const key = 'json:' + path;
        if (cache.has(key)) return cache.get(key);

        const file = getFile(path);
        const text = await readAsText(file);
        const json = JSON.parse(text);

        cache.set(key, json);
        return json;
    }

    /**
     * 读取文本文件
     * @param {string} path
     * @returns {Promise<string>}
     */
    async function loadText(path) {
        const key = 'text:' + path;
        if (cache.has(key)) return cache.get(key);

        const file = getFile(path);
        const text = await readAsText(file);

        cache.set(key, text);
        return text;
    }

    /**
     * 读取图片，返回已加载完成的 Image 对象
     * @param {string} path
     * @returns {Promise<HTMLImageElement>}
     */
    async function loadImage(path) {
        const key = 'img:' + path;
        if (cache.has(key)) return cache.get(key);

        const file = getFile(path);
        const dataUrl = await readAsDataURL(file);

        const img = await new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error(`[SeLoader] 图片加载失败: ${path}`));
            image.src = dataUrl;
        });

        cache.set(key, img);
        return img;
    }

    /**
     * 读取音频，返回已加载完成的 Audio 对象
     * @param {string} path
     * @returns {Promise<HTMLAudioElement>}
     */
    async function loadAudio(path) {
        const key = 'audio:' + path;
        if (cache.has(key)) return cache.get(key);

        const file = getFile(path);
        const dataUrl = await readAsDataURL(file);

        const audio = await new Promise((resolve, reject) => {
            const a = new Audio();
            a.addEventListener('canplaythrough', () => resolve(a), {
                once: true
            });
            a.addEventListener('error', () => reject(new Error(`[SeLoader] 音频加载失败: ${path}`)));
            a.src = dataUrl;
            a.load();
        });

        cache.set(key, audio);
        return audio;
    }

    /**
     * 检查文件是否存在
     * @param {string} path
     * @returns {boolean}
     */
    function exists(path) {
        const normalized = path.replace(/^\.?\//, '');
        return fileMap.has(normalized);
    }

    /**
     * 用文本更新内存虚拟文件（编辑器保存后同步给试玩/跳转使用）
     * 会同时清掉该路径的 json/text 缓存，避免读到保存前的旧内容。
     * @param {string} path
     * @param {string} text
     * @param {string} [type]
     */
    function putText(path, text, type) {
        const normalized = path.replace(/^\.?\//, '');
        const mime = type || 'text/plain';
        let obj;
        if (typeof File === 'function') {
            obj = new File([text], normalized.split('/').pop() || 'file', { type: mime });
        } else if (typeof Blob === 'function') {
            obj = new Blob([text], { type: mime });
        } else {
            obj = { text: () => Promise.resolve(String(text)) };
        }
        fileMap.set(normalized, obj);
        cache.delete('json:' + path);
        cache.delete('json:' + normalized);
        cache.delete('text:' + path);
        cache.delete('text:' + normalized);
    }

    /**
     * 列出某目录下所有文件路径
     * @param {string} prefix 如 "data/"
     * @returns {string[]}
     */
    function listFiles(prefix = '') {
        const result = [];
        for (const path of fileMap.keys()) {
            if (path.startsWith(prefix)) result.push(path);
        }
        return result;
    }

    /**
     * 直接接管一份「相对路径 → File」映射。
     * 给 File System Access 用：目录句柄遍历出来的结果直接塞进来，
     * 与 pickFolder() 走 webkitdirectory 时的内部结构完全一致。
     * @param {Map<string, File>|Object<string, File>} map
     */
    function adoptFileMap(map) {
        fileMap.clear();
        cache.clear();
        if (map instanceof Map) {
            for (const [k, v] of map) fileMap.set(k, v);
        } else if (map) {
            for (const k of Object.keys(map)) fileMap.set(k, map[k]);
        }
        ready = true;
        console.log(`[SeLoader] 已载入 ${fileMap.size} 个文件（目录句柄）`);
    }

    /**
     * 用 showDirectoryPicker 选文件夹，拿到可持久化的目录句柄。
     * 需要浏览器支持 File System Access，且必须由用户点击触发。
     * @returns {Promise<FileSystemDirectoryHandle>} 选中的目录句柄
     */
    async function pickFolderFSA() {
        if (!window.DirHandle || !window.DirHandle.supported()) {
            throw new Error('这个浏览器不支持目录句柄');
        }
        const handle = await window.DirHandle.pick();
        const map = await window.DirHandle.walk(handle);
        adoptFileMap(map);
        return handle;
    }

    // ========== 对外暴露 ==========
    window.SeLoader = {
        pickFolder: pickFolder,
        pickFolderFSA: pickFolderFSA,
        adoptFileMap: adoptFileMap,
        loadJSON: loadJSON,
        loadText: loadText,
        loadImage: loadImage,
        loadAudio: loadAudio,
        exists: exists,
        putText: putText,
        listFiles: listFiles,

        // 只读状态
        get isReady() {
            return ready;
        },
        get fileCount() {
            return fileMap.size;
        }
    };
})();
