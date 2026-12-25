/**
 * SePluginManager —— 工作区插件管理器
 *
 * 从工作区扫描结果（SeWorkspace.scan / scanMap）读取 plugins/ 下的插件清单与入口脚本：
 *   - 每个插件默认启用，可在「插件管理」里单独启用/禁用；
 *   - manifest.config 声明的配置项会渲染成表单，值按工作区保存在 localStorage
 *     （键：seweb:plugins:<工作区名>）；没有 localStorage 时退回内存；
 *   - 启用时把配置写入 SePlugin，再执行 entry 脚本，并只向该插件派发一次 init；
 *   - 禁用时通过 SePlugin.unloadPlugin(id) 撤销该插件通过受控 api 注册的命令、schema、
 *     插槽、组件、widget、事件与配置订阅；
 *   - 页面对应 editor/js/pluginmanager 的界面由 app.js 负责，本文件只管读取/加载/配置。
 *
 * 依赖：SePlugin（player/core/SePlugin.js）。工作区扫描结果由宿主传入，不直接依赖 DOM。
 * 用法：await SePluginManager.configure(workspaceInfo, { target: 'editor' });
 */
(function (root) {
    'use strict';

    const STORAGE_PREFIX = 'seweb:plugins:';
    const memoryStates = new Map();
    let current = null;
    // current = { info, key, target, state, records, owned:Set<pluginId>, storageKey }

    function pluginId(p) {
        return String((p && (p.id || p.folder || p.name)) || '').trim();
    }

    function pluginKey(p) {
        return String((p && (p.path || p.folder || p.id || p.name)) || '').trim();
    }

    function schemaOf(plugin) {
        const m = plugin && plugin.manifest;
        return (m && Array.isArray(m.config)) ? m.config : [];
    }

    function defaultsFor(schema) {
        const out = {};
        for (const f of schema || []) {
            if (f && f.key) out[f.key] = f.default;
        }
        return out;
    }

    function sanitizeValue(field, value) {
        if (!field) return value;
        if (field.type === 'boolean') {
            if (typeof value === 'string') return value === 'true' || value === '1' || value === 'on';
            return !!value;
        }
        if (field.type === 'number') {
            const n = Number(value);
            if (!Number.isFinite(n)) return field.default;
            return n;
        }
        if (field.type === 'select') {
            const list = Array.isArray(field.options) ? field.options : [];
            const s = String(value);
            return list.some(function (o) { return String(o.value) === s; }) ? value : field.default;
        }
        if (value === null || value === undefined) return '';
        return String(value);
    }

    function resolveConfig(plugin, stored) {
        const schema = schemaOf(plugin);
        const src = (stored && typeof stored === 'object') ? stored : {};
        const out = {};
        for (const f of schema) {
            if (!f || !f.key) continue;
            const has = Object.prototype.hasOwnProperty.call(src, f.key);
            out[f.key] = sanitizeValue(f, has ? src[f.key] : f.default);
        }
        return out;
    }

    function storageKeyFor(info) {
        return STORAGE_PREFIX + encodeURIComponent((info && info.name) || 'workspace');
    }

    function loadState(storageKey) {
        let raw = null;
        try {
            if (root.localStorage) raw = root.localStorage.getItem(storageKey);
        } catch (e) { raw = null; }
        if (!raw) {
            const cached = memoryStates.get(storageKey);
            if (cached) return JSON.parse(JSON.stringify(cached));
            return { version: 1, enabled: {}, config: {} };
        }
        try {
            const obj = JSON.parse(raw);
            if (!obj || typeof obj !== 'object') throw new Error('bad state');
            return {
                version: 1,
                enabled: (obj.enabled && typeof obj.enabled === 'object') ? obj.enabled : {},
                config: (obj.config && typeof obj.config === 'object') ? obj.config : {}
            };
        } catch (e) {
            return { version: 1, enabled: {}, config: {} };
        }
    }

    function saveState() {
        if (!current) return;
        const data = JSON.stringify(current.state);
        memoryStates.set(current.storageKey, JSON.parse(data));
        try {
            if (root.localStorage) root.localStorage.setItem(current.storageKey, data);
        } catch (e) { /* 存储满/禁用时只保留内存态 */ }
    }

    function isEnabled(rec) {
        return current.state.enabled[rec.key] !== false;
    }

    async function readSource(rec) {
        const info = current.info;
        const plugin = rec.plugin;
        const entry = plugin.entry;
        if (!entry) throw new Error('manifest 缺少 entry');
        const base = plugin.path || ('plugins/' + (plugin.folder || ''));
        const rel = base + '/' + String(entry).replace(/^\/+/, '');
        if (info.source === 'fsa') {
            const folder = plugin.handle;
            if (!folder || typeof folder.getFileHandle !== 'function') {
                throw new Error('找不到插件目录句柄（plugins/' + (plugin.folder || '') + '）');
            }
            const fh = await folder.getFileHandle(entry);
            const file = await fh.getFile();
            return await file.text();
        }
        const map = info.workspaceMap;
        if (map) {
            const f = (typeof map.get === 'function') ? map.get(rel) : map[rel];
            if (f === undefined || f === null) throw new Error('找不到插件脚本 ' + rel);
            if (typeof f === 'string') return f;
            if (typeof f.text === 'function') return await f.text();
            throw new Error('插件脚本不是文本文件: ' + rel);
        }
        throw new Error('没有可读取的工作区文件来源');
    }

    async function loadRecord(rec) {
        const P = root.SePlugin;
        const pid = rec.id;
        if (!rec.valid || !pid) { rec.status = 'invalid'; return; }
        if (!P || typeof P.isPluginLoaded !== 'function') { rec.status = 'error'; rec.error = '缺少 SePlugin 插件系统'; return; }
        if (P.isPluginLoaded(pid) && !current.owned.has(pid)) {
            rec.status = 'builtin';
            rec.managed = false;
            rec.error = '';
            return;
        }
        if (current.owned.has(pid)) { rec.status = 'loaded'; rec.managed = true; return; }
        try {
            const source = await readSource(rec);
            if (!String(source).trim()) throw new Error('入口脚本是空的');
            P.setPluginConfig(pid, rec.config);
            const url = 'seweb-plugin://' + (rec.plugin.path || rec.key) + '/' + rec.plugin.entry;
            // eslint-disable-next-line no-new-func
            const run = new Function(String(source) + '\n//# sourceURL=' + url);
            run();
            if (!P.isPluginLoaded(pid)) {
                throw new Error('入口脚本没有调用 SePlugin.createApi("' + pid + '")');
            }
            current.owned.add(pid);
            rec.managed = true;
            rec.status = 'loaded';
            rec.error = '';
            // 插件在加载阶段通过 api.config.set 改过的值同步回配置
            const cfg = P.getPluginConfig ? P.getPluginConfig(pid) : rec.config;
            if (cfg && Object.keys(cfg).length) {
                rec.config = resolveConfig(rec.plugin, Object.assign({}, rec.config, cfg));
                current.state.config[pid] = rec.config;
                saveState();
            }
            if (typeof P.emitTo === 'function') {
                await P.emitTo(pid, 'init', {
                    api: P.api,
                    target: current.target,
                    late: true,
                    plugin: { id: pid, name: rec.name, path: rec.plugin.path || '', folder: rec.plugin.folder || '' },
                    workspace: current.info.name || ''
                });
            }
        } catch (e) {
            const msg = (e && e.message) ? e.message : String(e);
            if (P.isPluginLoaded && P.isPluginLoaded(pid) && !current.owned.has(pid)) {
                // 脚本部分执行后失败：清理它已经注册的内容，避免留下半截插件
                try { P.unloadPlugin(pid); } catch (_) { /* ignore */ }
            }
            rec.status = 'error';
            rec.error = msg;
            rec.managed = true;
            console.warn('[SePluginManager] 加载插件失败: ' + pid + ' — ' + msg);
        }
    }

    function buildRecord(plugin, index) {
        const pid = pluginId(plugin);
        const key = pluginKey(plugin) || (pid + '#' + index);
        const schema = schemaOf(plugin);
        const rec = {
            key,
            id: pid,
            name: plugin.name || pid || plugin.folder || '未命名插件',
            type: plugin.type || '',
            version: plugin.version || '',
            description: plugin.description || '',
            entry: plugin.entry || '',
            path: plugin.path || '',
            folder: plugin.folder || '',
            valid: !!plugin.valid && !!pid && !!plugin.entry,
            error: plugin.error || (!pid ? 'manifest 缺少 id' : (!plugin.entry ? 'manifest 缺少 entry' : '')),
            plugin,
            schema,
            config: resolveConfig(plugin, (current.state.config || {})[pid]),
            enabled: false,
            managed: false,
            status: 'disabled',
            priority: Number(plugin.priority) || 0,
            index
        };
        rec.enabled = rec.valid ? isEnabled(rec) : false;
        if (!rec.valid) rec.status = 'invalid';
        else if (!rec.enabled) rec.status = 'disabled';
        return rec;
    }

    function unloadOwned() {
        const P = root.SePlugin;
        if (!current) return;
        for (const pid of Array.from(current.owned)) {
            if (P && typeof P.unloadPlugin === 'function') {
                try { P.unloadPlugin(pid); } catch (e) { console.warn('[SePluginManager] 卸载失败: ' + pid, e); }
            }
        }
        current.owned.clear();
    }

    async function configure(info, options) {
        if (!info || typeof info !== 'object') throw new Error('SePluginManager.configure 需要工作区扫描结果');
        unloadOwned();
        const opt = options || {};
        const storageKey = storageKeyFor(info);
        const state = loadState(storageKey);
        const plugins = Array.isArray(info.plugins) ? info.plugins.slice() : [];
        const P = root.SePlugin;
        // 工作区是插件来源：如果工作区里提供了页面已经静态加载的同 id 插件，
        // 先卸下静态版本，再按工作区里的清单/脚本与启停状态重新加载（这样也能禁用它）。
        if (P && typeof P.unloadPlugin === 'function' && typeof P.loadedPlugins === 'function') {
            const workspaceIds = new Set(
                plugins
                    .filter(function (p) { return p && p.valid !== false && p.id && p.entry; })
                    .map(function (p) { return String(p.id); })
            );
            for (const pid of Array.from(P.loadedPlugins())) {
                if (pid === 'host' || !workspaceIds.has(pid)) continue;
                try { P.unloadPlugin(pid); } catch (e) { console.warn('[SePluginManager] 卸载内置插件失败: ' + pid, e); }
            }
        }
        current = {
            info,
            key: (info.name || 'workspace') + '|' + (info.source || ''),
            target: opt.target || 'editor',
            state,
            records: [],
            owned: new Set(),
            storageKey
        };
        current.records = plugins.map(buildRecord);
        // 高优先级先加载；同优先级保持工作区扫描顺序
        const order = current.records.slice().sort(function (a, b) {
            return (b.priority - a.priority) || (a.index - b.index);
        });
        for (const rec of order) {
            if (!rec.valid || !rec.enabled) continue;
            await loadRecord(rec);
        }
        saveState();
        return getState();
    }

    function findRecord(keyOrId) {
        if (!current) return null;
        const s = String(keyOrId);
        return current.records.find(function (r) { return r.key === s; })
            || current.records.find(function (r) { return r.id === s; })
            || null;
    }

    function publicRecord(rec) {
        return {
            key: rec.key,
            id: rec.id,
            name: rec.name,
            type: rec.type,
            version: rec.version,
            description: rec.description,
            entry: rec.entry,
            path: rec.path,
            folder: rec.folder,
            valid: rec.valid,
            error: rec.error || '',
            schema: rec.schema,
            config: Object.assign({}, rec.config),
            enabled: rec.enabled,
            managed: rec.managed,
            status: rec.status
        };
    }

    function getPlugins() {
        return current ? current.records.map(publicRecord) : [];
    }

    function getState() {
        return {
            workspace: current ? (current.info.name || '') : '',
            source: current ? (current.info.source || '') : '',
            target: current ? current.target : '',
            storageKey: current ? current.storageKey : '',
            plugins: getPlugins(),
            loaded: current ? Array.from(current.owned) : []
        };
    }

    async function setEnabled(keyOrId, enabled) {
        const rec = findRecord(keyOrId);
        if (!rec) return { ok: false, error: '找不到插件' };
        if (!rec.valid) return { ok: false, error: rec.error || '插件清单无效' };
        if (rec.status === 'builtin') {
            return { ok: false, error: '该插件已由页面内置加载，不能在这里启用/禁用' };
        }
        const want = !!enabled;
        rec.enabled = want;
        current.state.enabled[rec.key] = want;
        saveState();
        const P = root.SePlugin;
        if (!want) {
            if (current.owned.has(rec.id)) {
                if (P && typeof P.unloadPlugin === 'function') P.unloadPlugin(rec.id);
                current.owned.delete(rec.id);
            }
            rec.status = 'disabled';
            rec.error = '';
            rec.managed = true;
            return { ok: true, plugin: publicRecord(rec) };
        }
        rec.status = 'disabled';
        rec.error = '';
        await loadRecord(rec);
        return { ok: rec.status === 'loaded', plugin: publicRecord(rec), error: rec.status === 'loaded' ? '' : rec.error };
    }

    async function setConfig(keyOrId, values) {
        const rec = findRecord(keyOrId);
        if (!rec) return { ok: false, error: '找不到插件' };
        const merged = Object.assign({}, rec.config, values || {});
        rec.config = resolveConfig(rec.plugin, merged);
        current.state.config[rec.id] = rec.config;
        saveState();
        const P = root.SePlugin;
        if (P && typeof P.setPluginConfig === 'function') {
            P.setPluginConfig(rec.id, rec.config);
            if (P.isPluginLoaded && P.isPluginLoaded(rec.id) && typeof P.emitTo === 'function') {
                try { await P.emitTo(rec.id, 'config:change', { config: Object.assign({}, rec.config) }); } catch (e) { /* ignore */ }
            }
        }
        return { ok: true, plugin: publicRecord(rec) };
    }

    async function reload() {
        if (!current) return getState();
        const info = current.info;
        const target = current.target;
        return configure(info, { target });
    }

    function unloadAll() {
        unloadOwned();
        current = null;
    }

    root.SePluginManager = Object.freeze({
        VERSION: '1.0.0',
        STORAGE_PREFIX,
        configure,
        unloadAll,
        reload,
        getState,
        getPlugins,
        setEnabled,
        setConfig,
        defaultsFor,
        resolveConfig
    });
})(typeof window !== 'undefined' ? window : globalThis);
