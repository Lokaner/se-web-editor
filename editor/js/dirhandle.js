/**
 * dirhandle.js — 把目录句柄（工程目录 / 工作区）存进 IndexedDB，刷新后可一键恢复
 *
 * 背景：
 *   <input webkitdirectory> 只能拿到 File 列表，拿不到目录句柄，刷新即丢。
 *   File System Access API 的 FileSystemDirectoryHandle 可以序列化进 IndexedDB，
 *   刷新后取出、检查权限，已授权就直接恢复，未授权用一次点击 requestPermission。
 *
 * 浏览器：Chromium 系（Chrome / Edge）。其余浏览器 supported() 返回 false，
 *         调用方应退回 SeLoader.pickFolder()。
 *
 * 暴露：window.DirHandle
 */
(function () {
    'use strict';

    const DB_NAME = 'seweb-fs';
    const DB_VERSION = 1;
    const STORE = 'handles';
    const KEY = 'project';

    let dbPromise = null;

    function supported() {
        return typeof window.showDirectoryPicker === 'function' && !!window.indexedDB;
    }

    function openDb() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            let req;
            try {
                req = window.indexedDB.open(DB_NAME, DB_VERSION);
            } catch (e) {
                reject(e);
                return;
            }
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('indexedDB 打开失败'));
        });
        return dbPromise;
    }

    /** 在事务里跑一个同步取 store 的函数，返回请求的 result */
    function withStore(mode, fn) {
        return openDb().then((db) => new Promise((resolve, reject) => {
            let tx;
            try {
                tx = db.transaction(STORE, mode);
            } catch (e) {
                reject(e);
                return;
            }
            let request;
            try {
                request = fn(tx.objectStore(STORE));
            } catch (e) {
                reject(e);
                return;
            }
            tx.oncomplete = () => resolve(request ? request.result : undefined);
            tx.onerror = () => reject(tx.error || new Error('indexedDB 事务失败'));
            tx.onabort = () => reject(tx.error || new Error('indexedDB 事务中止'));
        }));
    }

    /**
     * 记住目录句柄（同时记下名字和时间，便于界面提示）。
     * opts.key 省略时为旧的 'project'；工作区用 'workspace'。
     * opts.extra 里的字段会一并存进记录（如 lastProject）。
     */
    function save(handle, opts) {
        if (!handle) return Promise.resolve(false);
        const key = (opts && opts.key) || KEY;
        const extra = (opts && opts.extra) || {};
        return withStore('readwrite', (store) => store.put({
            ...extra,
            handle,
            name: handle.name || '',
            savedAt: Date.now()
        }, key)).then(() => true);
    }

    /** 读取上次记住的句柄：{ handle, name, savedAt } 或 null */
    function load(opts) {
        if (!supported()) return Promise.resolve(null);
        const key = (opts && opts.key) || KEY;
        return withStore('readonly', (store) => store.get(key)).then((rec) => rec || null);
    }

    function clear(opts) {
        if (!supported()) return Promise.resolve();
        const key = (opts && opts.key) || KEY;
        return withStore('readwrite', (store) => store.delete(key)).then(() => true);
    }

    /** 让用户选一个目录（readwrite），返回句柄 */
    function pick(opts) {
        return window.showDirectoryPicker({ id: (opts && opts.id) || 'seweb-project', mode: 'readwrite' });
    }

    function query(handle, mode) {
        if (!handle || typeof handle.queryPermission !== 'function') return Promise.resolve('granted');
        try {
            return handle.queryPermission({ mode: mode || 'readwrite' })
                .catch(() => 'granted');
        } catch (e) {
            return Promise.resolve('granted');
        }
    }

    /** 必须由用户点击触发（浏览器要求 user activation） */
    function request(handle, mode) {
        if (!handle || typeof handle.requestPermission !== 'function') return Promise.resolve('granted');
        try {
            return handle.requestPermission({ mode: mode || 'readwrite' })
                .catch(() => 'denied');
        } catch (e) {
            return Promise.resolve('denied');
        }
    }

    /** 跳过隐藏文件/目录（.git、.DS_Store 之类），其余全部收进来 */
    function visible(name) {
        return !!name && name[0] !== '.';
    }

    /**
     * 递归读取目录，返回 Map<相对路径, File>，与 SeLoader 的 fileMap 同构。
     * 目录句柄遍历失败的文件会被跳过（例如遍历期间被删除）。
     */
    async function walk(handle) {
        const out = new Map();
        async function visit(dir, prefix) {
            for await (const entry of dir.values()) {
                if (!visible(entry.name)) continue;
                const path = prefix ? prefix + '/' + entry.name : entry.name;
                if (entry.kind === 'directory') {
                    await visit(entry, path);
                } else {
                    try {
                        out.set(path, await entry.getFile());
                    } catch (e) {
                        console.warn('[DirHandle] 跳过无法读取的文件:', path, e && e.message);
                    }
                }
            }
        }
        await visit(handle, '');
        return out;
    }

    window.DirHandle = {
        supported,
        pick,
        walk,
        save,
        load,
        clear,
        query,
        request,
        get name() { return KEY; }
    };
})();
