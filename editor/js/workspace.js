/**
 * workspace.js — 工作区模型
 *
 * 工作区是一个目录，里面约定：
 *   projects/<项目名>/   每个项目一个文件夹（内含 data/ 与 image/）
 *   plugins/<插件名>/    选装插件文件夹（内含 manifest.json）
 *
 * 也兼容旧的“单个工程目录/根目录直接放项目”的工作区，
 * 以及不支持 File System Access API 时的 <input webkitdirectory> 只读模式。
 *
 * 暴露：window.SeWorkspace
 */
(function () {
    'use strict';

    const PROJECTS_DIR = 'projects';
    const PLUGINS_DIR = 'plugins';
    const SYSTEM_PATH = 'data/system.json';
    const MAPINFO_PATH = 'data/mapinfos.json';

    function supported() {
        return typeof window.showDirectoryPicker === 'function';
    }

    function pick() {
        if (!supported()) return Promise.reject(new Error('当前浏览器不支持选择工作区目录，请使用 Chrome / Edge'));
        return window.showDirectoryPicker({ id: 'seweb-workspace', mode: 'readwrite' });
    }

    function visible(name) {
        return !!name && name[0] !== '.';
    }

    function basename(path) {
        const s = String(path || '').replace(/\/+$/, '');
        const i = s.lastIndexOf('/');
        return i >= 0 ? s.slice(i + 1) : s;
    }

    function joinPath(a, b) {
        if (!a) return b;
        if (!b) return a;
        return a.replace(/\/+$/, '') + '/' + b.replace(/^\/+/, '');
    }

    /** 校验项目名（同时也是工作区里的文件夹名） */
    function validateName(raw) {
        const name = String(raw == null ? '' : raw).trim();
        if (!name) return { ok: false, name: '', error: '请输入项目名' };
        if (name.length > 40) return { ok: false, name: '', error: '项目名最多 40 个字符' };
        if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) {
            return { ok: false, name: '', error: '项目名不能包含 \\ / : * ? " < > | 等字符' };
        }
        if (name === '.' || name === '..' || name.startsWith('.') || name.endsWith('.')) {
            return { ok: false, name: '', error: '项目名不能以 . 开头或结尾' };
        }
        return { ok: true, name, error: '' };
    }

    /* ---------------- FSA 目录读取 ---------------- */

    async function getDirByPath(root, path, create) {
        let dir = root;
        for (const part of String(path || '').split('/').filter(Boolean)) {
            dir = await dir.getDirectoryHandle(part, create ? { create: true } : undefined);
        }
        return dir;
    }

    async function dirExists(parent, name) {
        try {
            await parent.getDirectoryHandle(name);
            return true;
        } catch (e) {
            return false;
        }
    }

    async function readDirFile(dir, relPath) {
        const parts = String(relPath).split('/').filter(Boolean);
        let cur = dir;
        for (let i = 0; i < parts.length - 1; i++) cur = await cur.getDirectoryHandle(parts[i]);
        const fh = await cur.getFileHandle(parts[parts.length - 1]);
        return fh.getFile();
    }

    async function readDirText(dir, relPath) {
        const file = await readDirFile(dir, relPath);
        return file.text();
    }

    async function readDirJSON(dir, relPath) {
        return JSON.parse(await readDirText(dir, relPath));
    }

    function validateManifest(input) {
        const P = window.SePlugin;
        if (P && P.manifest && typeof P.manifest.validate === 'function') return P.manifest.validate(input);
        if (!input || typeof input !== 'object') throw new Error('manifest 需要对象');
        if (!input.id) throw new Error('manifest 缺少 id');
        if (!input.type) throw new Error('manifest 缺少 type');
        return input;
    }

    function pluginEntry(folder, manifest, error, path, extra) {
        const m = manifest || {};
        return {
            folder: folder,
            path: path || (PLUGINS_DIR + '/' + folder),
            id: m.id || '',
            name: m.name || m.id || folder,
            type: m.type || '',
            version: m.version || '',
            description: m.description || '',
            entry: m.entry || '',
            manifest: manifest || null,
            valid: !!manifest && !error,
            error: error || '',
            ...(extra || {})
        };
    }

    async function scanPluginsDir(pluginsDir, out) {
        for await (const entry of pluginsDir.values()) {
            if (!visible(entry.name)) continue;
            if (entry.kind === 'directory') {
                const path = PLUGINS_DIR + '/' + entry.name;
                let text = null;
                try {
                    text = await readDirText(entry, 'manifest.json');
                } catch (e) {
                    out.warnings.push('plugins/' + entry.name + ' 缺少 manifest.json，已忽略');
                    continue;
                }
                try {
                    const manifest = validateManifest(JSON.parse(text));
                    out.plugins.push(pluginEntry(entry.name, manifest, '', path, { source: 'fsa', handle: entry }));
                } catch (e) {
                    out.plugins.push(pluginEntry(entry.name, null, e.message || 'manifest.json 无效', path));
                }
            } else if (/\.json$/i.test(entry.name)) {
                const path = PLUGINS_DIR + '/' + entry.name;
                try {
                    const file = await entry.getFile();
                    const manifest = validateManifest(JSON.parse(await file.text()));
                    out.plugins.push(pluginEntry(entry.name.replace(/\.json$/i, ''), manifest, '', path, { source: 'fsa', handle: entry }));
                } catch (e) {
                    out.plugins.push(pluginEntry(entry.name.replace(/\.json$/i, ''), null, e.message || 'manifest.json 无效', path));
                }
            }
        }
    }

    async function inspectProjectDir(dir, folder, path) {
        const system = await readDirJSON(dir, SYSTEM_PATH);
        let mapCount = 0;
        try {
            const info = await readDirJSON(dir, MAPINFO_PATH);
            mapCount = Array.isArray(info.MapList) ? info.MapList.length : 0;
        } catch (e) { /* 地图索引缺失不阻止打开 */ }
        return {
            name: folder,
            folder: folder,
            path: path || '',
            source: 'fsa',
            handle: dir,
            gameName: system.GameName || folder,
            mapCount: mapCount
        };
    }

    async function scan(handle) {
        if (!handle) throw new Error('没有工作区目录');
        const out = {
            name: handle.name || '工作区',
            handle: handle,
            source: 'fsa',
            projects: [],
            plugins: [],
            warnings: []
        };

        // 1. projects/<项目名>/
        let projectsDir = null;
        try { projectsDir = await getDirByPath(handle, PROJECTS_DIR); } catch (e) { /* 还没创建 */ }
        if (projectsDir) {
            for await (const entry of projectsDir.values()) {
                if (entry.kind !== 'directory' || !visible(entry.name)) continue;
                try {
                    out.projects.push(await inspectProjectDir(entry, entry.name, PROJECTS_DIR + '/' + entry.name));
                } catch (e) {
                    out.warnings.push('项目文件夹 ' + PROJECTS_DIR + '/' + entry.name + ' 不是有效工程（缺少 data/system.json），已跳过');
                }
            }
        }

        // 2. 旧布局：工作区根目录本身是一个工程
        try {
            const self = await inspectProjectDir(handle, handle.name || '默认项目', '');
            out.projects.push(self);
        } catch (e) { /* 正常，根目录不是工程 */ }

        // 3. 旧布局：工作区根目录下的散装工程文件夹
        for await (const entry of handle.values()) {
            if (entry.kind !== 'directory' || !visible(entry.name)) continue;
            if (entry.name === PROJECTS_DIR || entry.name === PLUGINS_DIR) continue;
            try {
                const p = await inspectProjectDir(entry, entry.name, entry.name);
                if (!out.projects.some((x) => x.path === p.path)) out.projects.push(p);
            } catch (e) { /* 忽略非工程目录 */ }
        }

        // plugins/<folder>/manifest.json 或 plugins/<name>.json
        let pluginsDir = null;
        try { pluginsDir = await getDirByPath(handle, PLUGINS_DIR); } catch (e) { /* 无插件目录 */ }
        if (pluginsDir) await scanPluginsDir(pluginsDir, out);

        out.projects.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
        return out;
    }

    /* ---------------- webkitdirectory 只读工作区 ---------------- */

    async function mapText(map, path) {
        if (!map.has(path)) throw new Error('缺少文件 ' + path);
        const f = map.get(path);
        if (typeof f === 'string') return f;
        if (f && typeof f.text === 'function') return f.text();
        throw new Error('无法读取文件 ' + path);
    }

    function stripRootPrefix(map, rootName) {
        const prefix = rootName ? rootName.replace(/\/+$/, '') + '/' : '';
        if (!prefix) return map;
        let all = true;
        for (const key of map.keys()) {
            if (!key.startsWith(prefix)) { all = false; break; }
        }
        if (!all) return map;
        const out = new Map();
        for (const [key, val] of map) out.set(key.slice(prefix.length), val);
        return out;
    }

    /**
     * 扫描只读工作区（Map<相对路径, File/Blob/string>）。
     * session 会拿在内存里，项目 entry 通过 workspaceMap 引用它。
     */
    async function scanMap(rawMap, name) {
        let map = rawMap instanceof Map ? rawMap : new Map(Object.keys(rawMap || {}).map((k) => [k, rawMap[k]]));
        map = stripRootPrefix(map, name);
        const out = {
            name: name || '工作区',
            handle: null,
            source: 'map',
            workspaceMap: map,
            projects: [],
            plugins: [],
            warnings: []
        };
        const paths = Array.from(map.keys());

        // 找出所有含 data/system.json 的项目根
        const roots = [];
        for (const p of paths) {
            if (p === SYSTEM_PATH) { roots.push(''); continue; }
            if (p.endsWith('/' + SYSTEM_PATH)) roots.push(p.slice(0, -(SYSTEM_PATH.length + 1)));
        }
        for (const root of roots) {
            const prefix = root ? root + '/' : '';
            let system;
            try { system = JSON.parse(await mapText(map, prefix + SYSTEM_PATH)); } catch (e) { continue; }
            let mapCount = 0;
            try {
                const info = JSON.parse(await mapText(map, prefix + MAPINFO_PATH));
                mapCount = Array.isArray(info.MapList) ? info.MapList.length : 0;
            } catch (e) { /* ignore */ }
            const folder = root ? basename(root) : (out.name || '默认项目');
            out.projects.push({
                name: folder,
                folder: folder,
                path: root,
                source: 'map',
                workspaceMap: map,
                gameName: system.GameName || folder,
                mapCount: mapCount
            });
        }
        out.projects.sort((a, b) => a.name.localeCompare(b.name, 'zh'));

        // 插件：plugins/<folder>/manifest.json 或 plugins/<name>.json
        const pluginNames = new Set();
        for (const p of paths) {
            if (!p.startsWith(PLUGINS_DIR + '/')) continue;
            const rest = p.slice((PLUGINS_DIR + '/').length);
            if (!rest) continue;
            if (rest.endsWith('/manifest.json')) pluginNames.add('dir:' + rest.slice(0, -'/manifest.json'.length));
            else if (!rest.includes('/') && /\.json$/i.test(rest)) pluginNames.add('file:' + rest);
        }
        for (const item of pluginNames) {
            if (item.startsWith('dir:')) {
                const folder = item.slice(4);
                const path = PLUGINS_DIR + '/' + folder;
                try {
                    const manifest = validateManifest(JSON.parse(await mapText(map, path + '/manifest.json')));
                    out.plugins.push(pluginEntry(folder, manifest, '', path, { source: 'map' }));
                } catch (e) {
                    out.plugins.push(pluginEntry(folder, null, e.message || 'manifest.json 无效', path));
                }
            } else {
                const fileName = item.slice(5);
                const path = PLUGINS_DIR + '/' + fileName;
                try {
                    const manifest = validateManifest(JSON.parse(await mapText(map, path)));
                    out.plugins.push(pluginEntry(fileName.replace(/\.json$/i, ''), manifest, '', path, { source: 'map' }));
                } catch (e) {
                    out.plugins.push(pluginEntry(fileName.replace(/\.json$/i, ''), null, e.message || 'manifest.json 无效', path));
                }
            }
        }
        // 有插件脚本文件夹但没有 manifest 的提示
        for (const p of paths) {
            if (!p.startsWith(PLUGINS_DIR + '/')) continue;
            const rest = p.slice((PLUGINS_DIR + '/').length);
            const folder = rest.split('/')[0];
            if (!folder || !rest.includes('/')) continue;
            if (!out.plugins.some((x) => x.folder === folder) && !out.warnings.some((w) => w.includes(folder))) {
                out.warnings.push('plugins/' + folder + ' 缺少 manifest.json，已忽略');
            }
        }
        return out;
    }

    function pickMap() {
        return new Promise((resolve, reject) => {
            if (typeof document === 'undefined') {
                reject(new Error('当前环境无法选择文件夹'));
                return;
            }
            const input = document.createElement('input');
            input.type = 'file';
            input.multiple = true;
            input.webkitdirectory = true;
            input.style.display = 'none';
            let done = false;
            const cleanup = () => { try { input.remove(); } catch (e) { /* ignore */ } };
            input.onchange = () => {
                if (done) return;
                done = true;
                cleanup();
                const files = Array.from(input.files || []);
                if (!files.length) { reject(new Error('已取消选择')); return; }
                const rootName = (files[0].webkitRelativePath || '').split('/')[0] || '';
                const map = new Map();
                for (const f of files) {
                    const rel = String(f.webkitRelativePath || f.name || '').replace(/\\/g, '/');
                    const segs = rel.split('/');
                    if (segs.length < 2) continue;
                    if (rootName && segs[0] !== rootName) continue;
                    const p = segs.slice(1).join('/');
                    if (!p || p.split('/').some((s) => !s || s[0] === '.')) continue;
                    map.set(p, f);
                }
                resolve({ name: rootName || '工作区', map: map });
            };
            input.addEventListener('cancel', () => {
                if (done) return;
                done = true;
                cleanup();
                reject(new Error('已取消选择'));
            }, { once: true });
            document.body.appendChild(input);
            input.click();
        });
    }

    /* ---------------- 打开项目 / 创建项目 ---------------- */

    /** 把工作区里的某个项目读成 SeLoader 所需的相对路径 Map（路径从项目根算起） */
    async function projectFileMap(project) {
        if (!project) throw new Error('没有项目');
        if (project.source === 'fsa' && project.handle) {
            return await window.DirHandle.walk(project.handle);
        }
        const base = project.workspaceMap;
        if (!base) throw new Error('项目文件不可用');
        const prefix = project.path ? project.path.replace(/\/+$/, '') + '/' : '';
        const out = new Map();
        for (const [p, f] of base) {
            if (!prefix || p.startsWith(prefix)) out.set(prefix ? p.slice(prefix.length) : p, f);
        }
        return out;
    }

    function decodeTemplateFile(f) {
        if (typeof f.text === 'string') return f.text;
        if (typeof f.base64 === 'string') {
            const bin = atob(f.base64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes;
        }
        throw new Error('模板文件缺少内容: ' + f.path);
    }

    function templateInfo() {
        const T = window.SeProjectTemplate;
        if (!T || !Array.isArray(T.files)) return null;
        return {
            id: T.id || 'blank',
            name: T.name || '空白示例项目',
            description: T.description || '',
            fileCount: T.files.length
        };
    }

    /**
     * 在工作区内创建新项目：把内置示例项目模板复制到 projects/<name>/。
     * 需要工作区句柄已具备 readwrite 权限。
     */
    async function createProject(workspaceHandle, rawName) {
        if (!supported()) throw new Error('当前浏览器不支持直接写盘，请使用 Chrome / Edge 创建项目');
        if (!workspaceHandle) throw new Error('请先打开工作区');
        const v = validateName(rawName);
        if (!v.ok) throw new Error(v.error);
        const name = v.name;
        const T = window.SeProjectTemplate;
        if (!T || !Array.isArray(T.files) || !T.files.length) throw new Error('内置示例项目模板不可用');

        // 保证工作区具备约定结构
        await workspaceHandle.getDirectoryHandle(PLUGINS_DIR, { create: true });
        const projectsDir = await workspaceHandle.getDirectoryHandle(PROJECTS_DIR, { create: true });
        if (await dirExists(projectsDir, name)) {
            throw new Error('已存在同名项目「' + name + '」，请换个项目名');
        }
        const projectDir = await projectsDir.getDirectoryHandle(name, { create: true });
        let wrote = 0;
        try {
            for (const f of T.files) {
                const rel = String(f && f.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
                const parts = rel.split('/');
                if (!rel || parts.some((p) => !p || p === '..' || p === '.')) {
                    throw new Error('模板路径非法: ' + rel);
                }
                let dir = projectDir;
                for (let i = 0; i < parts.length - 1; i++) {
                    dir = await dir.getDirectoryHandle(parts[i], { create: true });
                }
                const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
                const w = await fh.createWritable();
                try {
                    await w.write(decodeTemplateFile(f));
                } finally {
                    await w.close();
                }
                wrote++;
            }
        } catch (e) {
            try { await projectsDir.removeEntry(name, { recursive: true }); } catch (_) { /* ignore */ }
            throw e;
        }
        const entry = await inspectProjectDir(projectDir, name, PROJECTS_DIR + '/' + name);
        entry.created = true;
        entry.wroteFiles = wrote;
        return entry;
    }

    window.SeWorkspace = {
        PROJECTS_DIR,
        PLUGINS_DIR,
        supported,
        pick,
        validateName,
        scan,
        scanMap,
        pickMap,
        projectFileMap,
        createProject,
        templateInfo,
        nameOf: basename,
        joinPath
    };
})();
