/**
 * app.js —— 手机端编辑器主逻辑
 * 结构：地图画布（MobileMap）+ 全屏列表/表单页 + 底部四页签
 * 数据：复用桌面端的加载器（SeLoader / Tileset / Save / CmdSchema / DBModel / SeSerialize）
 * 设计：不使用浮窗和遮罩弹窗，所有编辑都在整页里完成。
 */
(function () {
    'use strict';

    const $ = window.UI.$;
    const el = window.UI.el;
    const clear = window.UI.clear;
    const toast = window.UI.toast;

    const TILE = 32;
    const BLOCK_TYPES = ['DecideModel', 'LoopModel', 'OptionModel'];

    const state = {
        mapinfos: [],
        system: null,
        tilesets: [],
        tsCache: new Map(),
        current: null,
        selEventId: null,
        selPage: 0,
        selCmd: -1,
        dirty: false,
        dbLoaded: false,
        dbs: {},
        dbKey: null,
        dbIndex: -1,
        refs: {},
        dirHandle: null,
        workspace: null,
        workspaceHandle: null,
        projectEntry: null,
        /* 地图编辑 */
        layer: 0,          // 0 | 1 | 2 | 'events'
        tool: 'pan',       // pan | brush | erase | rect | fill
        brush: 0,          // 当前图块 ID
        undo: [],          // 每项是一笔的 changes 数组
        redo: [],
        newMaps: []        // 本次会话新建、尚未写盘的地图
    };

    /* ================= 小工具 ================= */

    function decodeRLE(rle, total) {
        const out = new Int32Array(total);
        let i = 0;
        if (!Array.isArray(rle)) { out.fill(-1); return out; }
        for (let k = 0; k + 1 < rle.length; k += 2) {
            const val = rle[k];
            const cnt = rle[k + 1];
            for (let j = 0; j < cnt && i < total; j++) out[i++] = val;
        }
        while (i < total) out[i++] = -1;
        return out;
    }

    function ensureParm(cmd, n) {
        if (!Array.isArray(cmd.parm)) cmd.parm = [];
        while (cmd.parm.length < n) cmd.parm.push(0);
        return cmd.parm;
    }

    function defaultPage() {
        return {
            Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
            Pass: 0, FreezeDir: 0, TopLayer: 0,
            run: 1, idle: 1, MoveType: 0, MoveSpeed: 2, MoveFrequency: 2,
            HeadIndex: 0, HeadPath: '',
            CommandList: [],
            MoveRout: { targetID: -1, loop: 0, wait: 0, must: 0, moveList: [], layer: 0, type: 'MoveModel' }
        };
    }

    function currentEvent() {
        const m = state.current;
        if (!m) return null;
        return m.events.find((e) => e.id === state.selEventId) || null;
    }

    function currentPage() {
        const ev = currentEvent();
        if (!ev || !Array.isArray(ev.pages)) return null;
        return ev.pages[state.selPage] || null;
    }

    function markDirty() {
        state.dirty = true;
        const dot = $('dirtyDot');
        if (dot) dot.classList.remove('hidden');
        syncSaveButtons();
    }

    function clearDirty() {
        state.dirty = false;
        const dot = $('dirtyDot');
        if (dot) dot.classList.add('hidden');
        syncSaveButtons();
    }

    /** 顶栏、事件页、数据库条目页的保存按钮同步状态 */
    function syncSaveButtons() {
        for (const b of document.querySelectorAll('.save-btn, #btnSave')) {
            b.disabled = !state.current || !state.dirty;
            b.classList.toggle('dirty', state.dirty);
        }
    }

    /* ================= 多语言插件适配 ================= */

    function langButton(getText) {
        if (!window.SeLanguageEditor || typeof SeLanguageEditor.makeButton !== 'function') return null;
        try {
            return SeLanguageEditor.makeButton({ getText: getText });
        } catch (e) {
            console.warn('[mobile] 多语言按钮创建失败', e);
            return null;
        }
    }

    function appendLangButton(row, getText) {
        const btn = langButton(getText);
        if (!btn) return row;
        btn.classList.add('ml-mobile-btn');
        const ctl = row.querySelector ? row.querySelector('.control') : null;
        if (ctl) ctl.appendChild(btn);
        else row.appendChild(btn);
        return row;
    }

    function isTranslatableDbField(f) {
        return !!f && (f.type === 'text' || f.type === 'textarea') &&
            (f.k === 'GameName' || f.k === 'name' || f.k === 'descript' || f.k === 'describe');
    }

    function systemDbEntry() {
        if (state.dbs.system) return state.dbs.system;
        if (!state.system || !window.DBModel) return null;
        const def = (DBModel.LIST || []).find(function (d) { return d.key === 'system'; });
        if (!def) return null;
        const rawText = JSON.stringify(state.system, null, 2);
        let style = 'json';
        try {
            if (window.SeSerialize && typeof SeSerialize.detect === 'function') style = SeSerialize.detect(rawText);
        } catch (e) { /* ignore */ }
        state.dbs.system = {
            def: def, path: def.path, raw: state.system, rawText: rawText, style: style
        };
        return state.dbs.system;
    }

    function installLanguageProjectAdapter() {
        if (!window.SePlugin || typeof SePlugin.setProjectAdapter !== 'function') return;
        SePlugin.setProjectAdapter({
            getDbRaw: function (key) {
                if (key === 'system') {
                    const entry = systemDbEntry();
                    return entry ? entry.raw : null;
                }
                const entry = state.dbs[key];
                return entry ? entry.raw : null;
            },
            touchDb: function (key) {
                if (key !== 'system') {
                    if (!state.dbs[key]) return false;
                    markDirty();
                    return true;
                }
                const entry = systemDbEntry();
                if (!entry) return false;
                /* 事件变量选择、试玩读取的 system 与插件编辑的保持同一份对象 */
                state.system = entry.raw;
                try {
                    const r = Save.buildDbJson(entry);
                    if (r && typeof r.text === 'string' && window.SeLoader && typeof SeLoader.putText === 'function') {
                        SeLoader.putText(entry.path, r.text, 'application/json');
                    }
                } catch (e) {
                    console.warn('[mobile] 多语言设置同步失败', e);
                }
                markDirty();
                return true;
            },
            getProjectKey: function () {
                if (state.projectEntry) return String(state.projectEntry.path || state.projectEntry.name || 'mobile');
                if (state.workspace) return String(state.workspace.name || 'mobile');
                return 'mobile';
            }
        });
    }

    function setHint(text) {
        const node = $('mapHint');
        if (node) node.textContent = text;
    }

    /* ================= 工程 / 地图 ================= */

    function workspaceReady() {
        return !!(window.SeWorkspace && typeof window.SeWorkspace.scan === 'function');
    }

    /** 把当前 SeLoader.fileMap（当前项目根）读进编辑器；工作区/传统选目录都走这里 */
    async function loadProjectFromLoader() {
        if (window.SeLanguageEditor && typeof SeLanguageEditor.closeAll === 'function') {
            try { SeLanguageEditor.closeAll(); } catch (e) { /* ignore */ }
        }
        if (!SeLoader.exists('data/system.json')) {
            const sample = SeLoader.listFiles('').slice(0, 4).join('、');
            throw new Error('找不到 data/system.json，请选择工作区或游戏根目录' + (sample ? '（' + sample + '…）' : ''));
        }
        const sysText = await SeLoader.loadText('data/system.json');
        const sys = JSON.parse(sysText);
        const infoText = await SeLoader.loadText('data/mapinfos.json');
        const infos = JSON.parse(infoText);
        const tsText = await SeLoader.loadText('data/tilesets.json');
        const tsRaw = JSON.parse(tsText);

        state.system = sys;
        state.mapinfos = infos.MapList || [];
        state.mapinfosRaw = infos;
        state.mapinfosText = infoText;
        state.tilesets = tsRaw.tilesetList || [];
        state.tsCache.clear();
        state.dbs = {};
        state.dbLoaded = false;
        state.current = null;
        state.selEventId = null;
        state.selPage = 0;
        state.selCmd = -1;
        state.undo.length = 0;
        state.redo.length = 0;
        state.newMaps.length = 0;
        clearDirty();

        fillMapSelect();
        const startId = sys.StartMapID;
        const first = state.mapinfos.find((m) => m.MapID === startId) || state.mapinfos[0];
        if (first) await loadMap(first.MapID, true);
        updateSaveUi();
    }

    async function openProject() {
        const btn = $('btnOpen');
        if (!btn || btn.disabled) return;
        btn.disabled = true;
        btn.textContent = '选择中…';
        try {
            if (workspaceReady()) {
                let info;
                try {
                    if (window.SeWorkspace.supported && SeWorkspace.supported()) {
                        const handle = await SeWorkspace.pick();
                        info = await SeWorkspace.scan(handle);
                    } else {
                        const picked = await SeWorkspace.pickMap();
                        info = await SeWorkspace.scanMap(picked.map, picked.name);
                    }
                } catch (e) {
                    toast('已取消选择');
                    return;
                }
                state.workspace = info;
                state.workspaceHandle = info.handle || null;
                await syncWorkspacePlugins(info);
                renderWorkspaceScreen();
                UI.showScreen('screenWorkspace');
                return;
            }
            // 没有工作区脚本时的兼容路径（如裁剪页面）：直接选工程文件夹
            try {
                await SeLoader.pickFolder();
            } catch (e) {
                toast('已取消选择');
                return;
            }
            state.workspace = null;
            state.workspaceHandle = null;
            state.projectEntry = null;
            state.dirHandle = null;
            await loadProjectFromLoader();
            toast('工程已打开：' + (state.mapinfos.length) + ' 张地图');
        } catch (e) {
            console.error(e);
            toast('打开失败：' + e.message, true);
        } finally {
            btn.disabled = false;
            btn.textContent = '打开工程';
        }
    }

    function workspaceEditable(ws) {
        return !!(ws && ws.source === 'fsa' && ws.handle && window.SeWorkspace && SeWorkspace.supported && SeWorkspace.supported());
    }

    async function syncWorkspacePlugins(info) {
        if (!window.SePluginManager || !info) return null;
        try {
            return await SePluginManager.configure(info, { target: 'mobile' });
        } catch (e) {
            console.warn('[plugin] 读取工作区插件失败', e);
            toast('插件加载失败：' + (e && e.message ? e.message : e), true);
            return null;
        }
    }

    async function saveWorkspacePluginConfig(rec, key, value) {
        try {
            const res = await SePluginManager.setConfig(rec.key, { [key]: value });
            if (!res || !res.ok) {
                toast('保存插件配置失败：' + ((res && res.error) || '未知错误'), true);
                return false;
            }
            return true;
        } catch (e) {
            toast('保存插件配置失败：' + (e && e.message ? e.message : e), true);
            return false;
        }
    }

    function renderWorkspacePluginRow(p, managed) {
        const row = el('div', { class: 'ws-plugin' + (p.valid ? '' : ' bad') + (managed && p.enabled === false ? ' off' : '') });
        const head = el('label', { class: 'ws-plugin-head' }, []);
        const cb = el('input', { type: 'checkbox' });
        cb.checked = managed ? (p.enabled !== false && p.status !== 'disabled') : !!p.valid;
        if (!managed || !p.valid || p.status === 'builtin') cb.disabled = true;
        if (managed) {
            cb.addEventListener('change', async () => {
                const res = await SePluginManager.setEnabled(p.key, cb.checked);
                if (!res || !res.ok) {
                    toast('插件「' + (p.name || p.id) + '」' + ((res && res.error) || '操作失败'), true);
                    cb.checked = !cb.checked;
                }
                renderWorkspaceScreen();
            });
        }
        const stateText = managed
            ? (p.status === 'loaded' ? '已启用'
                : p.status === 'disabled' ? '已停用'
                : p.status === 'error' ? '加载失败'
                : p.status === 'builtin' ? '内置'
                : p.valid ? '' : '无效')
            : (p.valid ? '' : '无效');
        head.appendChild(cb);
        head.appendChild(el('span', { class: 'li-main' }, [
            el('span', { class: 'li-name', text: p.name || p.id || p.folder || '未命名插件' }),
            el('span', {
                class: 'li-sub',
                text: (p.valid ? ((p.type || '插件') + (p.version ? ' v' + p.version : '')) : '清单无效')
                    + (p.path ? ' · ' + p.path : '')
                    + (stateText ? ' · ' + stateText : '')
            })
        ]));
        row.appendChild(head);
        if (p.description) row.appendChild(el('div', { class: 'ws-plugin-desc', text: p.description }));
        if (!p.valid && p.error) row.appendChild(el('div', { class: 'ws-plugin-err', text: p.error }));
        if (managed && p.status === 'error' && p.error) row.appendChild(el('div', { class: 'ws-plugin-err', text: p.error }));
        if (managed && p.schema && p.schema.length) {
            const cfg = el('div', { class: 'ws-plugin-config' }, []);
            for (const f of p.schema) {
                const cur = p.config && Object.prototype.hasOwnProperty.call(p.config, f.key) ? p.config[f.key] : f.default;
                const commit = (v) => saveWorkspacePluginConfig(p, f.key, v);
                let control;
                if (f.type === 'boolean') control = UI.check(!!cur, commit);
                else if (f.type === 'select') {
                    const opts = (f.options || []).map((o) => [o.value, o.label != null ? o.label : o.value]);
                    control = UI.select(opts, cur, commit);
                } else if (f.type === 'number') {
                    control = UI.num(cur, commit, { min: f.min, max: f.max });
                } else if (f.type === 'textarea') {
                    control = UI.area(cur, commit);
                } else {
                    control = UI.text(cur, commit);
                }
                cfg.appendChild(UI.field(f.label || f.key, control));
                if (f.description) cfg.appendChild(el('div', { class: 'ws-plugin-field-desc', text: f.description }));
            }
            row.appendChild(cfg);
        }
        return row;
    }

    function renderWorkspaceScreen() {
        const ws = state.workspace;
        if (!ws) return;
        const recs = (window.SePluginManager && typeof SePluginManager.getPlugins === 'function')
            ? SePluginManager.getPlugins() : [];
        const managedPlugins = recs.length > 0;
        const info = $('wsInfo');
        if (info) {
            const bits = [ws.name || '工作区', ws.source === 'fsa' ? '可写' : '只读'];
            bits.push(((ws.projects || []).length) + ' 个项目');
            bits.push(((managedPlugins ? recs.length : (ws.plugins || []).length)) + ' 个插件');
            info.textContent = bits.join(' · ');
        }
        const box = $('wsProjects');
        if (box) {
            clear(box);
            const list = ws.projects || [];
            if (!list.length) {
                box.appendChild(el('div', { class: 'ws-empty', text: '工作区里还没有项目，点右上「新建项目」创建一个。' }));
            }
            for (const p of list) {
                const bits = [p.path || '.', (p.mapCount || 0) + ' 张地图'];
                if (p.gameName && p.gameName !== p.name) bits.push(p.gameName);
                const row = el('button', { class: 'list-item menu-item', type: 'button' }, [
                    el('span', { class: 'li-main' }, [
                        el('span', { class: 'li-name', text: p.name }),
                        el('span', { class: 'li-sub', text: bits.join(' · ') })
                    ]),
                    el('span', { class: 'li-arrow', text: '›' })
                ]);
                row.addEventListener('click', () => openWorkspaceProject(p));
                box.appendChild(row);
            }
        }
        const pbox = $('wsPlugins');
        if (pbox) {
            clear(pbox);
            const list = managedPlugins ? recs : (ws.plugins || []);
            const warnings = ws.warnings || [];
            if (!list.length && !warnings.length) {
                pbox.appendChild(el('div', { class: 'ws-empty', text: '还没有插件（放在 plugins/<插件名>/manifest.json）' }));
            }
            for (const p of list) {
                pbox.appendChild(renderWorkspacePluginRow(p, managedPlugins));
            }
            for (const w of warnings) {
                pbox.appendChild(el('div', { class: 'ws-empty', text: w }));
            }
        }
        const editable = workspaceEditable(ws);
        const btnNew = $('btnWsNew');
        if (btnNew) {
            btnNew.disabled = !editable;
            btnNew.title = editable ? '在工作区里新建项目' : '只读工作区不能新建项目（请用 Chrome / Edge 打开可写工作区）';
        }
        const hint = $('wsHint');
        if (hint) {
            hint.textContent = editable
                ? '工作区目录约定：projects/<项目名>/ 放项目，plugins/<插件名>/manifest.json 放插件；点上面的项目打开。'
                : '当前以只读方式打开工作区（浏览器不支持目录写入），可以打开已有项目，不能新建项目。';
        }
    }

    async function openWorkspaceProject(project, opts) {
        if (!project) return;
        const force = !!(opts && opts.force);
        if (!force && state.dirty && !confirm('当前地图有未保存的修改，切换项目会丢失。继续？')) return;
        try {
            const map = await SeWorkspace.projectFileMap(project);
            SeLoader.adoptFileMap(map);
            state.projectEntry = project;
            state.dirHandle = project.source === 'fsa' && project.handle ? project.handle : null;
            await loadProjectFromLoader();
            UI.resetScreens();
            toast('已打开项目：' + (project.gameName || project.name) + '（' + (state.mapinfos.length) + ' 张地图）');
        } catch (e) {
            console.error(e);
            toast('打开项目失败：' + e.message, true);
        }
    }

    async function refreshWorkspace() {
        const ws = state.workspace;
        if (!ws || !workspaceReady()) return;
        const btn = $('btnWsRefresh');
        if (btn) btn.disabled = true;
        try {
            let info;
            if (ws.source === 'fsa' && ws.handle) info = await SeWorkspace.scan(ws.handle);
            else if (ws.workspaceMap) info = await SeWorkspace.scanMap(ws.workspaceMap, ws.name);
            else return;
            state.workspace = info;
            state.workspaceHandle = info.handle || null;
            await syncWorkspacePlugins(info);
            renderWorkspaceScreen();
        } catch (e) {
            console.error(e);
            toast('刷新工作区失败：' + e.message, true);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    function openNewProjectScreen() {
        if (!workspaceEditable(state.workspace)) {
            toast('只读工作区不能新建项目，请用 Chrome / Edge 打开可写工作区', true);
            return;
        }
        const inp = $('newProjectName');
        if (inp) inp.value = '';
        const info = $('newProjectInfo');
        if (info) {
            const t = (window.SeWorkspace && SeWorkspace.templateInfo) ? SeWorkspace.templateInfo() : null;
            info.textContent = t
                ? ('将写入内置模板「' + (t.name || '空白示例项目') + '」：' + (t.fileCount || 0) + ' 个文件（data/ + image/），含 16×12 示例地图和一个会说话的 NPC。' + (t.description ? ' ' + t.description : ''))
                : '将写入内置示例模板。';
        }
        UI.showScreen('screenNewProject');
        if (inp) { try { inp.focus(); } catch (e) { /* ignore */ } }
    }

    async function createNewProject() {
        const ws = state.workspace;
        if (!workspaceEditable(ws)) {
            toast('当前工作区不可写，不能新建项目', true);
            return;
        }
        const inp = $('newProjectName');
        const v = SeWorkspace.validateName(inp ? inp.value : '');
        if (!v.ok) {
            toast(v.error, true);
            if (inp) inp.focus();
            return;
        }
        const btn = $('btnNewProjectCreate');
        if (btn && btn.disabled) return;
        if (btn) { btn.disabled = true; btn.textContent = '创建中…'; }
        try {
            const entry = await SeWorkspace.createProject(ws.handle, v.name);
            try {
                const info = await SeWorkspace.scan(ws.handle);
                state.workspace = info;
                state.workspaceHandle = info.handle || ws.handle;
                await syncWorkspacePlugins(info);
            } catch (e) { /* 扫描失败不影响打开刚创建的项目 */ }
            await openWorkspaceProject(entry, { force: true });
            toast('已创建项目「' + v.name + '」并打开');
        } catch (e) {
            console.error(e);
            toast('创建失败：' + e.message, true);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = '创建'; }
        }
    }

    function fillMapSelect() {
        const sel = $('mapSelect');
        if (!sel) return;
        clear(sel);
        for (const m of state.mapinfos) {
            sel.appendChild(el('option', { value: String(m.MapID), text: m.MapName || ('地图 ' + m.MapID) }));
        }
        sel.disabled = state.mapinfos.length === 0;
        const cur = state.current;
        if (cur) sel.value = String(cur.id);
    }

    async function loadMap(mapId, initial) {
        const info = state.mapinfos.find((m) => m.MapID === mapId);
        if (!info) return;
        const path = 'data/' + (info.MapPath || ('map' + mapId + '.json'));
        try {
            setHint('正在加载…');
            const rawText = await SeLoader.loadText(path);
            const raw = JSON.parse(rawText);
            const width = raw.Width;
            const height = raw.Height;
            const total = width * height;
            const layers = (raw.md || []).map((r) => decodeRLE(r, total));
            while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));
            const events = (raw.MapEventList || []).map((ev) => ({
                id: ev.Id,
                name: ev.Name || ('Ev' + ev.Id),
                x: ev.Pos % width,
                y: Math.floor(ev.Pos / width),
                pages: ev.PageList || []
            }));

            const ts = await getTileset(raw.TileID);
            const far = await loadFar(raw.FarImg);

            state.current = {
                id: raw.MapID,
                name: info.MapName || ('地图 ' + mapId),
                width, height,
                tilesetId: raw.TileID,
                raw, rawText, layers, events, path
            };
            state.selEventId = null;
            state.selPage = 0;
            state.selCmd = -1;

            if (!initial) clearDirty();
            state.undo.length = 0;
            state.redo.length = 0;
            const sel = $('mapSelect');
            if (sel) sel.value = String(mapId);
            if (window.MobileMap) {
                MobileMap.setMap(state.current, ts, far);
                MobileMap.setLayer(state.layer);
                MobileMap.setTool(state.tool);
                MobileMap.setBrush(state.brush);
            }
            if (window.EvSprite) EvSprite.prepare(state.current, () => { if (window.MobileMap) MobileMap.redraw(); });
            renderEditBar();
            renderPalette();
            setHint((info.MapName || '地图') + ' · ' + width + '×' + height + ' · ' + events.length + ' 个事件');
            updateSaveUi();
        } catch (e) {
            console.error(e);
            toast('地图加载失败：' + e.message, true);
        }
    }

    async function getTileset(id) {
        if (state.tsCache.has(id)) return state.tsCache.get(id);
        let ts = null;
        const raw = state.tilesets.find((t) => t.id === id);
        if (raw) {
            try { ts = await Tileset.load(raw); } catch (e) { console.warn(e); }
        }
        state.tsCache.set(id, ts);
        return ts;
    }

    async function loadFar(name) {
        if (!name) return null;
        try {
            const base = (window.SeConfig && SeConfig.PATH && SeConfig.PATH.parallax) || 'image/parallax/';
            return await SeLoader.loadImage(base + name);
        } catch (e) {
            return null;
        }
    }

    /* ================= 导航 ================= */

    function goTab(name) {
        UI.resetScreens();
        closeDrawer();
        const tabs = document.querySelectorAll('.tabbar .tab');
        for (const t of tabs) t.classList.toggle('active', t.dataset.tab === name);
        if (name === 'map') {
            renderEditBar();
            renderDrawer();
            return;
        }
        if (name === 'events') { UI.showScreen('screenEvents'); renderEvents(); }
        else if (name === 'db') { UI.showScreen('screenDb'); loadAndRenderDbTypes(); }
        renderDrawer();
    }

    /* ================= 事件：右侧抽屉 + sticky 小头 + 二级层 ================= */

    const TRIGGER_NAMES = { 0: '交互', 1: '接触', 3: '并行', 4: '自动' };
    const MOVE_NAMES = ['静止', '徘徊', '追踪', '逃跑', '自定义'];
    const FREEZE_NAMES = ['不锁', '下', '左', '右', '上'];
    const GROUP_TITLES = {
        basic: '基本',
        trigger: '触发与条件',
        pass: '通行与动画',
        move: '自动移动',
        look: '外观'
    };

    /** 事件列表（抽屉） */
    function renderDrawer() {
        const list = $('eventList');
        if (!list) return;
        clear(list);
        const m = state.current;
        const count = $('evCount');
        if (count) count.textContent = m ? (m.events.length + ' 个') : '—';
        if (!m) {
            list.appendChild(el('div', { class: 'page-note', text: '还没有打开地图。先点左上角「打开」。' }));
            return;
        }
        if (!m.events.length) {
            list.appendChild(el('div', { class: 'page-note', text: '这张地图还没有事件，点上面的「＋ 新建事件」。' }));
            return;
        }
        for (const ev of m.events) {
            const thumb = el('canvas', { class: 'row-thumb', width: 28, height: 28 });
            const row = el('button', { class: 'row' + (ev.id === state.selEventId ? ' on' : ''), type: 'button' }, [
                thumb,
                el('span', { class: 'tag', text: '#' + ev.id }),
                el('span', { class: 'grow' }, [
                    el('div', { class: 'name', text: ev.name }),
                    el('div', { class: 'meta', text: '(' + ev.x + ', ' + ev.y + ') · ' + ev.pages.length + ' 页' })
                ]),
                el('span', { class: 'chev', text: '›' })
            ]);
            row.addEventListener('click', () => { openEvent(ev.id); closeDrawer(); });
            list.appendChild(row);
            if (window.EvSprite) EvSprite.thumb(thumb, ev);
        }
    }

    function openDrawer() {
        const d = $('eventDrawer');
        const s = $('drawerScrim');
        if (!d) return;
        renderDrawer();
        d.classList.add('open');
        d.setAttribute('aria-hidden', 'false');
        if (s) s.classList.remove('hidden');
    }

    function closeDrawer() {
        const d = $('eventDrawer');
        const s = $('drawerScrim');
        if (d) { d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); }
        if (s) s.classList.add('hidden');
    }

    function drawerOpen() {
        const d = $('eventDrawer');
        return !!(d && d.classList.contains('open'));
    }

    function openEvent(id) {
        state.selEventId = id;
        state.selPage = 0;
        state.selCmd = -1;
        if (!currentEvent()) return;
        if (window.MobileMap) MobileMap.setSelected(id);
        UI.resetScreens();
        UI.showScreen('screenEvents');
        renderEvents();
    }

    function renderEvents() {
        renderEventHead();
        renderCmdList();
        renderDrawer();
    }

    /** 小头里二级入口的当前值 */
    function groupCells(ev, pg) {
        return [
            ['basic', '基本', '(' + ev.x + ',' + ev.y + ')'],
            ['trigger', '触发', TRIGGER_NAMES[pg.Execute ?? 0] || ('方式 ' + pg.Execute)],
            ['pass', '通行动画', (pg.Pass === 1 ? '可走' : '阻挡') + ' · ' + ((pg.run === 1 || pg.idle === 1) ? '动' : '静')],
            ['move', '移动', MOVE_NAMES[pg.MoveType] || (pg.MoveType ? ('类型 ' + pg.MoveType) : '静止')],
            ['look', '外观', '#' + (pg.HeadIndex ?? 0)]
        ];
    }

    function renderEventHead() {
        const box = $('evHead');
        if (!box) return;
        clear(box);
        const ev = currentEvent();
        const count = $('evCount');
        if (count) count.textContent = state.current ? (state.current.events.length + ' 个') : '—';
        if (!ev) {
            box.appendChild(el('div', { class: 'ev-empty', text: '点右上角「＋」从列表里挑事件，或新建一个。' }));
            return;
        }
        const nameBtn = el('button', { class: 'ev-name', type: 'button', text: ev.name || ('事件 ' + ev.id), title: '改名 / 坐标' });
        nameBtn.addEventListener('click', () => openGroup('basic'));
        box.appendChild(el('div', { class: 'ev-title' }, [
            nameBtn,
            el('span', { class: 'tag', text: '#' + ev.id }),
            el('span', { class: 'ev-pos', text: '(' + ev.x + ',' + ev.y + ') · ' + ev.pages.length + ' 页' })
        ]));

        const tabs = el('div', { class: 'page-tabs' });
        ev.pages.forEach((page, i) => {
            const t = el('button', { class: 'page-tab' + (i === state.selPage ? ' active' : ''), type: 'button', text: '页 ' + (i + 1) });
            t.addEventListener('click', () => { state.selPage = i; state.selCmd = -1; renderEvents(); });
            tabs.appendChild(t);
        });
        const add = el('button', { class: 'page-tab add', type: 'button', text: '＋页' });
        add.addEventListener('click', () => {
            ev.pages.push(defaultPage());
            state.selPage = ev.pages.length - 1;
            markDirty();
            renderEvents();
        });
        tabs.appendChild(add);
        if (ev.pages.length > 1) {
            const rm = el('button', { class: 'page-tab', type: 'button', text: '删页' });
            rm.addEventListener('click', () => {
                if (!confirm('删除第 ' + (state.selPage + 1) + ' 页？')) return;
                ev.pages.splice(state.selPage, 1);
                state.selPage = Math.max(0, Math.min(state.selPage, ev.pages.length - 1));
                markDirty();
                renderEvents();
            });
            tabs.appendChild(rm);
        }
        box.appendChild(tabs);

        const pg = ev.pages[state.selPage];
        if (!pg) return;
        const grid = el('div', { class: 'gbtns' });
        for (const [key, label, value] of groupCells(ev, pg)) {
            const b = el('button', { class: 'gbtn', type: 'button' }, [
                el('b', { text: value }),
                el('span', { text: label })
            ]);
            b.addEventListener('click', () => openGroup(key));
            grid.appendChild(b);
        }
        box.appendChild(grid);
    }

    /* ---- 二级层：只放一组属性 ---- */

    function openGroup(key) {
        state.groupKey = key;
        UI.showScreen('screenEvGroup');
        renderEvGroup();
    }

    function renderEvGroup() {
        const box = $('evGroupBody');
        if (!box) return;
        clear(box);
        const ev = currentEvent();
        const pg = currentPage();
        if (!ev || !pg) { UI.backScreen(); return; }
        const key = state.groupKey || 'trigger';
        const title = GROUP_TITLES[key] || '属性';
        $('evGroupTitle').textContent = title;

        /** 改完就把小头和抽屉一起刷新，保证摘要是最新的 */
        const touched = () => {
            markDirty();
            renderEventHead();
            renderDrawer();
        };

        const nodes = [];
        let lookCanvas = null;
        if (key === 'basic') {
            nodes.push(UI.field('名字', UI.text(ev.name, (v) => { ev.name = v; touched(); })));
            nodes.push(UI.field('X', UI.num(ev.x, (v) => {
                ev.x = Math.max(0, Math.min(state.current.width - 1, v));
                touched();
                if (window.MobileMap) MobileMap.redraw();
            }, { min: 0 })));
            nodes.push(UI.field('Y', UI.num(ev.y, (v) => {
                ev.y = Math.max(0, Math.min(state.current.height - 1, v));
                touched();
                if (window.MobileMap) MobileMap.redraw();
            }, { min: 0 })));
        } else if (key === 'trigger') {
            nodes.push(UI.field('触发方式', UI.select([
                [0, '交互（按 A）'], [1, '接触'], [3, '并行'], [4, '自动']
            ], pg.Execute ?? 0, (v) => { pg.Execute = Number(v); touched(); })));
            nodes.push(UI.field('条件开关', switchSelect(pg.TriggerSwitch, (v) => { pg.TriggerSwitch = v; touched(); })));
            nodes.push(UI.field('条件变量', varSelect(pg.TriggerVarate, (v) => { pg.TriggerVarate = v; touched(); })));
            nodes.push(UI.field('阈值', UI.num(pg.Value ?? 0, (v) => { pg.Value = v; touched(); })));
            nodes.push(UI.field('独立开关', UI.select([
                [-1, '不启用'], [0, 'A'], [1, 'B'], [2, 'C'], [3, 'D']
            ], pg.TriggerInward ?? -1, (v) => { pg.TriggerInward = Number(v); touched(); })));
        } else if (key === 'pass' || key === 'anim') {
            // 阻挡（通行）和自动动画合成一组：都是「这一格怎么站/怎么动」
            state.groupKey = 'pass';
            nodes.push(UI.field('可通过', UI.check(pg.Pass === 1, (v) => { pg.Pass = v ? 1 : 0; touched(); })));
            nodes.push(UI.field('锁定朝向', UI.select(FREEZE_NAMES.map((n, i) => [i, n]), pg.FreezeDir ?? 0,
                (v) => { pg.FreezeDir = Number(v); touched(); })));
            nodes.push(UI.field('顶层显示', UI.check(pg.TopLayer === 1, (v) => { pg.TopLayer = v ? 1 : 0; touched(); })));
            nodes.push(UI.field('移动动画', UI.check(pg.run === 1, (v) => { pg.run = v ? 1 : 0; touched(); })));
            nodes.push(UI.field('待机动画', UI.check(pg.idle === 1, (v) => { pg.idle = v ? 1 : 0; touched(); })));
        } else if (key === 'move') {
            nodes.push(UI.field('类型', UI.select(MOVE_NAMES.map((n, i) => [i, i + ' ' + n]), Math.min(pg.MoveType ?? 0, 4),
                (v) => { pg.MoveType = Number(v); touched(); })));
            nodes.push(UI.field('速度', UI.num(pg.MoveSpeed ?? 2, (v) => { pg.MoveSpeed = v; touched(); }, { min: 0 })));
            nodes.push(UI.field('频率', UI.num(pg.MoveFrequency ?? 2, (v) => { pg.MoveFrequency = v; touched(); }, { min: 0 })));
        } else if (key === 'look') {
            // 行走图预览：小画布先建好，等挂进页面再画（没连上时 EvSprite 不补画）
            lookCanvas = el('canvas', { class: 'sprite-preview', width: 64, height: 64 });
            const repaint = () => { if (window.EvSprite) EvSprite.thumb(lookCanvas, ev); };
            nodes.push(el('div', { class: 'sprite-box', title: '事件第一页的行走图预览' }, [lookCanvas]));
            nodes.push(UI.field('帧号', UI.num(pg.HeadIndex ?? 0, (v) => { pg.HeadIndex = v; repaint(); touched(); }, { min: 0 })));
            nodes.push(UI.field('行走图', UI.text(pg.HeadPath, (v) => { pg.HeadPath = v; repaint(); touched(); }, 'image/character 下的文件名')));
        }
        // 二级层是「只装这一组」的整屏页，标题已经在返回条上，
        // 不再套一层可折叠分组（否则唯一的正文还能被折叠起来）
        if (nodes.length) box.appendChild(el('div', { class: 'sheet-fields' }, nodes));

        // 画布要连上 DOM 之后再画（EvSprite 会跳过还没挂载的画布）
        if (lookCanvas && window.EvSprite) EvSprite.thumb(lookCanvas, ev);

        if (key === 'basic') {
            const del = el('button', { class: 'btn block', type: 'button', style: 'margin-top:10px;color:#8a1f1f' }, ['删除这个事件']);
            del.addEventListener('click', deleteEvent);
            box.appendChild(del);
            box.appendChild(el('div', { class: 'page-note', text: '改完直接返回即可，改动会随「保存」写回工程。' }));
        }
    }

    function switchSelect(value, onChange) {
        const names = (state.system && state.system.Switches) || [];
        const opts = [[-1, '不启用']];
        names.forEach((n, i) => opts.push([i, i + ' ' + (n || '开关' + i)]));
        return UI.select(opts, value ?? -1, (v) => onChange(Number(v)));
    }

    function varSelect(value, onChange) {
        const names = (state.system && state.system.Variables) || [];
        const opts = [[-1, '不启用']];
        names.forEach((n, i) => opts.push([i, i + ' ' + (n || '变量' + i)]));
        return UI.select(opts, value ?? -1, (v) => onChange(Number(v)));
    }

    /* ================= 指令（挂在事件板块下半） ================= */

    function renderCmdList() {
        const list = $('evCmds');
        if (!list) return;
        clear(list);
        const ev = currentEvent();
        const pg = currentPage();
        if (!ev || !pg) {
            const box = $('cmdAddBox');
            if (box) box.classList.add('hidden');
            list.appendChild(el('div', { class: 'page-note', text: '先在右上角「＋」里选一个事件。' }));
            return;
        }
        const cmds = pg.CommandList || (pg.CommandList = []);

        const head = el('div', { class: 'cmd-head' }, [
            el('span', { class: 'cmd-head-title', text: '指令 · ' + (state.selPage + 1) + '/' + ev.pages.length + ' 页 · ' + cmds.length + ' 条' })
        ]);
        const addToggle = el('button', { class: 'btn', type: 'button', text: '＋ 指令' });
        addToggle.addEventListener('click', toggleCmdAdd);
        head.appendChild(addToggle);
        list.appendChild(head);

        if (!cmds.length) {
            list.appendChild(el('div', { class: 'cmd-empty', text: '这一页还没有指令，点「＋ 指令」插入。' }));
        } else {
            const box2 = el('div', { class: 'cmd-list' });
            for (let i = 0; i < cmds.length; i++) {
                const cmd = cmds[i];
                const def = window.CmdSchema && CmdSchema.get ? CmdSchema.get(cmd.type) : null;
                const cn = def ? (def.cn || cmd.type) : cmd.type.replace(/Model$/, '');
                const summary = (window.CmdSchema && CmdSchema.summary) ? (safeSummary(cmd) || '') : '';
                const layer = cmd.layer || 0;
                const isElse = cmd.type === 'ElseModel';
                const row = el('button', {
                    class: 'cmd-row' + (def && def.block ? ' block' : '') + (isElse ? ' else' : ''),
                    type: 'button'
                }, [
                    el('span', { class: 'bar-lv', text: String(layer) }),
                    el('span', { class: 'txt' }, [
                        el('span', { class: 'type', text: cn }),
                        el('span', { class: 'sum', text: summary || '（无参数）' })
                    ])
                ]);
                row.addEventListener('click', () => openCmd(i));
                box2.appendChild(row);
            }
            list.appendChild(box2);
        }
    }

    function safeSummary(cmd) {
        try { return CmdSchema.summary(cmd); } catch (e) { return ''; }
    }

    function openCmd(index) {
        state.selCmd = index;
        UI.showScreen('screenCmd');
        renderCmdForm();
    }

    function renderCmdForm() {
        const box = $('cmdForm');
        if (!box) return;
        clear(box);
        const pg = currentPage();
        if (!pg) return;
        const cmds = pg.CommandList || [];
        const cmd = cmds[state.selCmd];
        if (!cmd) { UI.backScreen(); return; }
        $('cmdTitle').textContent = (window.CmdSchema && CmdSchema.get && CmdSchema.get(cmd.type) ? CmdSchema.get(cmd.type).cn : cmd.type);

        // 层级 / 摘要
        box.appendChild(UI.group('基本', true, [
            UI.field('类型', el('div', { class: 'control', style: 'font-weight:600', text: cmd.type })),
            UI.field('层级', UI.num(cmd.layer || 0, (v) => { cmd.layer = v; markDirty(); }, { min: 0, max: 9 }))
        ]));

        const special = buildSpecial(cmd);
        if (special) {
            box.appendChild(special);
        } else {
            const fgroup = el('div', {});
            const fields = (window.CmdSchema && CmdSchema.fields) ? CmdSchema.fields(cmd) : [];
            if (!fields.length) {
                const ta = UI.area(JSON.stringify(cmd, null, 2), (v) => {
                    try {
                        const obj = JSON.parse(v);
                        Object.keys(cmd).forEach((k) => delete cmd[k]);
                        Object.assign(cmd, obj);
                        markDirty();
                        toast('已按 JSON 写回');
                    } catch (e) { toast('JSON 解析失败：' + e.message, true); }
                });
                fgroup.appendChild(UI.field('原始 JSON', ta, { col: true }));
            } else {
                for (const f of fields) {
                    fgroup.appendChild(cmdField(cmd, f));
                }
            }
            box.appendChild(UI.group('参数', true, [fgroup]));
        }

        // 未知类型的原始 JSON 兜底
        if (!special && !(window.CmdSchema && CmdSchema.fields && CmdSchema.fields(cmd).length)) {
            // 已在上面用 JSON 处理
        }
        const note = el('div', { class: 'page-note', text: '保存时会写回当前地图；改完记得点右上角「保存」。' });
        box.appendChild(note);
    }

    function cmdField(cmd, f) {
        const getVal = () => (f.p !== undefined ? (ensureParm(cmd, f.p + 1)[f.p]) : cmd[f.key]);
        const setVal = (v) => {
            if (f.p !== undefined) ensureParm(cmd, f.p + 1)[f.p] = v;
            else cmd[f.key] = v;
            markDirty();
        };
        const cur = getVal();
        if (f.kind === 'bool') return UI.field(f.label || ('参数 ' + f.p), UI.check(!!cur, (v) => setVal(v ? 1 : 0)));
        if (f.kind === 'event') {
            const opts = [[-1, '本事件'], [0, '主角']];
            ((state.current && state.current.events) || []).forEach((ev) => {
                if (!ev || ev.id === 0 || ev.id === -1) return;
                opts.push([ev.id, ev.name || ('事件 ' + ev.id)]);
            });
            const val = cur == null ? 0 : Number(cur);
            if (!opts.some((o) => Number(o[0]) === val)) {
                opts.push([val, val === -1 ? '本事件' : (val === 0 ? '主角' : '事件 ' + val)]);
            }
            return UI.field(f.label || '对象', UI.select(opts, val, (v) => setVal(Number(v))));
        }
        if (f.kind === 'select') {
            const opts = (f.options || []).map((o) => (Array.isArray(o) ? o : [o, String(o)]));
            return UI.field(f.label || ('参数 ' + f.p), UI.select(opts, cur ?? 0, (v) => setVal(Number(v))));
        }
        if (f.kind === 'var') {
            const opts = [[-1, '不启用']];
            ((state.system && state.system.Variables) || []).forEach((n, i) => opts.push([i, i + ' ' + (n || '变量' + i)]));
            return UI.field(f.label || ('变量'), UI.select(opts, cur ?? -1, (v) => setVal(Number(v))));
        }
        if (f.kind === 'textarea' || f.kind === 'list') {
            const isList = f.kind === 'list';
            let lines = isList
                ? (Array.isArray(cur) ? cur.slice() : (cur == null ? [] : String(cur).split('\n').filter((s) => s !== '')))
                : [];
            const textValue = isList ? lines.join('\n') : (cur == null ? '' : String(cur));
            const area = UI.area(textValue, (v) => {
                if (isList) {
                    lines = v.split('\n').filter((s) => s !== '');
                    setVal(lines.slice());
                } else {
                    setVal(v);
                }
            });
            const row = UI.field(f.label || ('参数 ' + f.p), area, { col: true });
            if (!isList) return appendLangButton(row, () => area.value);
            const listBox = el('div', { class: 'ml-mobile-options' });
            const refreshListButtons = () => {
                clear(listBox);
                lines.forEach((line, idx) => {
                    if (String(line).trim() === '') return;
                    const btn = langButton(() => String(lines[idx] == null ? '' : lines[idx]));
                    if (!btn) return;
                    btn.classList.add('ml-mobile-btn');
                    listBox.appendChild(el('div', { class: 'ml-mobile-option' }, [
                        el('span', { class: 'ml-mobile-option-text', text: (idx + 1) + '. ' + line }),
                        btn
                    ]));
                });
            };
            area.addEventListener('input', () => {
                lines = area.value.split('\n').filter((s) => s !== '');
                refreshListButtons();
            });
            refreshListButtons();
            const ctl = row.querySelector ? row.querySelector('.control') : null;
            if (ctl) ctl.appendChild(listBox);
            else row.appendChild(listBox);
            return row;
        }
        if (f.kind === 'num') return UI.field(f.label || ('参数 ' + f.p), UI.num(cur ?? 0, (v) => setVal(v), { min: f.min, max: f.max }));
        const inp = UI.text(cur, (v) => setVal(v));
        return appendLangButton(UI.field(f.label || ('参数 ' + f.p), inp), () => inp.value);
    }

    /** 对话 / 图片：手机端专用简版表单 */
    function buildSpecial(cmd) {
        if (cmd.type === 'DialogModel') {
            const p = cmd;
            const place = p.place ?? 0;
            const base = place % 4;
            const paused = place < 4;
            let body = null;
            const box = el('div', {});
            const modeSel = UI.select([[0, '对话'], [1, '顶部'], [2, '中部'], [3, '底部']], base, (v) => {
                const next = Number(v);
                p.place = next + (paused ? 0 : 4);
                markDirty();
                renderCmdForm();
            });
            const pausedBox = UI.check(paused, (v) => {
                p.place = base + (v ? 0 : 4);
                markDirty();
            });
            const contentArea = UI.area(p.content ?? '', (v) => { p.content = v; markDirty(); });
            const fields = [
                UI.field('模式', modeSel),
                UI.field('是否暂停', pausedBox),
                UI.field('打字间隔', UI.num(p.speed ?? 2, (v) => { p.speed = v; markDirty(); }, { min: 0, max: 10 })),
                UI.field('显示背景', UI.check(p.showBg === 1, (v) => { p.showBg = v ? 1 : 0; markDirty(); }))
            ];
            if (base === 0) {
                const evs = (state.current && state.current.events) || [];
                const opts = evs.map((e) => [e.id, '#' + e.id + ' ' + e.name]);
                opts.unshift([0, '主角']);
                fields.splice(1, 0, UI.field('说话对象', UI.select(opts, p.targetID ?? 0, (v) => { p.targetID = Number(v); markDirty(); })));
            }
            fields.push(appendLangButton(UI.field('内容', contentArea, { col: true }), () => contentArea.value));
            body = UI.group('对话', true, fields);
            box.appendChild(body);
            return box;
        }
        if (cmd.type === 'PhotoModel') {
            const p = ensureParm(cmd, 13);
            const modeOpts = [[0, '显示'], [1, '动画'], [2, '隐藏']];
            const op = p[0] ?? 0;
            const fields = [
                UI.field('模式', UI.select(modeOpts, op, (v) => { p[0] = Number(v); markDirty(); renderCmdForm(); })),
                UI.field('编号', UI.num(p[1] ?? 0, (v) => { p[1] = v; markDirty(); }, { min: 0 }))
            ];
            if (op === 2) {
                // 隐藏只要编号
            } else {
                if (op === 0) {
                    fields.push(UI.field('图片文件', UI.text(cmd.path || '', (v) => { cmd.path = v; markDirty(); }, 'image/picture 下的文件名')));
                } else {
                    fields.push(UI.field('时间（帧）', UI.num(p[7] ?? 0, (v) => { p[7] = v; markDirty(); }, { min: 1 })));
                }
                const anchorOpts = [['左上'], ['中上'], ['右上'], ['左中'], ['中心'], ['右中'], ['左下'], ['中下'], ['右下']].map((x, i) => [i, x[0]]);
                fields.push(UI.field('锚点', UI.select(anchorOpts, p[6] ?? 4, (v) => { p[6] = Number(v); markDirty(); })));
                fields.push(UI.field('位置 X', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); })));
                fields.push(UI.field('位置 Y', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); })));
                fields.push(UI.field('缩放 X', UI.num(p[4] ?? 100, (v) => { p[4] = v; markDirty(); }, { min: 1 })));
                fields.push(UI.field('缩放 Y', UI.num(p[5] ?? 100, (v) => { p[5] = v; markDirty(); }, { min: 1 })));
                fields.push(UI.field('转动 (°)', UI.num(p[8] ?? 0, (v) => { p[8] = v; markDirty(); }, { min: 0, max: 359 })));
            }
            const box = el('div', {});
            box.appendChild(UI.group('图片', true, fields));
            return box;
        }
        if (cmd.type === 'PictureModel') {
            const p = ensureParm(cmd, 6);
            const op = Number(p[0]) || 0;
            const eventOptions = () => {
                const opts = [[-1, '本事件'], [0, '主角']];
                const evs = (state.current && state.current.events) || [];
                for (const e of evs) opts.push([e.id, '#' + e.id + ' ' + e.name]);
                return opts;
            };
            const eventSel = (cur, onChange) => {
                const val = cur == null ? 0 : Number(cur);
                const opts = eventOptions();
                if (!opts.some(([id]) => Number(id) === val)) {
                    opts.push([val, val === -1 ? '本事件' : (val === 0 ? '主角' : '事件 ' + val + '（未找到）')]);
                }
                return UI.select(opts, val, (v) => onChange(Number(v)));
            };
            const fields = [
                UI.field('模式', UI.select([[0, '跟随'], [1, '特写'], [2, '切换'], [3, '色调'], [4, '闪烁'], [5, '震动'], [6, '（模式 6）']], op, (v) => {
                    const n = Number(v) || 0;
                    p[0] = n;
                    if (n === 1 && !(p[5] >= 0)) p[5] = 10;
                    if (n === 4 && !(p[4] >= 1)) p[4] = 100;
                    if (n === 5) {
                        if (!(p[2] >= 1 && p[2] <= 9)) p[2] = 5;
                        if (!(p[3] >= 1 && p[3] <= 9)) p[3] = 4;
                        if (!(p[4] >= 0 && p[4] <= 3)) p[4] = 2;
                        if (!(p[5] > 0)) p[5] = 27;
                        p[1] = 0;
                    }
                    markDirty();
                    renderCmdForm();
                }))
            ];
            let title = '画面';
            let note = '';
            if (op === 0) {
                title = '画面跟随';
                fields.push(UI.field('目标', eventSel(p[1] ?? 0, (v) => { p[1] = v; markDirty(); })));
                fields.push(UI.field('时间(帧)', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); }, { min: 0 })));
            } else if (op === 1) {
                title = '画面特写';
                fields.push(UI.field('级别', UI.select([[0, '近'], [1, '中'], [2, '远']], Math.max(0, Math.min(2, Number(p[1]) || 0)), (v) => { p[1] = Number(v); markDirty(); })));
                fields.push(UI.field('等待结束', UI.check(!!p[4], (v) => { p[4] = v ? 1 : 0; markDirty(); })));
                fields.push(UI.field('时长(帧)', UI.num(p[5] ?? 0, (v) => { p[5] = v; markDirty(); }, { min: 0 })));
                note = '级别 0 近 / 1 中 / 2 远。原版倍数尚未实机确认，引擎暂按 2× / 1.5× / 1× 处理。';
            } else if (op === 2) {
                title = '画面切换';
                fields.push(UI.field('目标', eventSel(p[1] ?? 0, (v) => { p[1] = v; markDirty(); })));
                fields.push(UI.field('X', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); }, { min: 0 })));
                fields.push(UI.field('Y', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); }, { min: 0 })));
                fields.push(UI.field('时间(帧)', UI.num(p[4] ?? 0, (v) => { p[4] = v; markDirty(); }, { min: 0 })));
                fields.push(UI.field('等待结束', UI.check(!!p[5], (v) => { p[5] = v ? 1 : 0; markDirty(); })));
            } else if (op === 3) {
                title = '画面色调';
                fields.push(UI.field('R', UI.num(p[1] ?? 0, (v) => { p[1] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('G', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('B', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('灰度', UI.num(p[4] ?? 0, (v) => { p[4] = v; markDirty(); }, { min: 0, max: 100 })));
                fields.push(UI.field('时长(帧)', UI.num(p[5] ?? 0, (v) => { p[5] = v; markDirty(); }, { min: 0 })));
                note = 'RGB 取 -100~100（0 不变，负值压暗通道，正值提亮）；灰度 0~100（0 原色，100 全灰）。';
            } else if (op === 4) {
                title = '画面闪烁';
                fields.push(UI.field('R', UI.num(p[1] ?? 0, (v) => { p[1] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('G', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('B', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); }, { min: -100, max: 100 })));
                fields.push(UI.field('强度', UI.num(p[4] ?? 0, (v) => { p[4] = v; markDirty(); }, { min: 1, max: 100 })));
                fields.push(UI.field('时长(帧)', UI.num(p[5] ?? 0, (v) => { p[5] = v; markDirty(); }, { min: 0 })));
                note = 'RGB 取 -100~100；强度 1~100，越弱衰减越快；时长为帧数。衰减曲线暂按口述实现，待实机确认。';
            } else if (op === 5) {
                title = '画面震动';
                const smooth = Math.max(0, Math.min(3, Number(p[4]) || 0));
                fields.push(UI.field('速度', UI.num(p[2] ?? 5, (v) => { p[2] = v; markDirty(); }, { min: 1, max: 9 })));
                fields.push(UI.field('强度', UI.num(p[3] ?? 4, (v) => { p[3] = v; markDirty(); }, { min: 1, max: 9 })));
                fields.push(UI.field('平滑', UI.select([[0, '0 三角波'], [1, '1'], [2, '2'], [3, '3 圆波']], smooth, (v) => { p[4] = Number(v); markDirty(); })));
                fields.push(UI.field('时间(帧)', UI.num(p[5] ?? 27, (v) => { p[5] = v; markDirty(); }, { min: 0 })));
                note = '仅世界层横向震动，UI 层不动。速度 1~9（每秒往复次数）；强度 1~9（每级 2 像素振幅）；平滑 0 偏三角波、3 偏圆波；时间为持续帧数。';
            } else {
                title = '模式 ' + op + '：参数原样';
                fields.push(UI.field('参数 1', UI.num(p[1] ?? 0, (v) => { p[1] = v; markDirty(); })));
                fields.push(UI.field('参数 2', UI.num(p[2] ?? 0, (v) => { p[2] = v; markDirty(); })));
                fields.push(UI.field('参数 3', UI.num(p[3] ?? 0, (v) => { p[3] = v; markDirty(); })));
                fields.push(UI.field('参数 4', UI.num(p[4] ?? 0, (v) => { p[4] = v; markDirty(); })));
                fields.push(UI.field('参数 5', UI.num(p[5] ?? 0, (v) => { p[5] = v; markDirty(); })));
                note = '这个模式（非 3）的语义还没确认，先按原参数显示；实测里模式 4 用到全部 5 个槽，模式 6 只用参数 1 和参数 3。';
            }
            const box = el('div', {});
            box.appendChild(UI.group(title, true, fields));
            if (note) box.appendChild(el('div', { class: 'page-note', text: note }));
            return box;
        }
        if (cmd.type === 'ShopModel') {
            if (!Array.isArray(cmd.stuffs)) cmd.stuffs = [];
            cmd.sele = Number.isFinite(Number(cmd.sele)) ? Number(cmd.sele) : 0;
            const box = el('div', {});
            box.appendChild(UI.group('商店', true, [
                UI.field('模式', UI.select([[0, '买卖'], [1, '只买'], [2, '只卖']], cmd.sele, (v) => { cmd.sele = Number(v); markDirty(); renderCmdForm(); }))
            ]));
            box.appendChild(el('div', { class: 'page-note', text: '价格：-1 使用原价（prince），0 非卖品，其它数值为自定义单价。' }));
            const kindNames = ['物品', '武器', '防具'];
            const kindKeys = ['item', 'weapon', 'armor'];
            const paraOf = (entry) => {
                if (!entry || typeof entry !== 'object') return [0, 0, -1];
                if (!Array.isArray(entry.para)) {
                    entry.para = [Number(entry.type) || 0, Number(entry.id) || 0,
                        entry.price == null ? -1 : Number(entry.price)];
                }
                while (entry.para.length < 3) entry.para.push(0);
                entry.para[0] = Number(entry.para[0]) || 0;
                entry.para[1] = Number(entry.para[1]) || 0;
                entry.para[2] = entry.para[2] == null ? -1 : Number(entry.para[2]);
                return entry.para;
            };
            for (let i = 0; i < cmd.stuffs.length; i++) {
                const entry = cmd.stuffs[i] || (cmd.stuffs[i] = {});
                const para = paraOf(entry);
                const kindName = () => kindNames[para[0]] || '物品';
                const dbEntry = () => (state.dbLoaded ? state.dbs[kindKeys[para[0]]] : null);
                const dbList = () => (dbEntry() ? dbItems(dbEntry()) : []);
                const objField = () => {
                    const arr = dbList();
                    if (arr.length) {
                        const opts = arr.map((it, idx) => [idx, '#' + idx + ' ' + ((it && it.name) || (kindName() + ' ' + idx))]);
                        if (!opts.some(([id]) => Number(id) === Number(para[1]))) {
                            opts.push([para[1], '#' + para[1] + ' ' + kindName() + '（未找到）']);
                        }
                        return UI.select(opts, para[1], (v) => { para[1] = Number(v) || 0; markDirty(); });
                    }
                    return UI.num(para[1], (v) => { para[1] = v; markDirty(); }, { min: 0 });
                };
                const group = UI.group('商品 ' + (i + 1), true, [
                    UI.field('类型', UI.select([[0, '物品'], [1, '武器'], [2, '防具']], para[0], (v) => {
                        para[0] = Number(v) || 0;
                        para[1] = 0;
                        markDirty();
                        renderCmdForm();
                    })),
                    UI.field('对象' + (dbEntry() ? '' : ' ID'), objField()),
                    UI.field('价格', UI.num(para[2], (v) => { para[2] = v; markDirty(); }, { min: -1 }))
                ]);
                const del = el('button', { class: 'btn block', type: 'button', text: '删除商品' });
                del.addEventListener('click', () => {
                    cmd.stuffs.splice(i, 1);
                    markDirty();
                    renderCmdForm();
                });
                group.lastChild.appendChild(el('div', { class: 'ws-pad' }, [del]));
                box.appendChild(group);
            }
            if (!cmd.stuffs.length) {
                box.appendChild(el('div', { class: 'page-note', text: '还没有商品，点击下方按钮添加。' }));
            }
            const addWrap = el('div', { class: 'ws-pad' });
            const add = el('button', { class: 'btn block', type: 'button', text: '＋ 添加商品' });
            add.addEventListener('click', () => {
                cmd.stuffs.push({ para: [0, 0, -1] });
                markDirty();
                renderCmdForm();
            });
            addWrap.appendChild(add);
            box.appendChild(addWrap);
            return box;
        }
        return null;
    }

    function toggleCmdAdd() {
        const box = $('cmdAddBox');
        if (!box) return;
        const hidden = box.classList.contains('hidden');
        box.classList.toggle('hidden', !hidden);
        if (hidden) {
            const sel = $('cmdAddType');
            if (sel && !sel.options.length && window.CmdSchema) {
                for (const d of CmdSchema.list()) {
                    sel.appendChild(el('option', { value: d.type, text: d.cn || d.type }));
                }
            }
        }
    }

    function insertCommand() {
        const pg = currentPage();
        if (!pg) { toast('先选事件页', true); return; }
        const type = $('cmdAddType').value;
        const layer = Math.max(0, Math.min(9, Number($('cmdAddLayer').value) || 0));
        const list = pg.CommandList || (pg.CommandList = []);
        const cmd = (window.CmdSchema && CmdSchema.make) ? CmdSchema.make(type) : { type };
        cmd.type = type;
        cmd.layer = layer;
        list.push(cmd);
        if (BLOCK_TYPES.indexOf(type) !== -1) {
            list.push({ type: 'JudgeEndModel', layer });
        }
        state.selCmd = list.length - 1;
        markDirty();
        toggleCmdAdd();
        renderCmdList();
        toast('已插入 ' + type);
    }

    function unitEnd(list, i) {
        const cmd = list[i];
        if (!cmd || BLOCK_TYPES.indexOf(cmd.type) === -1) return i;
        const layer = cmd.layer || 0;
        for (let j = i + 1; j < list.length; j++) {
            if (list[j].type === 'JudgeEndModel' && (list[j].layer || 0) === layer) return j;
        }
        return i;
    }

    function prevSiblingStart(list, i) {
        const layer = list[i].layer || 0;
        for (let j = i - 1; j >= 0; j--) {
            if ((list[j].layer || 0) === layer) return j;
            if ((list[j].layer || 0) < layer) return -1;
        }
        return -1;
    }

    function moveCommand(dir) {
        const pg = currentPage();
        if (!pg || !pg.CommandList) return;
        const list = pg.CommandList;
        const i = state.selCmd;
        if (i < 0 || i >= list.length) return;
        const aStart = dir < 0 ? prevSiblingStart(list, i) : i;
        if (aStart === -1) return;
        const aEnd = unitEnd(list, aStart);
        const bStart = dir < 0 ? i : nextSiblingStart(list, i);
        if (bStart === -1) return;
        const bEnd = unitEnd(list, bStart);
        if (bStart <= aEnd) return; // 相邻重叠，方向不可行
        const before = list.slice(0, aStart);
        const A = list.slice(aStart, aEnd + 1);
        const mid = list.slice(aEnd + 1, bStart);
        const B = list.slice(bStart, bEnd + 1);
        const after = list.slice(bEnd + 1);
        const next = before.concat(B, mid, A, after);
        pg.CommandList = next;
        state.selCmd = dir < 0 ? aStart : aStart + B.length + mid.length;
        markDirty();
        renderCmdForm();
        renderCmdList();
    }

    function nextSiblingStart(list, i) {
        const layer = list[i].layer || 0;
        const end = unitEnd(list, i);
        for (let j = end + 1; j < list.length; j++) {
            if ((list[j].layer || 0) === layer) return j;
            if ((list[j].layer || 0) < layer) return -1;
        }
        return -1;
    }

    function deleteCommand() {
        const pg = currentPage();
        if (!pg || !pg.CommandList) return;
        const list = pg.CommandList;
        const i = state.selCmd;
        if (i < 0 || i >= list.length) return;
        if (!confirm('删除这条指令？')) return;
        const end = unitEnd(list, i);
        list.splice(i, end - i + 1);
        markDirty();
        UI.backScreen();
        renderCmdList();
    }

    /* ================= 数据库 ================= */

    async function loadAndRenderDbTypes() {
        if (!window.DBModel) { toast('数据库模块未加载', true); return; }
        if (!state.dbLoaded) {
            try {
                for (const def of DBModel.LIST) {
                    if (state.dbs[def.key]) continue;
                    const text = await SeLoader.loadText(def.path);
                    const raw = JSON.parse(text);
                    state.dbs[def.key] = { def, path: def.path, raw, rawText: text, style: SeSerialize.detect(text) };
                }
                for (const def of (DBModel.REFS || [])) {
                    const text = await SeLoader.loadText(def.path);
                    const raw = JSON.parse(text);
                    state.refs[def.key] = { def, path: def.path, raw, rawText: text };
                }
                state.dbLoaded = true;
            } catch (e) {
                toast('数据库加载失败：' + e.message, true);
                return;
            }
        }
        renderDbTypes();
    }

    function renderDbTypes() {
        const list = $('dbTypes');
        if (!list) return;
        clear(list);
        for (const def of DBModel.LIST) {
            const entry = state.dbs[def.key];
            const count = entry ? dbItems(entry).length : 0;
            const row = el('button', { class: 'row', type: 'button' }, [
                el('span', { class: 'grow' }, [
                    el('div', { class: 'name', text: def.title || def.key }),
                    el('div', { class: 'meta', text: count + ' 条 · ' + def.path })
                ]),
                el('span', { class: 'chev', text: '›' })
            ]);
            row.addEventListener('click', () => openDbList(def.key));
            list.appendChild(row);
        }
    }

    function dbItems(entry) {
        if (entry.def.kind === 'object') return [entry.raw];
        return entry.raw[entry.def.root] || (entry.raw[entry.def.root] = []);
    }

    function openDbList(key) {
        state.dbKey = key;
        UI.showScreen('screenDbList');
        renderDbList();
    }

    function renderDbList() {
        const entry = state.dbs[state.dbKey];
        const list = $('dbList');
        if (!entry || !list) return;
        clear(list);
        $('dbListTitle').textContent = entry.def.title || entry.def.key;
        const items = dbItems(entry);
        items.forEach((it, idx) => {
            const label = entry.def.label ? entry.def.label(it) : (it.name || ('#' + (it.id ?? idx)));
            const row = el('button', { class: 'row', type: 'button' }, [
                el('span', { class: 'tag', text: '#' + (it.id ?? idx) }),
                el('span', { class: 'grow' }, [
                    el('div', { class: 'name', text: String(label) }),
                    el('div', { class: 'meta', text: entry.def.kind === 'object' ? '系统设置' : '点开编辑' })
                ]),
                el('span', { class: 'chev', text: '›' })
            ]);
            row.addEventListener('click', () => openDbItem(idx));
            list.appendChild(row);
        });
    }

    function openDbItem(idx) {
        state.dbIndex = idx;
        UI.showScreen('screenDbItem');
        renderDbItem();
    }

    function renderDbItem() {
        const entry = state.dbs[state.dbKey];
        const box = $('dbForm');
        if (!entry || !box) return;
        clear(box);
        const items = dbItems(entry);
        const item = items[state.dbIndex];
        if (!item) return;
        $('dbItemTitle').textContent = entry.def.label ? String(entry.def.label(item)) : ('条目 ' + state.dbIndex);

        const fields = entry.def.fields || [];
        const nodes = [];
        for (const f of fields) {
            if (f.type === 'readonly') continue;
            nodes.push(dbField(item, f, entry));
        }
        box.appendChild(UI.group(entry.def.title || entry.def.key, true, nodes));
    }

    function dbField(item, f, entry) {
        const val = item[f.k];
        const set = (v) => { item[f.k] = v; markDirty(); };
        if (f.type === 'text') {
            const inp = UI.text(val, set);
            const row = UI.field(f.label, inp);
            return isTranslatableDbField(f) ? appendLangButton(row, () => inp.value) : row;
        }
        if (f.type === 'textarea') {
            const ta = UI.area(val, set);
            const row = UI.field(f.label, ta, { col: true });
            return isTranslatableDbField(f) ? appendLangButton(row, () => ta.value) : row;
        }
        if (f.type === 'num') return UI.field(f.label, UI.num(val ?? 0, set, { min: f.min, max: f.max }));
        if (f.type === 'bool') return UI.field(f.label, UI.check(!!val, set));
        if (f.type === 'icon') {
            return UI.field(f.label, UI.num(val ?? 0, (v) => { set(v); }, { min: 0, max: 319 }));
        }
        if (f.type === 'select' && Array.isArray(f.options)) {
            const opts = f.options.map((o) => (Array.isArray(o) ? o : [o, String(o)]));
            return UI.field(f.label, UI.select(opts, val, (v) => set(isNaN(Number(v)) ? v : Number(v))));
        }
        if (f.type === 'ref') {
            const ref = (window.DBModel.REFS || []).find((r) => r.key === f.ref);
            const refDoc = state.refs[f.ref];
            const refList = (refDoc && ref && Array.isArray(refDoc.raw[ref.root])) ? refDoc.raw[ref.root] : [];
            const opts = [];
            if (f.allowNone) opts.push([-1, '（无）']);
            for (const it of refList) opts.push([it.id, (it.id + ' ' + (it.name || ''))]);
            return UI.field(f.label, UI.select(opts, val ?? -1, (v) => set(Number(v))));
        }
        if (f.type === 'names') {
            const arr = Array.isArray(val) ? val.slice() : [];
            const wrap = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
            const labels = f.labels || [];
            const n = Math.max(arr.length, labels.length, 1);
            for (let i = 0; i < n; i++) {
                const label = labels[i] || ('#' + i);
                const inp = UI.text(arr[i] == null ? '' : arr[i], (v) => { arr[i] = v; set(arr); });
                const ctl = el('div', { class: 'control' }, [inp]);
                if (f.k === 'nlist' && window.SeLanguageEditor && typeof SeLanguageEditor.makeButton === 'function') {
                    const btn = langButton(() => String(arr[i] == null ? '' : arr[i]));
                    if (btn) {
                        btn.classList.add('ml-mobile-btn');
                        ctl.appendChild(btn);
                    }
                }
                wrap.appendChild(el('div', { class: 'field' }, [el('label', { text: label }), ctl]));
            }
            return el('div', { class: 'field col' }, [el('label', { text: f.label }), wrap]);
        }
        if (f.type === 'slots' || f.type === 'bools') {
            const arr = Array.isArray(val) ? val.slice() : [];
            const wrap = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
            const labels = f.labels || [];
            const n = Math.max(arr.length, labels.length, 1);
            for (let i = 0; i < n; i++) {
                const label = labels[i] || ('#' + i);
                const ctl = f.type === 'bools'
                    ? UI.check(!!arr[i], (v) => { arr[i] = v ? 1 : 0; set(arr); })
                    : UI.num(arr[i] ?? 0, (v) => { arr[i] = v; set(arr); }, { min: f.min, max: f.max });
                wrap.appendChild(el('div', { class: 'field' }, [el('label', { text: label }), el('div', { class: 'control' }, [ctl])]));
            }
            return el('div', { class: 'field col' }, [el('label', { text: f.label }), wrap]);
        }
        if (f.type === 'equips' || f.type === 'equis' || f.type === 'btnsc') {
            const arr = Array.isArray(val) ? val.slice() : [];
            const wrap = el('div', { style: 'display:flex;flex-direction:column;gap:6px' });
            arr.forEach((row, i) => {
                const label = (f.labels && f.labels[i]) || ('#' + i);
                const box = el('div', { style: 'display:flex;gap:6px;align-items:center' }, [
                    el('label', { style: 'width:64px;font-size:12px;color:#8b7d4f', text: label }),
                    UI.num(row && row.id !== undefined ? row.id : 0, (v) => {
                        if (!row || typeof row !== 'object') row = arr[i] = {};
                        row.id = v; set(arr);
                    }, { min: -1 })
                ]);
                if (row && (row.freeze !== undefined || f.type === 'btnsc')) {
                    box.appendChild(UI.num(row.freeze ?? 0, (v) => { row.freeze = v ? 1 : 0; set(arr); }, { min: 0, max: 1 }));
                }
                wrap.appendChild(box);
            });
            return el('div', { class: 'field col' }, [el('label', { text: f.label }), wrap]);
        }
        // 兜底：原始 JSON
        const ta = UI.area(JSON.stringify(val, null, 2), (v) => {
            try { set(JSON.parse(v)); toast('已写回 ' + f.label); }
            catch (e) { toast('JSON 错误：' + e.message, true); }
        });
        return UI.field(f.label + '（JSON）', ta, { col: true });
    }

    function addDbItem() {
        const entry = state.dbs[state.dbKey];
        if (!entry) return;
        const items = dbItems(entry);
        if (entry.def.kind === 'object') return;
        let nextId = 0;
        for (const it of items) nextId = Math.max(nextId, Number(it.id ?? -1) + 1);
        const item = (window.DBModel && DBModel.makeItem) ? DBModel.makeItem(entry.def, entry) : { id: nextId, name: '新条目' };
        item.id = nextId;
        items.push(item);
        markDirty();
        state.dbIndex = items.length - 1;
        UI.showScreen('screenDbItem');
        renderDbItem();
        renderDbList();
    }

    function deleteDbItem() {
        const entry = state.dbs[state.dbKey];
        if (!entry) return;
        const items = dbItems(entry);
        if (entry.def.kind === 'object') { toast('系统设置不能删除', true); return; }
        if (!confirm('删除这个条目？')) return;
        items.splice(state.dbIndex, 1);
        markDirty();
        UI.backScreen();
        renderDbList();
    }

    /* ================= 保存 ================= */

    function collectFiles() {
        const files = [];
        if (state.current) {
            try {
                const list = Save.planSave(state.current);
                files.push(...list);
            } catch (e) { toast('地图导出失败：' + e.message, true); }
        }
        for (const key of Object.keys(state.dbs)) {
            const entry = state.dbs[key];
            try {
                const r = Save.buildDbJson(entry);
                if (r.changed) files.push({ path: entry.path, text: r.text, backupText: entry.rawText });
            } catch (e) { /* 忽略单个库失败 */ }
        }
        if (state.newMaps.length && state.mapinfosRaw) {
            const raw = { ...state.mapinfosRaw, MapList: state.mapinfos };
            files.push({
                path: 'data/mapinfos.json',
                text: JSON.stringify(raw, null, 2) + '\n',
                backupText: state.mapinfosText
            });
        }
        return files;
    }

    async function saveNow() {
        if (!state.current && !state.newMaps.length) { toast('还没有打开地图', true); return; }
        const files = collectFiles();
        if (!files.length) { toast('没有需要保存的修改'); return; }
        try {
            if (window.Save && Save.canWriteFolder && Save.canWriteFolder()) {
                if (!state.dirHandle) {
                    const handle = await Save.pickWriteFolder();
                    if (!handle) { toast('已取消'); return; }
                    state.dirHandle = handle;
                }
                await Save.writeToFolder(state.dirHandle, files, { backup: true, verify: true });
                afterSave(files);
                toast('已写入 ' + files.length + ' 个文件（含 .bak）');
                return;
            }
            const r = Save.downloadFiles(files, 'se-mobile');
            afterSave(files);
            toast(r && r.zip ? '已打包 ' + files.length + ' 个文件下载' : '已下载文件，解压覆盖 data/');
        } catch (e) {
            console.error(e);
            toast('保存失败：' + e.message, true);
        }
    }

    function afterSave(files) {
        for (const f of files) {
            if (f.path === 'data/mapinfos.json') {
                state.mapinfosText = f.text;
                state.newMaps.length = 0;
                continue;
            }
            if (state.current && f.path === state.current.path) {
                state.current.rawText = f.text;
                try { state.current.raw = JSON.parse(f.text); } catch (e) { /* ignore */ }
            }
            for (const key of Object.keys(state.dbs)) {
                const entry = state.dbs[key];
                if (entry.path === f.path) {
                    entry.rawText = f.text;
                    try { entry.raw = JSON.parse(f.text); } catch (e) { /* ignore */ }
                    if (key === 'system') state.system = entry.raw;
                }
            }
        }
        clearDirty();
        updateSaveUi();
    }

    function updateSaveUi() {
        syncSaveButtons();
    }

    /* ================= 地图编辑：图层 / 工具 / 调色板 / 撤销 ================= */

    const TOOL_NAMES = { pan: '平移', brush: '画笔', erase: '橡皮', rect: '矩形', fill: '填充' };
    const PAL = 44;      // 调色板每格 CSS px
    const PAL_PAD = 4;
    const PAL_INNER = PAL - 12;

    function currentTileset() {
        const m = state.current;
        return m ? (state.tsCache.get(m.tilesetId) || null) : null;
    }

    function setLayer(layer) {
        state.layer = layer;
        if (window.MobileMap) MobileMap.setLayer(layer);
        renderEditBar();
        setHint(layer === 'events' ? '事件层 E：点事件格打开，空格子可新建' : ('图层 ' + layer + ' · ' + (TOOL_NAMES[state.tool] || '')));
    }

    function setTool(tool) {
        state.tool = tool;
        if (window.MobileMap) MobileMap.setTool(tool);
        renderEditBar();
    }

    function setBrush(id) {
        state.brush = id;
        if (window.MobileMap) MobileMap.setBrush(id);
        if (state.tool !== 'brush' && state.tool !== 'rect' && state.tool !== 'fill') setTool('brush');
        renderPalette();
        renderEditBar();
    }

    function renderEditBar() {
        const layer = state.layer;
        for (const b of document.querySelectorAll('.layer-btn')) {
            b.classList.toggle('active', String(b.dataset.layer) === String(layer));
        }
        const events = layer === 'events';
        for (const b of document.querySelectorAll('[data-tool]')) {
            b.classList.toggle('active', b.dataset.tool === state.tool && !events);
            b.disabled = events && b.dataset.tool !== 'pan';
        }
        const und = $('btnUndo'), red = $('btnRedo');
        if (und) und.disabled = !state.undo.length;
        if (red) red.disabled = !state.redo.length;
        const wrap = $('paletteWrap');
        if (wrap) wrap.classList.toggle('hidden', events);
    }

    function paletteItems() {
        const ts = currentTileset();
        const items = [];
        if (!ts) return items;
        for (let i = 1; i < 9; i++) {
            if (ts.autos && ts.autos[i]) items.push({ id: -1 - i, auto: i });
        }
        if (ts.img) {
            const n = (ts.cols || 0) * (ts.rows || 0);
            for (let i = 0; i < n; i++) items.push({ id: i });
        }
        return items;
    }

    /** 把图集里的一块画到 (x,y,size) */
    function drawTileSwatch(ctx, ts, tileId, x, y, size) {
        if (!ts.img) return;
        const cols = ts.cols || 1;
        const tw = ts.img.width / cols;
        const th = ts.img.height / (ts.rows || 1);
        const col = tileId % cols;
        const row = Math.floor(tileId / cols);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(ts.img, col * tw, row * th, tw, th, x, y, size, size);
    }

    function renderPalette() {
        const cv = $('paletteCanvas');
        const wrap = $('paletteWrap');
        if (!cv || !wrap) return;
        const items = paletteItems();
        const w = Math.max(wrap.clientWidth || 320, items.length * PAL);
        const hgt = PAL;
        const dpr = window.devicePixelRatio || 1;
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(hgt * dpr);
        cv.style.width = w + 'px';
        cv.style.height = hgt + 'px';
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, hgt);
        const ts = currentTileset();
        items.forEach((it, i) => {
            const x = i * PAL + PAL_PAD;
            const y = 6;
            const sel = it.id === state.brush;
            if (it.auto) {
                if (ts && window.SeAutoTile) SeAutoTile.drawCover(ctx, ts.autos[it.auto], x, y, PAL_INNER);
            } else {
                drawTileSwatch(ctx, ts, it.id, x, y, PAL_INNER);
            }
            ctx.strokeStyle = sel ? '#111' : '#e3e3e3';
            ctx.lineWidth = sel ? 2 : 1;
            ctx.strokeRect(x + 0.5, y + 0.5, PAL_INNER - 1, PAL_INNER - 1);
        });
        cv.dataset.count = String(items.length);
    }

    function paletteTap(ev) {
        const cv = $('paletteCanvas');
        if (!cv) return;
        const rect = cv.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const items = paletteItems();
        const i = Math.floor(x / PAL);
        if (i < 0 || i >= items.length) return;
        setBrush(items[i].id);
        toast(items[i].auto ? ('自动图块 A' + items[i].auto) : ('图块 #' + items[i].id));
    }

    /** 一笔画完：记进撤销栈 */
    function pushUndo(changes) {
        if (!changes || !changes.length) return;
        state.undo.push(changes);
        if (state.undo.length > 80) state.undo.shift();
        state.redo.length = 0;
        markDirty();
        renderEditBar();
    }

    function replay(changes, useOld) {
        const m = state.current;
        if (!m) return;
        for (const c of changes) {
            const arr = m.layers[c.layer];
            if (arr) arr[c.idx] = useOld ? c.old : c.nv;
        }
        if (window.MobileMap) MobileMap.redraw();
    }

    function undo() {
        const cs = state.undo.pop();
        if (!cs) return;
        replay(cs, true);
        state.redo.push(cs);
        markDirty();
        renderEditBar();
    }

    function redo() {
        const cs = state.redo.pop();
        if (!cs) return;
        replay(cs, false);
        state.undo.push(cs);
        markDirty();
        renderEditBar();
    }

    /* ================= 更多菜单 ================= */

    function openMenu() {
        UI.showScreen('screenMenu');
    }

    function renderNewMapForm() {
        const box = $('newMapForm');
        if (!box) return;
        clear(box);
        const info = state.current;
        const fields = {
            name: info ? (info.name || '') + ' 副本' : '新地图',
            width: info ? info.width : 20,
            height: info ? info.height : 15,
            tilesetId: info ? info.tilesetId : (state.tilesets[0] && state.tilesets[0].id) || 0,
            music: '',
            env: '',
            far: ''
        };
        state.newMapDraft = fields;
        box.appendChild(UI.field('名称', UI.text(fields.name, (v) => { fields.name = v; })));
        box.appendChild(UI.field('宽', UI.num(fields.width, (v) => { fields.width = v; }, { min: 1, max: 500 })));
        box.appendChild(UI.field('高', UI.num(fields.height, (v) => { fields.height = v; }, { min: 1, max: 500 })));
        const tsOpts = state.tilesets.map((t) => [String(t.id), t.name || ('图块组 ' + t.id)]);
        box.appendChild(UI.field('图块组', UI.select(tsOpts, String(fields.tilesetId), (v) => { fields.tilesetId = Number(v); })));
        box.appendChild(UI.field('背景音乐', UI.text(fields.music, (v) => { fields.music = v; }, 'audio/BGM 里的文件名')));
        box.appendChild(UI.field('环境音', UI.text(fields.env, (v) => { fields.env = v; }, 'audio/ENV 里的文件名')));
        box.appendChild(UI.field('远景', UI.text(fields.far, (v) => { fields.far = v; }, 'image/parallax 里的图片')));
        box.appendChild(el('div', { class: 'field-hint', text: '创建后立即切到新地图，保存时写入 data/ 与 mapinfos.json。' }));
    }

    function nextMapId() {
        let id = 1;
        for (const m of state.mapinfos) id = Math.max(id, Number(m.MapID) + 1);
        return id;
    }

    async function createMap() {
        const f = state.newMapDraft;
        if (!f || !state.mapinfosRaw) { toast('先打开工程', true); return; }
        const id = nextMapId();
        const path = 'data/map' + id + '.json';
        const width = Math.max(1, Math.round(f.width));
        const height = Math.max(1, Math.round(f.height));
        const total = width * height;
        const map = {
            MapID: id,
            Width: width,
            Height: height,
            TileID: f.tilesetId,
            md: [new Int32Array(total).fill(-1), new Int32Array(total).fill(-1), new Int32Array(total).fill(-1)],
            MapEventList: [],
            path
        };
        if (f.music) map.music = f.music;
        if (f.env) map.env = f.env;
        if (f.far) map.FarImg = f.far;

        state.mapinfos.push({ MapID: id, MapName: f.name || ('地图 ' + id), MapPath: 'map' + id + '.json' });
        state.newMaps.push(map);
        fillMapSelect();
        await loadMap(id, false);
        markDirty();
        toast('新地图 #' + id + ' 已加入，保存时写盘');
    }

    function renderMapInfoForm() {
        const box = $('mapInfoForm');
        const m = state.current;
        if (!box) return;
        clear(box);
        if (!m) { box.appendChild(el('div', { class: 'field-hint', text: '先打开地图' })); return; }
        const raw = m.raw || {};
        const tsOpts = state.tilesets.map((t) => [String(t.id), t.name || ('图块组 ' + t.id)]);
        box.appendChild(UI.field('名称', UI.text(m.name, (v) => { m.name = v; const info = state.mapinfos.find((x) => x.MapID === m.id); if (info) info.MapName = v; markDirty(); })));
        box.appendChild(UI.field('尺寸', el('span', { class: 'kv-val mono', text: m.width + ' × ' + m.height })));
        box.appendChild(UI.field('图块组', UI.select(tsOpts, String(m.tilesetId), async (v) => {
            m.tilesetId = Number(v);
            raw.TileID = m.tilesetId;
            const ts = await getTileset(m.tilesetId);
            if (window.MobileMap) MobileMap.setTileset(ts);
            state.brush = 0;
            if (window.MobileMap) MobileMap.setBrush(0);
            renderPalette();
            markDirty();
        })));
        box.appendChild(UI.field('背景音乐', UI.text(raw.music || '', (v) => { raw.music = v; markDirty(); }, 'audio/BGM 里的文件名')));
        box.appendChild(UI.field('环境音', UI.text(raw.env || '', (v) => { raw.env = v; markDirty(); }, 'audio/ENV 里的文件名')));
        box.appendChild(UI.field('远景', UI.text(raw.FarImg || '', async (v) => {
            raw.FarImg = v;
            markDirty();
            const far = await loadFar(v);
            if (window.MobileMap) MobileMap.setFar(far);
        }, 'image/parallax 里的图片')));
        box.appendChild(el('div', { class: 'field-hint', text: '改动会随「保存」写回地图文件。' }));
    }

    /* ================= 试玩桥（editor/js/play.js 用） ================= */

    function pickStartCell(m) {
        const chosen = m.events.find((e) => e.id === state.selEventId);
        if (chosen) return { x: chosen.x, y: chosen.y, event: chosen };
        const startId = state.system && state.system.StartEventID;
        if (startId) {
            const ev = m.events.find((e) => e.id === startId);
            if (ev) return { x: ev.x, y: ev.y, event: ev };
        }
        return { x: Math.floor(m.width / 2), y: Math.floor(m.height / 2), event: null };
    }

    window.EditorBridge = {
        getPlayContext() {
            const m = state.current;
            if (!m) return null;
            const cell = pickStartCell(m);
            // SeMap.loadData 吃的是编辑器内存里的地图对象（小写字段 + Int32Array 图层）
            const farImage = (m.raw && m.raw.FarImg) || '';
            return {
                map: {
                    id: m.id,
                    name: m.name,
                    width: m.width,
                    height: m.height,
                    tilesetId: m.tilesetId,
                    farImage: farImage,
                    layers: m.layers,
                    events: m.events,
                    raw: m.raw
                },
                x: cell.x,
                y: cell.y,
                mapName: m.name
            };
        },
        isDirty: () => state.dirty
    };

    /* ================= 绑定 / 启动 ================= */

    function bind() {
        $('btnOpen') && $('btnOpen').addEventListener('click', openProject);
        $('btnWsRefresh') && $('btnWsRefresh').addEventListener('click', refreshWorkspace);
        $('btnWsNew') && $('btnWsNew').addEventListener('click', openNewProjectScreen);
        $('btnWsChoose') && $('btnWsChoose').addEventListener('click', openProject);
        $('btnNewProjectCreate') && $('btnNewProjectCreate').addEventListener('click', createNewProject);
        const npName = $('newProjectName');
        if (npName) npName.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); createNewProject(); }
        });
        $('btnSave') && $('btnSave').addEventListener('click', saveNow);
        for (const id of ['btnEvSave', 'btnDbItemSave', 'btnCmdSave']) {
            const b = $(id);
            if (b) b.addEventListener('click', saveNow);
        }
        $('mapSelect') && $('mapSelect').addEventListener('change', (e) => {
            const id = Number(e.target.value);
            if (state.dirty && !confirm('当前地图有未保存的修改，切换会丢失。继续？')) {
                e.target.value = String(state.current ? state.current.id : id);
                return;
            }
            loadMap(id);
        });
        $('btnZoomIn') && $('btnZoomIn').addEventListener('click', () => MobileMap.zoomBy(1.2));
        $('btnZoomOut') && $('btnZoomOut').addEventListener('click', () => MobileMap.zoomBy(1 / 1.2));
        $('btnFit') && $('btnFit').addEventListener('click', () => MobileMap.fit());

        for (const t of document.querySelectorAll('.tabbar .tab')) {
            t.addEventListener('click', () => goTab(t.dataset.tab));
        }
        for (const b of document.querySelectorAll('[data-back]')) {
            b.addEventListener('click', () => UI.backScreen());
        }
        $('btnEventList') && $('btnEventList').addEventListener('click', () => {
            if (drawerOpen()) closeDrawer(); else openDrawer();
        });
        $('btnDrawerClose') && $('btnDrawerClose').addEventListener('click', closeDrawer);
        $('drawerScrim') && $('drawerScrim').addEventListener('click', closeDrawer);
        $('btnEventAdd') && $('btnEventAdd').addEventListener('click', addEvent);
        $('btnCmdInsert') && $('btnCmdInsert').addEventListener('click', insertCommand);
        $('btnCmdDel') && $('btnCmdDel').addEventListener('click', deleteCommand);
        $('btnCmdUp') && $('btnCmdUp').addEventListener('click', () => moveCommand(-1));
        $('btnCmdDown') && $('btnCmdDown').addEventListener('click', () => moveCommand(1));
        $('btnDbAdd') && $('btnDbAdd').addEventListener('click', addDbItem);
        $('btnDbDel') && $('btnDbDel').addEventListener('click', deleteDbItem);

        /* 地图编辑 */
        for (const b of document.querySelectorAll('.layer-btn')) {
            b.addEventListener('click', () => setLayer(b.dataset.layer === 'events' ? 'events' : Number(b.dataset.layer)));
        }
        for (const b of document.querySelectorAll('[data-tool]')) {
            b.addEventListener('click', () => setTool(b.dataset.tool));
        }
        $('btnUndo') && $('btnUndo').addEventListener('click', undo);
        $('btnRedo') && $('btnRedo').addEventListener('click', redo);
        const pal = $('paletteCanvas');
        if (pal) {
            pal.addEventListener('pointerdown', paletteTap);
        }
        window.addEventListener('resize', () => {
            if (state.layer !== 'events') renderPalette();
        });

        /* 更多菜单 */
        $('btnMenu') && $('btnMenu').addEventListener('click', openMenu);
        $('btnNewMap') && $('btnNewMap').addEventListener('click', () => { UI.backScreen(); UI.showScreen('screenNewMap'); renderNewMapForm(); });
        $('btnMapInfo') && $('btnMapInfo').addEventListener('click', () => { UI.backScreen(); UI.showScreen('screenMapInfo'); renderMapInfoForm(); });
        $('btnMultiLang') && $('btnMultiLang').addEventListener('click', () => {
            if (!window.SeLanguageEditor || typeof SeLanguageEditor.openManager !== 'function') {
                toast('多语言插件未加载', true);
                return;
            }
            SeLanguageEditor.openManager();
        });
        $('btnExport') && $('btnExport').addEventListener('click', () => {
            UI.backScreen();
            const files = collectFiles();
            if (!files.length) { toast('没有需要导出的改动'); return; }
            try {
                Save.downloadFiles(files, 'seweb-export');
                toast('已导出 ' + files.length + ' 个文件');
            } catch (e) {
                toast('导出失败：' + e.message, true);
            }
        });
        $('btnNewMapCreate') && $('btnNewMapCreate').addEventListener('click', createMap);
        $('btnMapInfoSave') && $('btnMapInfoSave').addEventListener('click', () => { toast('改动已记下，点右上「保存」写盘'); });

        /* 试玩：由 editor/js/play.js 自己绑 #btnPlay */

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') UI.backScreen();
        });
    }

    function addEvent(x, y) {
        const m = state.current;
        if (!m) { toast('先打开地图', true); return; }
        let id = 1;
        for (const ev of m.events) id = Math.max(id, ev.id + 1);
        const cell = state.selCell;
        const cx = Number.isInteger(x) ? x : (cell ? cell.x : Math.floor(m.width / 2));
        const cy = Number.isInteger(y) ? y : (cell ? cell.y : Math.floor(m.height / 2));
        const ev = {
            id,
            name: '新事件' + id,
            x: cx,
            y: cy,
            pages: [defaultPage()]
        };
        m.events.push(ev);
        markDirty();
        if (window.MobileMap) { MobileMap.setLayer('events'); MobileMap.redraw(); }
        state.layer = 'events';
        renderEditBar();
        closeDrawer();
        openEvent(id);
    }

    function deleteEvent() {
        const ev = currentEvent();
        const m = state.current;
        if (!ev || !m) return;
        if (!confirm('删除事件「' + ev.name + '」？')) return;
        m.events = m.events.filter((e) => e.id !== ev.id);
        state.selEventId = null;
        markDirty();
        if (window.MobileMap) { MobileMap.setSelected(null); MobileMap.redraw(); }
        UI.resetScreens();
        setLayer('events');
        setHint('已删除事件');
    }

    function init() {
        installLanguageProjectAdapter();
        bind();
        if (window.MobileMap) {
            MobileMap.init($('mapCanvas'), {
                onTap: ({ cell, event }) => {
                    const m = state.current;
                    if (!m || !cell) return;
                    if (state.layer !== 'events') return;
                    if (event) {
                        openEvent(event.id);
                        setHint('事件 #' + event.id + ' ' + event.name);
                    } else {
                        state.selEventId = null;
                        state.selCell = { x: cell.x, y: cell.y };
                        MobileMap.setSelected(null);
                        setHint('空格子 (' + cell.x + ', ' + cell.y + ') · 点右上 ＋ 新建');
                    }
                },
                onPaint: () => { markDirty(); },
                onStrokeStart: () => {},
                onStrokeEnd: (changes) => { pushUndo(changes); }
            });
        }
        renderEditBar();
        renderPalette();
        updateSaveUi();
    }

    window.Mobile = {
        init, openProject, loadMap, saveNow, addEvent, deleteEvent,
        openWorkspaceProject, renderWorkspaceScreen, refreshWorkspace, createNewProject,
        addCommand: insertCommand, moveCommand, deleteCommand,
        openEvent, goTab, state,
        setLayer, setTool, setBrush, undo, redo, renderEditBar, renderPalette,
        openMenu, renderNewMapForm, createMap, renderMapInfoForm,
        renderEvents, renderEventHead, renderDrawer, renderCmdList, renderDbTypes,
        openDrawer, closeDrawer, closeCmdAdd: () => { const b = $('cmdAddBox'); if (b) b.classList.add('hidden'); },
        openGroup, renderEvGroup
    };

    if (!window.__MOBILE_TEST__) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
        else init();
    }
})();
