/**
 * SePlugin —— 插件系统预留接口（只提供注册表/扩展点，不加载具体插件）
 *
 * 设计原则：
 *  1. 所有 register/mount/override/wrap/hide/on/extendSchema 都返回 dispose/off 句柄，宿主可回滚；
 *  2. 插件通过受控 api 使用命令、schema、UI、事件、存储，不直接接触 window.editor 或宿主 DOM；
 *  3. 接口只做最小可用实现，未接入的运行时能力以 WIDGET/PACKAGE/THEME 扩展点占位。
 *
 * 本文件不依赖其他模块，需在所有入口（编辑器/根运行时/移动端）中紧跟 SeConfig 之后加载。
 */
(function (root) {
    'use strict';

    function requireString(v, name) {
        if (typeof v !== 'string' || !v.trim()) throw new Error('[SePlugin] ' + name + ' 必须是非空字符串');
        return v.trim();
    }

    function makeHandle(fn) {
        let done = false;
        function dispose() {
            if (done) return false;
            done = true;
            try { fn(); } catch (e) { console.warn('[SePlugin] dispose 失败', e); }
            return true;
        }
        dispose.dispose = dispose;
        dispose.off = dispose;
        return dispose;
    }

    function callSafe(fn, ctx, args, label) {
        try { return fn.apply(ctx, args || []); } catch (e) {
            console.warn('[SePlugin] ' + (label || '回调') + ' 执行失败', e);
            return undefined;
        }
    }

    // =====================================================================
    // 事件总线（支持优先级，返回 off 句柄）
    // =====================================================================
    const listeners = new Map(); // event -> Map(token -> { handler, priority, seq })

    function on(event, handler, options) {
        const ev = requireString(event, 'event');
        if (typeof handler !== 'function') throw new Error('[SePlugin] on(event, handler) 的 handler 必须是函数');
        const opts = (typeof options === 'number') ? { priority: options }
            : (options && typeof options === 'object' ? options : {});
        const priority = Number.isFinite(Number(opts.priority)) ? Number(opts.priority) : 0;
        const token = ++seq;
        if (!listeners.has(ev)) listeners.set(ev, new Map());
        listeners.get(ev).set(token, { handler, priority, seq: token, once: !!opts.once });
        const handle = makeHandle(function () {
            const m = listeners.get(ev);
            if (!m) return;
            m.delete(token);
            if (!m.size) listeners.delete(ev);
        });
        return handle;
    }

    function once(event, handler, options) {
        const opts = Object.assign({}, (options && typeof options === 'object' ? options : { priority: options }), { once: true });
        const off = on(event, function (payload, meta) {
            off();
            return handler(payload, meta);
        }, opts);
        return off;
    }

    function off(event, handler) {
        const ev = String(event);
        const m = listeners.get(ev);
        if (!m) return false;
        let removed = false;
        if (typeof handler === 'function') {
            for (const [token, rec] of m) {
                if (rec.handler === handler) { m.delete(token); removed = true; }
            }
        } else {
            removed = m.size > 0;
            m.clear();
        }
        if (!m.size) listeners.delete(ev);
        return removed;
    }

    async function emit(event, payload) {
        const ev = String(event);
        const m = listeners.get(ev);
        const out = [];
        if (!m || !m.size) return out;
        const list = Array.from(m.values()).sort(function (a, b) {
            return (b.priority - a.priority) || (a.seq - b.seq);
        });
        for (const rec of list) {
            if (rec.once) {
                const mm = listeners.get(ev);
                if (mm) { mm.delete(rec.seq); if (!mm.size) listeners.delete(ev); }
            }
            try {
                out.push(await rec.handler(payload, { event: ev }));
            } catch (e) {
                console.warn('[SePlugin] 事件 ' + ev + ' 处理失败', e);
                out.push(undefined);
            }
        }
        return out;
    }

    // =====================================================================
    // 受控存储（localStorage 封装，按插件 id 命名空间隔离）
    // =====================================================================
    const memoryStore = new Map();
    function createStorage(pluginId) {
        const prefix = 'seweb:plugin:' + String(pluginId || 'host') + ':';
        function getBackend() {
            try {
                if (typeof root.localStorage !== 'undefined' && root.localStorage) return root.localStorage;
            } catch (e) { /* file:// 等环境可能禁用 */ }
            return null;
        }
        function key(k) { return prefix + String(k); }
        return Object.freeze({
            get: function (k, fallback) {
                const full = key(k);
                try {
                    const ls = getBackend();
                    const raw = ls ? ls.getItem(full) : memoryStore.get(full);
                    if (raw === null || raw === undefined) return fallback;
                    return JSON.parse(raw);
                } catch (e) { return fallback; }
            },
            set: function (k, value) {
                const full = key(k);
                try {
                    const raw = JSON.stringify(value);
                    const ls = getBackend();
                    if (ls) ls.setItem(full, raw !== undefined ? raw : 'null');
                    else memoryStore.set(full, raw !== undefined ? raw : 'null');
                    return true;
                } catch (e) {
                    console.warn('[SePlugin] storage.set 失败', e);
                    return false;
                }
            },
            remove: function (k) {
                const full = key(k);
                try {
                    const ls = getBackend();
                    if (ls) ls.removeItem(full); else memoryStore.delete(full);
                    return true;
                } catch (e) { return false; }
            },
            clear: function () {
                try {
                    const ls = getBackend();
                    if (ls) {
                        const keys = [];
                        for (let i = 0; i < ls.length; i++) {
                            const n = ls.key(i);
                            if (n && n.indexOf(prefix) === 0) keys.push(n);
                        }
                        for (const n of keys) ls.removeItem(n);
                    } else {
                        for (const k of Array.from(memoryStore.keys())) if (k.indexOf(prefix) === 0) memoryStore.delete(k);
                    }
                    return true;
                } catch (e) { return false; }
            },
            keys: function () {
                const out = [];
                try {
                    const ls = getBackend();
                    if (ls) {
                        for (let i = 0; i < ls.length; i++) {
                            const n = ls.key(i);
                            if (n && n.indexOf(prefix) === 0) out.push(n.slice(prefix.length));
                        }
                    } else {
                        for (const k of memoryStore.keys()) if (k.indexOf(prefix) === 0) out.push(k.slice(prefix.length));
                    }
                } catch (e) { /* ignore */ }
                return out;
            }
        });
    }

    // =====================================================================
    // 命令注册表
    // =====================================================================
    let seq = 0;
    const commandContribs = new Map(); // id -> Map(token -> patch)

    function normalizeCommandPatch(input) {
        if (!input || typeof input !== 'object') throw new Error('[SePlugin] registerCommand 需要对象参数');
        const id = requireString(input.id || input.type, 'registerCommand.id');
        const patch = { id };
        const keys = ['name', 'cn', 'group', 'schema', 'fields', 'make', 'summary', 'block', 'custom', 'execute', 'exportStrategy'];
        for (const k of keys) if (input[k] !== undefined) patch[k] = input[k];
        if (Array.isArray(input.schema)) patch.schema = { fields: input.schema };
        if (patch.execute !== undefined && typeof patch.execute !== 'function') {
            throw new Error('[SePlugin] registerCommand.execute 必须是函数');
        }
        return patch;
    }

    function effectiveCommand(id) {
        const m = commandContribs.get(id);
        if (!m || !m.size) return null;
        const out = { id, type: id };
        let sch = null;
        for (const patch of m.values()) {
            if (patch.name !== undefined) out.name = patch.name;
            if (patch.cn !== undefined) out.cn = patch.cn;
            if (patch.group !== undefined) out.group = patch.group;
            if (patch.schema !== undefined) { sch = patch.schema; out.schema = patch.schema; }
            if (patch.fields !== undefined) out.fields = patch.fields;
            if (patch.make !== undefined) out.make = patch.make;
            if (patch.summary !== undefined) out.summary = patch.summary;
            if (patch.block !== undefined) out.block = patch.block;
            if (patch.custom !== undefined) out.custom = patch.custom;
            if (patch.execute !== undefined) out.execute = patch.execute;
            if (patch.exportStrategy !== undefined) out.exportStrategy = patch.exportStrategy;
        }
        const s = (sch && typeof sch === 'object') ? sch : {};
        if (out.fields === undefined) out.fields = s.fields;
        if (out.name === undefined) out.name = out.cn || s.cn || id;
        if (out.cn === undefined) out.cn = out.name;
        if (out.group === undefined) out.group = s.group || '';
        if (out.make === undefined) out.make = s.make;
        if (out.summary === undefined) out.summary = s.summary;
        if (out.block === undefined) out.block = s.block;
        if (out.custom === undefined) out.custom = s.custom;
        out.descriptor = Object.assign({}, s, {
            type: id, id,
            name: out.name, cn: out.cn, group: out.group,
            fields: out.fields, make: out.make, summary: out.summary,
            block: out.block, custom: out.custom
        });
        return out;
    }

    function registerCommand(input) {
        const patch = normalizeCommandPatch(input);
        const id = patch.id;
        if (!commandContribs.has(id)) commandContribs.set(id, new Map());
        const token = ++seq;
        commandContribs.get(id).set(token, patch);
        const handle = makeHandle(function () {
            const m = commandContribs.get(id);
            if (!m) return;
            m.delete(token);
            if (!m.size) commandContribs.delete(id);
        });
        return handle;
    }

    const commands = Object.freeze({
        registerCommand,
        register: registerCommand,
        unregister: function (id) {
            const key = String(id);
            if (!commandContribs.has(key)) return false;
            commandContribs.delete(key);
            return true;
        },
        get: function (id) { return effectiveCommand(String(id)); },
        has: function (id) { return commandContribs.has(String(id)); },
        list: function () {
            const out = [];
            for (const id of commandContribs.keys()) {
                const c = effectiveCommand(id);
                if (c) out.push(c);
            }
            return out;
        },
        clear: function () { commandContribs.clear(); }
    });

    // =====================================================================
    // 数据 schema 扩展（挂接到 DBModel 的字段描述表）
    // =====================================================================
    const schemaRecords = []; // { entityType, fields, options, strategy, token, applied, undo, createdDef, def }
    const strategyStacks = new Map(); // entityType -> [{token, strategy}]
    let dbModelRef = null;

    const KIND_TO_TYPE = {
        text: 'text', textarea: 'textarea', num: 'num', number: 'num',
        bool: 'bool', boolean: 'bool', icon: 'icon', ref: 'ref', mapref: 'mapref',
        slots: 'slots', names: 'names', bools: 'bools', equips: 'equips', btnsc: 'btnsc',
        rows: 'rows', rawjson: 'rawjson', readonly: 'readonly', texts: 'texts'
    };

    const STRATEGY_TYPES = ['fallbackField', 'serialize', 'deserialize', 'sidecarFile'];

    function normalizeStrategy(s) {
        if (!s) return null;
        if (typeof s === 'string') {
            if (STRATEGY_TYPES.indexOf(s) < 0) throw new Error('[SePlugin] 未知 exportStrategy: ' + s);
            return { type: s };
        }
        if (typeof s !== 'object') throw new Error('[SePlugin] exportStrategy 必须是对象或字符串');
        const type = s.type || s.kind;
        if (STRATEGY_TYPES.indexOf(type) < 0) throw new Error('[SePlugin] 未知 exportStrategy: ' + type);
        return Object.assign({}, s, { type });
    }

    function normalizeField(f) {
        if (!f || typeof f !== 'object') throw new Error('[SePlugin] extendSchema 字段必须是对象');
        const k = f.k || f.key;
        if (typeof k !== 'string' || !k.trim()) throw new Error('[SePlugin] extendSchema 字段缺少 k');
        const nf = Object.assign({}, f);
        nf.k = k.trim();
        const rawType = f.type || f.kind;
        nf.type = KIND_TO_TYPE[rawType] || rawType || 'text';
        if (nf.label === undefined) nf.label = f.cn || nf.k;
        return nf;
    }

    function findModelDef(entityType) {
        if (!dbModelRef) return null;
        const lists = [];
        if (Array.isArray(dbModelRef.LIST)) lists.push(dbModelRef.LIST);
        if (Array.isArray(dbModelRef.REFS)) lists.push(dbModelRef.REFS);
        for (const list of lists) {
            for (const d of list) if (d && d.key === entityType) return d;
        }
        return null;
    }

    function applySchemaRecord(rec) {
        if (rec.applied) return;
        let def = findModelDef(rec.entityType);
        if (!def) {
            const opts = rec.options || {};
            def = {
                key: rec.entityType,
                title: opts.title || rec.entityType,
                path: opts.path || ('data/' + rec.entityType + '.json'),
                root: opts.root === undefined ? (opts.kind === 'object' ? null : 'list') : opts.root,
                kind: opts.kind || 'list',
                fields: []
            };
            rec.createdDef = def;
            if (dbModelRef && Array.isArray(dbModelRef.LIST)) dbModelRef.LIST.push(def);
        }
        if (!Array.isArray(def.fields)) def.fields = [];
        rec.def = def;
        rec.undo = [];
        for (const nf of rec.fields) {
            let idx = -1;
            for (let i = 0; i < def.fields.length; i++) {
                if (def.fields[i] && def.fields[i].k === nf.k) { idx = i; break; }
            }
            if (idx >= 0) {
                rec.undo.push({ mode: 'replace', index: idx, previous: def.fields[idx] });
                def.fields[idx] = nf;
            } else {
                rec.undo.push({ mode: 'add', key: nf.k });
                def.fields.push(nf);
            }
        }
        if (rec.strategy) {
            if (!strategyStacks.has(rec.entityType)) strategyStacks.set(rec.entityType, []);
            strategyStacks.get(rec.entityType).push({ token: rec.token, strategy: rec.strategy });
        }
        rec.applied = true;
    }

    function undoSchemaRecord(rec) {
        if (!rec.applied) return;
        const def = rec.def;
        if (def && Array.isArray(def.fields) && Array.isArray(rec.undo)) {
            for (let i = rec.undo.length - 1; i >= 0; i--) {
                const u = rec.undo[i];
                if (u.mode === 'add') {
                    const idx = def.fields.findIndex(function (f) { return f && f.k === u.key; });
                    if (idx >= 0) def.fields.splice(idx, 1);
                } else if (u.mode === 'replace') {
                    if (u.index >= 0 && u.index < def.fields.length) def.fields[u.index] = u.previous;
                }
            }
        }
        if (rec.strategy) {
            const stack = strategyStacks.get(rec.entityType);
            if (stack) {
                const idx = stack.findIndex(function (s) { return s.token === rec.token; });
                if (idx >= 0) stack.splice(idx, 1);
                if (!stack.length) strategyStacks.delete(rec.entityType);
            }
        }
        if (rec.createdDef && dbModelRef && Array.isArray(dbModelRef.LIST)) {
            const idx = dbModelRef.LIST.indexOf(rec.createdDef);
            if (idx >= 0) dbModelRef.LIST.splice(idx, 1);
        }
        rec.undo = [];
        rec.applied = false;
    }

    function extendSchema(entityType, fields, options) {
        requireString(entityType, 'extendSchema.entityType');
        if (!Array.isArray(fields)) throw new Error('[SePlugin] extendSchema(entityType, fields) 的 fields 必须是数组');
        const opts = (options && typeof options === 'object') ? options : {};
        const nfs = fields.map(normalizeField);
        const rec = {
            entityType: entityType.trim(),
            fields: nfs,
            options: opts,
            strategy: normalizeStrategy(opts.exportStrategy),
            token: ++seq,
            applied: false,
            undo: [],
            createdDef: null,
            def: null
        };
        schemaRecords.push(rec);
        if (dbModelRef) applySchemaRecord(rec);
        const handle = makeHandle(function () {
            undoSchemaRecord(rec);
            const idx = schemaRecords.indexOf(rec);
            if (idx >= 0) schemaRecords.splice(idx, 1);
        });
        return handle;
    }

    function attachSchemaModel(model) {
        if (!model) return;
        dbModelRef = model;
        for (const rec of schemaRecords) {
            if (!rec.applied) applySchemaRecord(rec);
        }
    }

    function getEntityDef(entityType) {
        return findModelDef(entityType);
    }

    function listEntityDefs() {
        const out = [];
        const seen = new Set();
        if (dbModelRef) {
            for (const list of [dbModelRef.LIST, dbModelRef.REFS]) {
                if (!Array.isArray(list)) continue;
                for (const d of list) {
                    if (d && d.key && !seen.has(d.key)) { seen.add(d.key); out.push(d); }
                }
            }
        }
        return out;
    }

    function getPluginFieldKeys(entityType) {
        const keys = [];
        const seen = new Set();
        for (const rec of schemaRecords) {
            if (!rec.applied || rec.entityType !== entityType) continue;
            for (const f of rec.fields) {
                if (!seen.has(f.k)) { seen.add(f.k); keys.push(f.k); }
            }
        }
        return keys;
    }

    function getExportStrategy(entityType) {
        const stack = strategyStacks.get(entityType);
        if (!stack || !stack.length) return null;
        return stack[stack.length - 1].strategy;
    }

    function clonePlain(v) {
        if (v === null || v === undefined || typeof v !== 'object') return v;
        try { return JSON.parse(JSON.stringify(v)); } catch (e) { return Array.isArray(v) ? v.slice() : Object.assign({}, v); }
    }

    /**
     * 导出降级/旁路策略：
     *  - compatible（默认）：保持与旧版导出兼容，fallbackField 字段收进单个后备字段；
     *  - full：完整导出，sidecarFile 生成 sidecar 文件，UI 文档写入 UI.json。
     * 返回 { raw, sidecar: {path, data}|null }。
     */
    function applyExportStrategy(entityType, raw, target) {
        const mode = target === 'full' ? 'full' : 'compatible';
        const strategy = getExportStrategy(entityType);
        if (!strategy) return { raw, sidecar: null };
        const keys = getPluginFieldKeys(entityType);
        let out = clonePlain(raw);
        if (!out || typeof out !== 'object') out = raw;
        if (strategy.type === 'fallbackField') {
            if (mode === 'compatible' && keys.length && out && typeof out === 'object' && !Array.isArray(out)) {
                const fb = strategy.fallbackField || 'pluginData';
                const payload = {};
                let has = false;
                for (const k of keys) {
                    if (Object.prototype.hasOwnProperty.call(out, k)) {
                        payload[k] = out[k];
                        delete out[k];
                        has = true;
                    }
                }
                if (has) out[fb] = payload;
            }
            return { raw: out, sidecar: null };
        }
        if (strategy.type === 'sidecarFile') {
            if (mode === 'full') {
                const data = {};
                if (out && typeof out === 'object') {
                    for (const k of keys) if (Object.prototype.hasOwnProperty.call(out, k)) data[k] = out[k];
                }
                return {
                    raw: out,
                    sidecar: { path: strategy.sidecarFile || ('data/' + entityType + '.plugin.json'), data }
                };
            }
            return { raw: out, sidecar: null };
        }
        if (strategy.type === 'serialize' && typeof strategy.serialize === 'function') {
            const r = callSafe(strategy.serialize, strategy, [out, { target: mode, entityType }], 'exportStrategy.serialize');
            if (r !== undefined) {
                if (r && typeof r === 'object' && !Array.isArray(r) && Object.prototype.hasOwnProperty.call(r, 'raw')) {
                    return { raw: r.raw, sidecar: r.sidecar || null };
                }
                if (typeof r === 'string') {
                    return { raw: strategy.fallbackField ? (function () {
                        const copy = clonePlain(out);
                        if (copy && typeof copy === 'object' && !Array.isArray(copy)) copy[strategy.fallbackField || '_plugin'] = r;
                        return copy;
                    })() : out, sidecar: null };
                }
                return { raw: r, sidecar: null };
            }
        }
        return { raw: out, sidecar: null };
    }

    /** 预留加载策略回填（deserialize / fallbackField 反向恢复） */
    function importEntity(entityType, raw, target) {
        const mode = target === 'full' ? 'full' : 'compatible';
        const strategy = getExportStrategy(entityType);
        let out = clonePlain(raw);
        if (!strategy || !out || typeof out !== 'object') return out;
        if ((strategy.type === 'serialize' || strategy.type === 'deserialize' || strategy.type === 'fallbackField') && typeof strategy.deserialize === 'function') {
            const r = callSafe(strategy.deserialize, strategy, [out, { target: mode, entityType }], 'exportStrategy.deserialize');
            if (r !== undefined && r !== null) out = r;
        }
        if (strategy.type === 'fallbackField' && out && typeof out === 'object' && !Array.isArray(out)) {
            const fb = strategy.fallbackField || 'pluginData';
            if (out[fb] && typeof out[fb] === 'object') {
                Object.assign(out, out[fb]);
                delete out[fb];
            }
        }
        return out;
    }

    const schema = Object.freeze({
        attach: attachSchemaModel,
        extendSchema,
        getEntity: getEntityDef,
        listEntities: listEntityDefs,
        getPluginFieldKeys,
        getExportStrategy,
        applyExportStrategy,
        importEntity,
        normalizeField
    });

    // =====================================================================
    // UI 注册表（插槽 / 组件 / 包装 / widget / 主题）
    // =====================================================================
    const uiSlots = new Map(); // name -> { element, entries: Map(token -> node) }
    const componentDefs = new Map(); // id -> { element, render, originalDisplay }
    const componentOverrides = new Map(); // id -> Map(token -> renderer)
    const componentWraps = new Map(); // id -> Map(token -> fn)
    const componentHides = new Map(); // id -> Map(token -> true)
    const widgets = new Map(); // token -> { id, slot, layer, order, render, subscribe, token }
    const stateSubscribers = new Map(); // token -> fn
    const itemActionFilters = new Map(); // token -> (actions, info) => actions
    const uiPackages = new Map([['default', Object.freeze({ id: 'default', title: '原版 UI', render: null })]]);
    const themes = new Map(); // id -> { id, href, options }
    let activePackage = 'default';
    let activeTheme = null;
    let themeLink = null;
    let stateSnapshot = null;

    function defineSlot(name, element) {
        const slotName = requireString(name, 'slot');
        if (!element || typeof element.appendChild !== 'function') throw new Error('[SePlugin] defineSlot(name, element) 需要 DOM 元素');
        let slot = uiSlots.get(slotName);
        if (!slot) { slot = { element: null, entries: new Map() }; uiSlots.set(slotName, slot); }
        slot.element = element;
        for (const [token, node] of slot.entries) {
            if (node && node.parentNode !== element) {
                callSafe(function () { element.appendChild(node); }, null, [], 'slot 挂载');
            }
            void token;
        }
        return makeHandle(function () {
            const s = uiSlots.get(slotName);
            if (s && s.element === element) s.element = null;
        });
    }

    function mount(slotName, node) {
        const name = requireString(slotName, 'mount slot');
        if (!node) throw new Error('[SePlugin] mount(slot, node) 需要节点');
        let slot = uiSlots.get(name);
        if (!slot) { slot = { element: null, entries: new Map() }; uiSlots.set(name, slot); }
        const token = ++seq;
        slot.entries.set(token, node);
        if (slot.element) callSafe(function () { slot.element.appendChild(node); }, null, [], 'mount');
        return makeHandle(function () {
            const s = uiSlots.get(name);
            if (!s) return;
            s.entries.delete(token);
            if (node && node.parentNode) {
                try { node.parentNode.removeChild(node); } catch (e) { /* ignore */ }
            }
        });
    }

    function registerComponent(id, options) {
        const cid = requireString(id, 'registerComponent.id');
        const opts = (options && typeof options === 'object') ? options : {};
        const element = opts.element && typeof opts.element === 'object' ? opts.element : null;
        if (!element && typeof opts.render !== 'function') {
            throw new Error('[SePlugin] registerComponent 需要 element 或 render');
        }
        const previous = componentDefs.get(cid) || null;
        const def = {
            id: cid,
            element,
            render: typeof opts.render === 'function' ? opts.render : null,
            originalDisplay: element && element.style ? element.style.display : ''
        };
        if (previous) def.originalDisplay = previous.originalDisplay;
        componentDefs.set(cid, def);
        applyComponentVisibility(cid);
        return makeHandle(function () {
            if (componentDefs.get(cid) !== def) return;
            if (previous) componentDefs.set(cid, previous);
            else componentDefs.delete(cid);
            applyComponentVisibility(cid);
        });
    }

    function applyComponentVisibility(cid) {
        const def = componentDefs.get(cid);
        if (!def || !def.element || !def.element.style) return;
        const hides = componentHides.get(cid);
        const hidden = !!(hides && hides.size);
        def.element.style.display = hidden ? 'none' : def.originalDisplay;
    }

    function override(componentId, renderer) {
        const cid = requireString(componentId, 'override.componentId');
        if (typeof renderer !== 'function' && !(renderer && typeof renderer === 'object' && (typeof renderer.render === 'function' || typeof renderer.override === 'function'))) {
            throw new Error('[SePlugin] override(componentId, renderer) 的 renderer 必须是函数或 { render }');
        }
        if (!componentOverrides.has(cid)) componentOverrides.set(cid, new Map());
        const token = ++seq;
        componentOverrides.get(cid).set(token, renderer);
        return makeHandle(function () {
            const m = componentOverrides.get(cid);
            if (!m) return;
            m.delete(token);
            if (!m.size) componentOverrides.delete(cid);
        });
    }

    function wrap(componentId, fn) {
        const cid = requireString(componentId, 'wrap.componentId');
        if (typeof fn !== 'function') throw new Error('[SePlugin] wrap(componentId, fn) 的 fn 必须是函数');
        if (!componentWraps.has(cid)) componentWraps.set(cid, new Map());
        const token = ++seq;
        componentWraps.get(cid).set(token, fn);
        return makeHandle(function () {
            const m = componentWraps.get(cid);
            if (!m) return;
            m.delete(token);
            if (!m.size) componentWraps.delete(cid);
        });
    }

    function hide(componentId) {
        const cid = requireString(componentId, 'hide.componentId');
        if (!componentHides.has(cid)) componentHides.set(cid, new Map());
        const token = ++seq;
        componentHides.get(cid).set(token, true);
        applyComponentVisibility(cid);
        return makeHandle(function () {
            const m = componentHides.get(cid);
            if (!m) return;
            m.delete(token);
            if (!m.size) componentHides.delete(cid);
            applyComponentVisibility(cid);
        });
    }

    function renderComponent(componentId, props) {
        const cid = String(componentId);
        const def = componentDefs.get(cid);
        const hides = componentHides.get(cid);
        if (hides && hides.size) return null;
        let node;
        const baseRender = function () {
            if (def) {
                if (def.render) return callSafe(def.render, def, [props || {}], '组件 render');
                return def.element || null;
            }
            return null;
        };
        const ov = componentOverrides.get(cid);
        if (ov && ov.size) {
            const list = Array.from(ov.values());
            const fn = list[list.length - 1];
            if (typeof fn === 'function') node = callSafe(fn, null, [baseRender(), props || {}], '组件 override');
            else if (fn && fn.render) node = callSafe(fn.render, fn, [baseRender(), props || {}], '组件 override');
            else if (fn && fn.override) node = callSafe(fn.override, fn, [baseRender(), props || {}], '组件 override');
        } else {
            node = baseRender();
        }
        const wraps = componentWraps.get(cid);
        if (wraps && wraps.size) {
            for (const fn of wraps.values()) {
                const r = callSafe(fn, null, [function () { return node; }, props || {}], '组件 wrap');
                if (r !== undefined) node = r;
            }
        }
        return node === undefined ? null : node;
    }

    function registerWidget(input) {
        if (typeof input === 'function') input = { render: input };
        if (!input || typeof input !== 'object') throw new Error('[SePlugin] registerWidget 需要对象或函数');
        if (typeof input.render !== 'function') throw new Error('[SePlugin] registerWidget.render 必须是函数');
        const token = ++seq;
        const rec = {
            id: input.id || ('widget-' + token),
            slot: input.slot || 'stage-overlay',
            layer: (input.layer === 'under' || input.layer === 'before') ? 'under' : 'over',
            order: Number.isFinite(Number(input.order)) ? Number(input.order) : 0,
            render: input.render,
            subscribe: typeof input.subscribe === 'function' ? input.subscribe : null,
            token
        };
        widgets.set(token, rec);
        return makeHandle(function () { widgets.delete(token); });
    }

    function listWidgets() {
        return Array.from(widgets.values()).filter(function (w) { return w.layer !== 'none'; });
    }

    function publishState(state) {
        stateSnapshot = state;
        const list = listWidgets().slice().sort(function (a, b) {
            return (a.order - b.order) || (a.token - b.token);
        });
        for (const w of list) {
            if (typeof w.subscribe === 'function') callSafe(w.subscribe, w, [state], 'widget.subscribe');
        }
        for (const fn of Array.from(stateSubscribers.values())) {
            callSafe(fn, null, [state], 'ui.subscribe');
        }
    }

    function subscribe(fn) {
        if (typeof fn !== 'function') throw new Error('[SePlugin] ui.subscribe 需要函数');
        const token = ++seq;
        stateSubscribers.set(token, fn);
        if (stateSnapshot !== null) callSafe(fn, null, [stateSnapshot], 'ui.subscribe 初始状态');
        return makeHandle(function () { stateSubscribers.delete(token); });
    }

    function getState() { return stateSnapshot; }

    // 运行时物品操作过滤：默认动作是 使用/移动/丢弃，插件可返回过滤后的数组
    // （例如只保留 use）。返回空/非法结果时回退默认动作，避免菜单不可用。
    function filterItemActions(actions, info) {
        const base = Array.isArray(actions) ? actions.slice() : [];
        if (!itemActionFilters.size) return base;
        let out = base.slice();
        const allowed = { use: true, move: true, discard: true };
        for (const fn of Array.from(itemActionFilters.values())) {
            const r = callSafe(fn, null, [out.slice(), info || {}], 'ui.itemActions');
            if (!Array.isArray(r)) continue;
            const seen = new Set();
            const next = [];
            for (const a of r) {
                if (!a || typeof a.action !== 'string' || !allowed[a.action] || seen.has(a.action)) continue;
                seen.add(a.action);
                next.push({
                    action: a.action,
                    label: typeof a.label === 'string' && a.label ? a.label : a.action
                });
            }
            if (!next.length) return base;
            out = next;
        }
        return out;
    }

    function registerItemActionFilter(fn) {
        if (typeof fn !== 'function') throw new Error('[SePlugin] registerItemActionFilter 需要函数');
        const token = ++seq;
        itemActionFilters.set(token, fn);
        return makeHandle(function () { itemActionFilters.delete(token); });
    }

    function drawWidgets(ctx, phase, state) {
        const ph = phase === 'under' ? 'under' : 'over';
        const st = state === undefined ? stateSnapshot : state;
        const list = listWidgets().slice().sort(function (a, b) {
            return (a.order - b.order) || (a.token - b.token);
        });
        for (const w of list) {
            if (w.layer !== ph) continue;
            callSafe(w.render, w, [ctx, st, { layer: ph, slot: w.slot, api }], 'widget.render');
        }
    }

    function renderPackage(ctx, phase, state) {
        const pkg = uiPackages.get(activePackage);
        if (!pkg || typeof pkg.render !== 'function') return false;
        callSafe(pkg.render, pkg, [ctx, state, { phase, api }], 'UI 包 render');
        return true;
    }

    function registerPackage(input) {
        if (!input || typeof input !== 'object') throw new Error('[SePlugin] registerPackage 需要对象');
        const id = requireString(input.id || input.name, 'registerPackage.id');
        const rec = { id, title: input.title || id, render: typeof input.render === 'function' ? input.render : null };
        uiPackages.set(id, rec);
        return makeHandle(function () {
            if (id === 'default') return;
            if (uiPackages.get(id) === rec) uiPackages.delete(id);
            if (activePackage === id) activePackage = 'default';
        });
    }

    /** PLUGIN API: 切换运行时 UI 包；返回撤销句柄（恢复原包） */
    function usePackage(id) {
        const next = id === undefined || id === null || id === '' ? 'default' : String(id);
        if (!uiPackages.has(next)) throw new Error('[SePlugin] 未知 UI 包: ' + next);
        const prev = activePackage;
        activePackage = next;
        return makeHandle(function () { activePackage = prev; });
    }

    function shouldSkipDefaultRender() {
        const pkg = uiPackages.get(activePackage);
        return !!(pkg && pkg.id !== 'default' && typeof pkg.render === 'function');
    }

    function activeUIPackage() { return activePackage; }

    function createUIDocument(options) {
        const opts = (options && typeof options === 'object') ? options : {};
        const doc = {
            version: 1,
            package: activePackage,
            theme: activeTheme,
            slots: Array.from(uiSlots.keys()),
            widgets: listWidgets().map(function (w) {
                return { id: w.id, slot: w.slot, layer: w.layer, order: w.order };
            })
        };
        if (opts.data && typeof opts.data === 'object') doc.data = opts.data;
        return doc;
    }

    // 主题注册/启用（动态 <link>，data-theme 作用域隔离，禁用时移除）
    function registerTheme(input) {
        let def;
        if (typeof input === 'string') def = { id: input, href: input };
        else if (input && typeof input === 'object') def = {
            id: requireString(input.id, 'registerTheme.id'),
            href: input.href || (Array.isArray(input.assets) ? input.assets[0] : null),
            assets: input.assets
        };
        else throw new Error('[SePlugin] registerTheme 需要 { id, href }');
        if (!def.href) throw new Error('[SePlugin] registerTheme 缺少 href');
        themes.set(def.id, def);
        return makeHandle(function () {
            if (activeTheme === def.id) disableTheme();
            themes.delete(def.id);
        });
    }

    function disableTheme() {
        if (themeLink && themeLink.parentNode) {
            try { themeLink.parentNode.removeChild(themeLink); } catch (e) { /* ignore */ }
        }
        themeLink = null;
        activeTheme = null;
        const doc = root.document;
        if (doc && doc.documentElement) doc.documentElement.removeAttribute('data-theme');
    }

    function useTheme(id) {
        if (!id) { disableTheme(); return makeHandle(function () { /* noop */ }); }
        const themeId = String(id);
        const def = themes.get(themeId);
        if (!def) throw new Error('[SePlugin] 未知主题: ' + themeId);
        const doc = root.document;
        if (!doc || !doc.head || typeof doc.createElement !== 'function') throw new Error('[SePlugin] useTheme 需要 DOM 环境');
        const prev = activeTheme;
        disableTheme();
        activeTheme = themeId;
        if (doc.documentElement) doc.documentElement.setAttribute('data-theme', themeId);
        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = def.href;
        link.setAttribute('data-plugin-theme', themeId);
        link.setAttribute('data-theme', themeId);
        doc.head.appendChild(link);
        themeLink = link;
        return makeHandle(function () {
            if (activeTheme === themeId) {
                disableTheme();
                if (prev && themes.has(prev)) {
                    try { useTheme(prev); } catch (e) { /* ignore */ }
                }
            }
        });
    }

    const ui = Object.freeze({
        defineSlot,
        mount,
        registerComponent,
        override,
        wrap,
        hide,
        renderComponent,
        registerWidget,
        listWidgets,
        subscribe,
        publishState,
        getState,
        filterItemActions,
        registerItemActionFilter,
        drawWidgets,
        registerPackage,
        usePackage,
        shouldSkipDefaultRender,
        renderPackage,
        activePackage: activeUIPackage,
        createUIDocument,
        registerTheme,
        useTheme,
        disableTheme,
        activeTheme: function () { return activeTheme; }
    });

    // =====================================================================
    // manifest / 类型预留
    // =====================================================================
    const MANIFEST_TYPES = ['theme', 'ui', 'feature', 'bundle'];
    const CONFIG_TYPES = ['text', 'textarea', 'number', 'boolean', 'select'];
    const manifests = new Map(); // id -> manifest

    function normalizeConfigField(raw) {
        if (!raw || typeof raw !== 'object') throw new Error('[SePlugin] manifest.config 字段必须是对象');
        const key = requireString(raw.key, 'manifest.config.key');
        const type = CONFIG_TYPES.indexOf(raw.type) >= 0 ? raw.type : 'text';
        const field = {
            key,
            label: raw.label ? String(raw.label) : key,
            type,
            description: raw.description ? String(raw.description) : ''
        };
        if (type === 'boolean') {
            field.default = raw.default === true;
        } else if (type === 'number') {
            const d = Number(raw.default);
            field.default = Number.isFinite(d) ? d : 0;
            if (raw.min !== undefined && Number.isFinite(Number(raw.min))) field.min = Number(raw.min);
            if (raw.max !== undefined && Number.isFinite(Number(raw.max))) field.max = Number(raw.max);
        } else if (type === 'select') {
            const opts = Array.isArray(raw.options) ? raw.options : [];
            field.options = Object.freeze(opts.map(function (o) {
                if (o && typeof o === 'object') return { value: String(o.value), label: o.label ? String(o.label) : String(o.value) };
                return { value: String(o), label: String(o) };
            }));
            const df = field.options.some(function (o) { return o.value === String(raw.default); })
                ? String(raw.default) : (field.options.length ? field.options[0].value : '');
            field.default = df;
        } else {
            field.default = raw.default == null ? '' : String(raw.default);
        }
        return Object.freeze(field);
    }

    function normalizeManifestConfig(input) {
        if (!Array.isArray(input)) return Object.freeze([]);
        const out = [];
        const seen = new Set();
        for (const raw of input) {
            const f = normalizeConfigField(raw);
            if (seen.has(f.key)) throw new Error('[SePlugin] manifest.config.key 重复: ' + f.key);
            seen.add(f.key);
            out.push(f);
        }
        return Object.freeze(out);
    }

    function validateManifest(input) {
        if (!input || typeof input !== 'object') throw new Error('[SePlugin] manifest 需要对象');
        const id = requireString(input.id, 'manifest.id');
        const type = requireString(input.type, 'manifest.type');
        if (MANIFEST_TYPES.indexOf(type) < 0) throw new Error('[SePlugin] manifest.type 必须是 ' + MANIFEST_TYPES.join('/'));
        const m = {
            id,
            type,
            version: input.version ? String(input.version) : '',
            description: input.description ? String(input.description) : '',
            entry: input.entry || null,
            assets: Array.isArray(input.assets) ? input.assets.slice() : [],
            priority: Number.isFinite(Number(input.priority)) ? Number(input.priority) : 0,
            requires: Array.isArray(input.requires) ? input.requires.slice() : [],
            conflicts: Array.isArray(input.conflicts) ? input.conflicts.slice() : [],
            config: normalizeManifestConfig(input.config),
            name: input.name || id
        };
        return Object.freeze(m);
    }

    function registerManifest(input) {
        const m = validateManifest(input);
        manifests.set(m.id, m);
        return makeHandle(function () {
            if (manifests.get(m.id) === m) manifests.delete(m.id);
        });
    }

    function getManifest(id) { return manifests.get(String(id)) || null; }
    function listManifests() { return Array.from(manifests.values()); }

    // =====================================================================
    // 工程数据适配器（由宿主编辑器注入；插件只能通过受控 api.project 访问）
    // 没有注入时所有方法安全降级为空值，方便在无编辑器环境下加载插件。
    // =====================================================================
    let projectAdapter = null;

    function setProjectAdapter(adapter) {
        projectAdapter = adapter && typeof adapter === 'object' ? adapter : null;
    }

    const project = Object.freeze({
        available: function () { return !!projectAdapter; },
        getDbRaw: function (key) {
            if (!projectAdapter || typeof projectAdapter.getDbRaw !== 'function') return null;
            return projectAdapter.getDbRaw(String(key));
        },
        touchDb: function (key) {
            if (!projectAdapter || typeof projectAdapter.touchDb !== 'function') return false;
            return projectAdapter.touchDb(String(key));
        },
        getProjectKey: function () {
            if (!projectAdapter || typeof projectAdapter.getProjectKey !== 'function') return '';
            return projectAdapter.getProjectKey();
        }
    });

    // =====================================================================
    // 受控 api 对象（不暴露 window.editor / 裸 DOM 入口）
    // =====================================================================
    // 按插件 id 记录它通过受控 api 注册的句柄与事件，便于工作区插件管理卸载/重载。
    const pluginScopes = new Map(); // pid -> { disposers:Set, handlers:Map<event,Set<rec>> }
    const pluginConfigs = new Map(); // pid -> config values
    let pluginHandlerOrder = 0;

    function scopeFor(pid) {
        let s = pluginScopes.get(pid);
        if (!s) { s = { disposers: new Set(), handlers: new Map() }; pluginScopes.set(pid, s); }
        return s;
    }

    function trackHandle(pid, handle) {
        if (typeof handle === 'function') scopeFor(pid).disposers.add(handle);
        return handle;
    }

    function removeScopeRecord(scope, event, rec) {
        const set = scope.handlers.get(event);
        if (!set) return;
        set.delete(rec);
        if (!set.size) scope.handlers.delete(event);
    }

    function trackedOn(pid, event, handler, options, onceOnly) {
        const ev = requireString(event, 'event');
        if (typeof handler !== 'function') throw new Error('[SePlugin] on(event, handler) 的 handler 必须是函数');
        const rawOpts = (typeof options === 'number') ? { priority: options }
            : (options && typeof options === 'object' ? Object.assign({}, options) : {});
        if (onceOnly) rawOpts.once = true;
        const scope = scopeFor(pid);
        const priority = Number.isFinite(Number(rawOpts.priority)) ? Number(rawOpts.priority) : 0;
        const rec = { handler, priority, order: ++pluginHandlerOrder, once: !!rawOpts.once, off: null };
        const base = function (payload, meta) {
            if (rec.once) removeScopeRecord(scope, ev, rec);
            return handler(payload, meta);
        };
        rec.off = on(ev, base, rawOpts);
        if (!scope.handlers.has(ev)) scope.handlers.set(ev, new Set());
        scope.handlers.get(ev).add(rec);
        const dispose = makeHandle(function () {
            if (rec.off) { try { rec.off(); } catch (e) { /* ignore */ } }
            removeScopeRecord(scope, ev, rec);
        });
        scope.disposers.add(dispose);
        return dispose;
    }

    function trackedOff(pid, event, handler) {
        const ev = String(event);
        const scope = pluginScopes.get(String(pid));
        const set = scope && scope.handlers.get(ev);
        if (!set || !set.size) return false;
        let removed = false;
        for (const rec of Array.from(set)) {
            if (typeof handler === 'function' && rec.handler !== handler) continue;
            if (rec.off) { try { rec.off(); } catch (e) { /* ignore */ } }
            removeScopeRecord(scope, ev, rec);
            removed = true;
        }
        return removed;
    }

    async function emitTo(pid, event, payload) {
        const ev = String(event);
        const scope = pluginScopes.get(String(pid));
        const set = scope && scope.handlers.get(ev);
        const out = [];
        if (!set || !set.size) return out;
        const list = Array.from(set).sort(function (a, b) {
            return (b.priority - a.priority) || (a.order - b.order);
        });
        for (const rec of list) {
            if (rec.once) removeScopeRecord(scope, ev, rec);
            try {
                out.push(await rec.handler(payload, { event: ev, pluginId: String(pid) }));
            } catch (e) {
                console.warn('[SePlugin] 事件 ' + ev + ' 处理失败', e);
                out.push(undefined);
            }
        }
        return out;
    }

    function getPluginConfig(pid) {
        return Object.assign({}, pluginConfigs.get(String(pid)) || {});
    }

    function setPluginConfig(pid, values) {
        const id = String(pid);
        const next = Object.assign({}, pluginConfigs.get(id) || {}, (values && typeof values === 'object') ? values : {});
        pluginConfigs.set(id, next);
        return Object.assign({}, next);
    }

    function isPluginLoaded(pid) {
        return pluginScopes.has(String(pid));
    }

    function loadedPlugins() {
        return Array.from(pluginScopes.keys());
    }

    function unloadPlugin(pid) {
        const id = String(pid);
        const scope = pluginScopes.get(id);
        if (!scope) return false;
        for (const set of Array.from(scope.handlers.values())) {
            for (const rec of Array.from(set)) {
                if (rec.off) { try { rec.off(); } catch (e) { /* ignore */ } }
            }
        }
        for (const h of Array.from(scope.disposers).reverse()) {
            try { h(); } catch (e) { /* ignore */ }
        }
        pluginScopes.delete(id);
        pluginConfigs.delete(id);
        return true;
    }

    function createApi(pluginId) {
        const pid = pluginId || 'host';
        scopeFor(pid);
        const api = {
            commands: Object.freeze({
                registerCommand: function (input) { return trackHandle(pid, registerCommand(input)); },
                get: commands.get, has: commands.has, list: commands.list
            }),
            schema: Object.freeze({
                extendSchema: function () { return trackHandle(pid, extendSchema.apply(null, arguments)); },
                getEntity: schema.getEntity, listEntities: schema.listEntities,
                applyExportStrategy: schema.applyExportStrategy, importEntity: schema.importEntity
            }),
            ui: Object.freeze({
                defineSlot: function () { return trackHandle(pid, defineSlot.apply(null, arguments)); },
                mount: function () { return trackHandle(pid, mount.apply(null, arguments)); },
                registerComponent: function () { return trackHandle(pid, registerComponent.apply(null, arguments)); },
                override: function () { return trackHandle(pid, override.apply(null, arguments)); },
                wrap: function () { return trackHandle(pid, wrap.apply(null, arguments)); },
                hide: function () { return trackHandle(pid, hide.apply(null, arguments)); },
                renderComponent,
                registerWidget: function () { return trackHandle(pid, registerWidget.apply(null, arguments)); },
                registerItemActionFilter: function () { return trackHandle(pid, registerItemActionFilter.apply(null, arguments)); },
                subscribe: function () { return trackHandle(pid, subscribe.apply(null, arguments)); },
                getState,
                registerPackage: function () { return trackHandle(pid, registerPackage.apply(null, arguments)); },
                usePackage: function () { return trackHandle(pid, usePackage.apply(null, arguments)); },
                registerTheme: function () { return trackHandle(pid, registerTheme.apply(null, arguments)); },
                useTheme: function () { return trackHandle(pid, useTheme.apply(null, arguments)); }
            }),
            events: Object.freeze({
                on: function (event, handler, options) { return trackedOn(pid, event, handler, options, false); },
                once: function (event, handler, options) { return trackedOn(pid, event, handler, options, true); },
                off: function (event, handler) { return trackedOff(pid, event, handler); }
            }),
            storage: createStorage(pid),
            config: Object.freeze({
                get: function (key) {
                    const cfg = pluginConfigs.get(pid) || {};
                    if (key === undefined) return Object.assign({}, cfg);
                    return Object.prototype.hasOwnProperty.call(cfg, key) ? cfg[key] : undefined;
                },
                set: function (values) {
                    const next = setPluginConfig(pid, values);
                    Promise.resolve(emitTo(pid, 'config:change', { config: Object.assign({}, next) })).catch(function () {});
                    return Object.assign({}, next);
                },
                subscribe: function (handler) { return trackedOn(pid, 'config:change', handler, {}, false); }
            }),
            project
        };
        return Object.freeze(api);
    }

    const api = createApi('host');

    root.SePlugin = Object.freeze({
        version: '1.0.0',
        commands,
        schema,
        ui,
        events: Object.freeze({ on, once, off, emit, emitTo }),
        storage: createStorage('host'),
        createApi,
        api,
        project,
        setProjectAdapter,
        getPluginConfig,
        setPluginConfig,
        isPluginLoaded,
        loadedPlugins,
        unloadPlugin,
        emitTo,
        manifest: Object.freeze({ validate: validateManifest, register: registerManifest, get: getManifest, list: listManifests }),
        themeTypes: MANIFEST_TYPES.slice()
    });
})(typeof window !== 'undefined' ? window : globalThis);
