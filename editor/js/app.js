/**
 * app.js — 编辑器主逻辑：打开工程 / 地图列表 / 加载地图 / 侧栏信息
 * 依赖：SeLoader、Tileset、MapView
 */
(function() {
    'use strict';

    const $ = (id) => document.getElementById(id);
    const WS_KEY = 'workspace';

    const state = {
        system: null,
        mapinfos: [],
        tilesets: [],
        current: null, // 当前地图对象
        selectedEventId: null,
        selectedTile: 0, // 当前选中的图块 id
        tileSel: null, // 图集框选区域 { c0, r0, c1, r1 }（自动图块/空时为 null）
        layer: 0, // 当前编辑层
        dirty: false,
        selCmd: null, // 当前选中的指令 { eventId, pageIndex, index, cmd }
        previewImage: null,
        previewPath: '',
        projectKey: '', // 草稿命名空间：游戏名 + 地图数
        writeHandle: null, // 保存目录句柄（只在本次会话有效）
        dirHandle: null, // 工程根目录句柄（FSA，可存 IndexedDB 跨刷新）
        workspaceHandle: null, // 工作区目录句柄（内含 projects/ 与 plugins/）
        workspaceName: '',
        workspaceInfo: null, // 最近一次工作区扫描结果
        workspaceMap: null, // 只读工作区（webkitdirectory）的文件 Map
        workspaceSource: '', // 'fsa' | 'map' | ''
        projectEntry: null, // 当前项目在工作区中的条目
        dbs: {}, // 设置：key → {def, path, raw, rawText, style}
        dbDirty: {}, // 设置改动标记：key → true
        selectedCell: null, // 选中的空地图格 {x, y}
        clipboardEvent: null, // 复制的事件（深拷贝）
        pendingMove: null, // 正在移动的事件 id：下一次点格子落点
        stuffs: [], // stuffs.json 模板事件（克隆模板下拉用）
        mapPick: false, // 是否正在地图上点选跳转坐标
        newFiles: new Map() // 新建地图等还不存在的文件：path → text
    };

    // 撤销/重做：由 js/history.js 统一管理（绘制笔画 + 事件/指令结构）
    let eventsSnap = null; // 当前地图事件数组的 JSON 快照
    let stroke = null;

    const tilesetCache = new Map(); // tilesetId → 解码后的图块组
    let loadToken = 0; // 防止快速切换地图时旧请求后到、覆盖新结果

    // PLUGIN API：生命周期事件的统一派发入口（无插件系统时静默跳过）
    function pluginEmit(name, payload) {
        const P = window.SePlugin;
        if (!P || !P.events || typeof P.events.emit !== 'function') return Promise.resolve([]);
        try {
            return Promise.resolve(P.events.emit(name, payload)).catch((e) => {
                console.warn('[SePlugin] ' + name + ' 钩子失败', e);
                return [];
            });
        } catch (e) {
            console.warn('[SePlugin] ' + name + ' 钩子失败', e);
            return Promise.resolve([]);
        }
    }
    let pluginDisposed = false;
    function pluginDispose(reason) {
        if (pluginDisposed) return;
        pluginDisposed = true;
        pluginEmit('dispose', { reason });
    }

    /* ---------------- 启动 ---------------- */

    MapView.init('mapCanvas', 'stage');
    if (window.Windows) {
        Windows.init({
            onShow: (key) => {
                if (key === 'db' && window.DBPanel) DBPanel.render();
                if (key === 'info' && state.current) renderMapInfo(state.current);
            },
            onHide: (key) => {
                // 关掉「指令」窗口 → 图片/色调预览也要退出
                if (key === 'cmd' && state.selCmd) clearCommandPreview();
            }
        });
    }
    MapView.setHandlers({
        onHover: onHoverCell,
        onSelectEvent: (ev) => focusEvent(ev, false),
        onMapClick: onMapClick,
        onPaint: onPaintCell,
        onStrokeStart: onStrokeStart,
        onStrokeEnd: onStrokeEnd,
        onPhotoMove: onPhotoMove
    });

    $('btnOpen').addEventListener('click', openWorkspace);
    $('btnNewProject').addEventListener('click', openNewProjectDialog);
    $('btnSave').addEventListener('click', saveCurrent);
    $('btnExport').addEventListener('click', exportCurrent);
    $('mapSelect').addEventListener('change', (e) => {
        const id = Number(e.target.value);
        if (Number.isNaN(id) || e.target.value === '') return;
        if (state.dirty && !window.confirm('当前地图有未保存的修改，切走会丢失，确定继续？')) {
            e.target.value = String(state.current ? state.current.id : '');
            return;
        }
        loadMap(id);
    });
    $('btnZoomIn').addEventListener('click', () => MapView.setZoom(MapView.getZoom() * 1.25));
    $('btnZoomOut').addEventListener('click', () => MapView.setZoom(MapView.getZoom() / 1.25));
    $('btnFit').addEventListener('click', () => MapView.fit());

    // ---- 工作区 / 新建项目 对话框按钮 ----
    $('wsClose').addEventListener('click', closeWorkspaceDialog);
    $('wsPickAgain').addEventListener('click', pickAgainWorkspace);
    $('wsLegacy').addEventListener('click', () => {
        closeWorkspaceDialog();
        openProject({ legacy: true });
    });
    $('wsNewBtn').addEventListener('click', openNewProjectDialog);
    $('npClose').addEventListener('click', closeNewProjectDialog);
    $('npCancel').addEventListener('click', closeNewProjectDialog);
    $('npCreate').addEventListener('click', createNewProject);
    $('npName').addEventListener('input', validateNewProjectName);
    $('npName').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            createNewProject();
        }
    });

    // ---- 刷新后恢复上次工作区 / 上次工程（Chrome / Edge） ----
    (async function initRestore() {
        refreshWorkspaceButtons();
        if (!window.DirHandle || !DirHandle.supported()) return;
        // 优先恢复工作区；旧版本只存了单个工程句柄时继续兼容
        let wrec = null;
        try { wrec = await DirHandle.load({ key: WS_KEY }); } catch (e) { wrec = null; }
        if (wrec && wrec.handle) {
            const perm = await DirHandle.query(wrec.handle);
            if (perm === 'granted') {
                restoreWorkspaceAccess(wrec.handle, wrec.lastProject);
                return;
            }
            if (perm !== 'prompt') return;
            const b = $('btnRestore');
            if (!b) return;
            b.textContent = `恢复工作区「${wrec.name || '上次工作区'}」`;
            b.title = '上次打开过的工作区，点一下即可恢复访问（Chrome / Edge）';
            b.classList.remove('hidden');
            b.addEventListener('click', () => restoreWorkspaceAccess(wrec.handle, wrec.lastProject));
            return;
        }
        let rec = null;
        try { rec = await DirHandle.load(); } catch (e) { return; }
        if (!rec || !rec.handle) return;
        const perm = await DirHandle.query(rec.handle);
        if (perm === 'granted') {
            openProject({ handle: rec.handle });
            return;
        }
        if (perm !== 'prompt') return;
        const b = $('btnRestore');
        if (!b) return;
        b.textContent = `恢复「${rec.name || '上次工程'}」`;
        b.classList.remove('hidden');
        b.addEventListener('click', () => openProject({ handle: rec.handle }));
    })();

    // ---- 地图列表 / 新建地图 / 快捷按钮 ----
    $('btnMapNew').addEventListener('click', () => {
        const box = $('newMapBox');
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) {
            fillNewMapTilesets();
            $('newMapName').focus();
        }
    });
    $('btnMapCancel').addEventListener('click', () => $('newMapBox').classList.add('hidden'));
    $('btnMapCreate').addEventListener('click', createMap);
    $('btnDrawMap').addEventListener('click', () => {
        if (!state.current) return setStatus('先选一张地图', true);
        switchTab('tile');
    });
    $('btnViewEvents').addEventListener('click', () => {
        if (!state.current) return setStatus('先选一张地图', true);
        switchTab('event');
    });

    // ---- 地图设置：图块组 / BGM / 环境音 / 远景 ----
    $('infoTilesetSelect').addEventListener('change', (e) => {
        applyMapSetting({ tilesetId: Number(e.target.value) });
    });
    $('infoMusic').addEventListener('change', (e) => applyMapSetting({ music: e.target.value.trim() }));
    $('infoEnv').addEventListener('change', (e) => applyMapSetting({ env: e.target.value.trim() }));
    $('infoFar').addEventListener('change', (e) => applyMapSetting({ far: e.target.value.trim() }));

    function bindPickerButton(id, conf) {
        const btn = $(id);
        if (!btn) return;
        btn.addEventListener('click', () => {
            if (!state.current) return setStatus('先选一张地图', true);
            if (!window.FilePicker) return setStatus('文件选择器不可用', true);
            FilePicker.open({
                kind: conf.kind,
                roots: conf.roots,
                title: conf.title,
                value: conf.get(),
                onPick: (v) => applyMapSetting(conf.set(v || ''))
            });
        });
    }
    bindPickerButton('btnPickMusic', {
        kind: 'audio', roots: ['audio/BGM'], title: '选择背景音乐',
        get: () => $('infoMusic').value, set: (v) => ({ music: v })
    });
    bindPickerButton('btnPickEnv', {
        kind: 'audio', roots: ['audio/ENV'], title: '选择环境音',
        get: () => $('infoEnv').value, set: (v) => ({ env: v })
    });
    bindPickerButton('btnPickFar', {
        kind: 'image', roots: ['image/parallax'], title: '选择远景图片',
        get: () => $('infoFar').value, set: (v) => ({ far: v })
    });

    // ---- 图层 / 工具 ----
    // 图层用三个方块数字直接点（0/1/2 对应 layers[0..2]，快捷键 1/2/3）
    let layerButtons = [];
    try { layerButtons = Array.from(document.querySelectorAll('.layer-btn')); } catch (e) { layerButtons = []; }

    function setLayer(n) {
        const isEvents = n === 'events' || n === 'E';
        const layer = isEvents ? 'events' : Math.max(0, Math.min(2, Number(n) || 0));
        state.layer = layer;
        MapView.setLayer(layer);
        for (const btn of layerButtons) {
            const v = btn.dataset.layer;
            btn.classList.toggle('active', isEvents ? v === 'events' : String(layer) === v);
        }
        setStatus(isEvents
            ? '事件层：点一个事件查看/编辑，点空格新建事件（这一层不改图块）'
            : `当前编辑层：${layer}`);
    }

    for (const btn of layerButtons) {
        btn.addEventListener('click', () => setLayer(btn.dataset.layer));
    }

    const toolButtons = {
        brush: $('toolBrush'),
        erase: $('toolEraser'),
        rect: $('toolRect'),
        fill: $('toolFill'),
        pan: $('toolPan')
    };

    function setTool(name) {
        const shape = name === 'rect' || name === 'fill';
        MapView.setPaintMode(shape ? 'brush' : name);
        MapView.setTool(shape ? name : 'brush');
        for (const [k, btn] of Object.entries(toolButtons)) {
            btn.classList.toggle('active', k === name);
        }
        const tips = {
            pan: '平移模式',
            brush: '画笔：左键绘制',
            erase: '橡皮：左键擦除',
            rect: '矩形：按住左键拖出一个范围，松开填充（右键仍是橡皮）',
            fill: '填充：左键点击，把相连的同号图块整片替换（右键仍是橡皮）'
        };
        setStatus(tips[name] || '');
    }

    toolButtons.brush.addEventListener('click', () => setTool('brush'));
    toolButtons.erase.addEventListener('click', () => setTool('erase'));
    toolButtons.rect.addEventListener('click', () => setTool('rect'));
    toolButtons.fill.addEventListener('click', () => setTool('fill'));
    toolButtons.pan.addEventListener('click', () => setTool('pan'));

    // ---- 撤销 / 重做 ----
    $('btnUndo').addEventListener('click', undo);
    $('btnRedo').addEventListener('click', redo);

    // ---- 调色板：自动槽位 / 图集区域框选 ----
    // 上方 7 格 = 自动图块槽位 col 0..6（-2..-8）；空图块恒为 -1，由橡皮擦写入
    function selectAutoSlot(col) {
        const m = state.current;
        if (!m || !m.tileset) return;
        if (col < 0 || col >= 7) return;
        const autoName = ((m.tileset.raw.auto || [])[col + 1] || '');
        if (!autoName) {
            setStatus(`自动图块槽 ${col + 1} 还没有配置图片`);
            return;
        }
        state.selectedTile = -(col + 2);
        state.tileSel = null;
        $('selTile').textContent = '自动 ' + (col + 1);
        drawPalette(m);
        setStatus(`已选中自动图块 ${col + 1}（${autoName}）`);
    }

    function palettePos(e) {
        const cv = $('palette');
        const rect = cv.getBoundingClientRect();
        if (!rect || !rect.width || !rect.height) return null;
        const x = (e.clientX - rect.left) * (cv.width / rect.width);
        const y = (e.clientY - rect.top) * (cv.height / rect.height);
        return { x, y, col: Math.floor(x / 32), band: Math.floor(y / 32) };
    }

    let paletteDrag = null;

    $('palette').addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        const m = state.current;
        if (!m || !m.tileset) return;
        const p = palettePos(e);
        if (!p) return;
        if (p.band === 0) {
            if (p.col >= 0 && p.col < 7) {
                selectAutoSlot(p.col);
                e.preventDefault();
            }
            return;
        }
        const row = p.band - 1;
        if (p.col < 0 || p.col >= m.tileset.cols || row < 0 || row >= m.tileset.rows) return;
        paletteDrag = { x0: p.col, y0: row, x1: p.col, y1: row };
        e.preventDefault();
        drawPalette(m);
    });

    window.addEventListener('mousemove', (e) => {
        if (!paletteDrag) return;
        const m = state.current;
        if (!m || !m.tileset) { paletteDrag = null; return; }
        const p = palettePos(e);
        if (!p) return;
        const col = Math.max(0, Math.min(m.tileset.cols - 1, p.col));
        const row = Math.max(0, Math.min(m.tileset.rows - 1, p.band - 1));
        if (col !== paletteDrag.x1 || row !== paletteDrag.y1) {
            paletteDrag.x1 = col;
            paletteDrag.y1 = row;
            drawPalette(m);
        }
    });

    window.addEventListener('mouseup', () => {
        if (!paletteDrag) return;
        const d = paletteDrag;
        paletteDrag = null;
        const m = state.current;
        if (!m || !m.tileset) return;
        const c0 = Math.min(d.x0, d.x1), c1 = Math.max(d.x0, d.x1);
        const r0 = Math.min(d.y0, d.y1), r1 = Math.max(d.y0, d.y1);
        state.tileSel = { c0, r0, c1, r1 };
        state.selectedTile = r0 * m.tileset.cols + c0;
        const w = c1 - c0 + 1, h = r1 - r0 + 1;
        $('selTile').textContent = (w > 1 || h > 1) ? `#${state.selectedTile}（${w}×${h}）` : '#' + state.selectedTile;
        drawPalette(m);
        setStatus((w > 1 || h > 1)
            ? `已框选 ${w}×${h} 图块（#${state.selectedTile} 起）：落笔点为左上角整体绘制，继续涂抹按图样平铺`
            : `已选中图块 #${state.selectedTile}`);
    });

    // ---- 快捷键 ----
    window.addEventListener('keydown', (e) => {
        if (document.body.classList.contains('playing')) return; // 试玩中，编辑器快捷键让位
        if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (e.shiftKey) redo(); else undo();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            redo();
            return;
        }
        if (e.ctrlKey || e.metaKey) return;

        if (e.key === 'Escape') {
            if (state.mapPick) {
                state.mapPick = false;
                if (MapView.setPickMode) MapView.setPickMode(null);
                setStatus('已取消选点');
                return;
            }
            if (state.pendingMove) {
                state.pendingMove = null;
                setStatus('已取消移动');
                return;
            }
            if (state.selCmd) {
                clearCommandPreview();
                switchTab('event');
                return;
            }
        }

        if (e.key === '1' || e.key === '2' || e.key === '3') {
            setLayer(Number(e.key) - 1);
        } else if (e.key === '4') setLayer('events');
        else if (e.key === 'b' || e.key === 'B') setTool('brush');
        else if (e.key === 'e' || e.key === 'E') setTool('erase');
        else if (e.key === 'p' || e.key === 'P') setTool('pan');
    });

    // 同步缩放百分比显示
    let lastZoom = -1;
    (function tick() {
        const z = MapView.getZoom();
        if (z !== lastZoom) {
            lastZoom = z;
            $('zoomLabel').textContent = Math.round(z * 100) + '%';
        }
        requestAnimationFrame(tick);
    })();

    /* ---------------- 工作区 / 新建项目 ---------------- */

    function wsSupported() {
        return !!(window.SeWorkspace && window.SeWorkspace.supported());
    }

    function refreshWorkspaceButtons() {
        const np = $('btnNewProject');
        if (!np) return;
        const can = wsSupported();
        np.disabled = !can;
        np.title = can
            ? '在工作区里新建一个空白示例项目'
            : '当前浏览器不支持直接写盘（请使用 Chrome / Edge），只能打开已有工程';
    }

    function closeWorkspaceDialog() {
        const d = $('workspaceDialog');
        if (d) d.classList.add('hidden');
    }

    function closeNewProjectDialog() {
        const d = $('newProjectDialog');
        if (d) d.classList.add('hidden');
    }

    /** 把当前工作区句柄与上次打开的项目记到 IndexedDB（key = workspace） */
    function saveWorkspaceState(extra) {
        if (!state.workspaceHandle || !window.DirHandle) return;
        const data = Object.assign({
            lastProject: state.projectEntry && state.projectEntry.path ? state.projectEntry.path : ''
        }, extra || {});
        try {
            DirHandle.save(state.workspaceHandle, { key: WS_KEY, extra: data }).catch(() => {});
        } catch (e) { /* ignore */ }
    }

    /** 检查/申请权限并扫描工作区；成功后更新 state */
    async function syncWorkspacePlugins(info) {
        if (!window.SePluginManager || !info) return null;
        try {
            return await SePluginManager.configure(info, { target: 'editor' });
        } catch (e) {
            console.warn('[plugin] 读取工作区插件失败', e);
            setStatus('插件加载失败：' + (e && e.message ? e.message : e), true);
            return null;
        }
    }

    async function saveWorkspacePluginConfig(rec, key, value) {
        try {
            const res = await SePluginManager.setConfig(rec.key, { [key]: value });
            if (!res || !res.ok) {
                setStatus('保存插件配置失败：' + ((res && res.error) || '未知错误'), true);
                return false;
            }
            return true;
        } catch (e) {
            setStatus('保存插件配置失败：' + (e && e.message ? e.message : e), true);
            return false;
        }
    }

    function pluginConfigControl(rec, field) {
        const value = rec.config && Object.prototype.hasOwnProperty.call(rec.config, field.key)
            ? rec.config[field.key] : field.default;
        const commit = async (v) => {
            const ok = await saveWorkspacePluginConfig(rec, field.key, v);
            if (ok) renderWorkspaceDialog(state.workspaceInfo);
        };
        if (field.type === 'boolean') {
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!value;
            cb.addEventListener('change', () => commit(!!cb.checked));
            return cb;
        }
        if (field.type === 'select') {
            const sel = document.createElement('select');
            sel.className = 'select input-sm';
            for (const o of (field.options || [])) {
                const op = document.createElement('option');
                op.value = String(o.value);
                op.textContent = o.label != null ? String(o.label) : String(o.value);
                if (String(o.value) === String(value)) op.selected = true;
                sel.appendChild(op);
            }
            sel.addEventListener('change', () => commit(sel.value));
            return sel;
        }
        const input = document.createElement(field.type === 'textarea' ? 'textarea' : 'input');
        input.className = 'input input-sm';
        if (field.type === 'number') {
            input.type = 'number';
            if (field.min !== undefined) input.min = String(field.min);
            if (field.max !== undefined) input.max = String(field.max);
        } else if (field.type !== 'textarea') {
            input.type = 'text';
        }
        input.value = value == null ? '' : String(value);
        input.addEventListener('change', () => {
            let v = input.value;
            if (field.type === 'number') {
                v = Number(v);
                if (!Number.isFinite(v)) v = field.default;
                if (field.min !== undefined) v = Math.max(field.min, v);
                if (field.max !== undefined) v = Math.min(field.max, v);
            }
            commit(v);
        });
        return input;
    }

    function renderPluginManagerList(plist, info) {
        const recs = (window.SePluginManager && typeof SePluginManager.getPlugins === 'function')
            ? SePluginManager.getPlugins() : [];
        const plugins = recs.length ? recs : (Array.isArray(info.plugins) ? info.plugins : []);
        const managed = recs.length > 0;
        if (!plugins.length) {
            plist.appendChild(wsEl('div', 'ws-empty', '还没有插件。把插件放进 plugins/<id>/manifest.json，重新打开工作区即可在这里启用和配置。'));
            return 0;
        }
        for (const p of plugins) {
            const row = wsEl('div', 'ws-plugin' + (p.valid ? '' : ' ws-plugin-bad') + (managed && p.enabled === false ? ' ws-plugin-off' : ''));
            const head = wsEl('div', 'ws-plugin-head');
            const toggle = wsEl('label', 'ws-plugin-toggle');
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = managed ? (p.enabled !== false && p.status !== 'disabled') : !!p.valid;
            if (!managed || !p.valid || p.status === 'builtin') cb.disabled = true;
            cb.title = managed
                ? (p.status === 'builtin' ? '内置插件不能在这里开关' : '启用 / 停用插件')
                : '当前无法加载插件';
            if (managed) {
                cb.addEventListener('change', async () => {
                    const res = await SePluginManager.setEnabled(p.key, cb.checked);
                    if (!res || !res.ok) {
                        setStatus('插件「' + (p.name || p.id) + '」' + ((res && res.error) || '操作失败'), true);
                        cb.checked = !cb.checked;
                    }
                    renderWorkspaceDialog(state.workspaceInfo);
                });
            }
            toggle.appendChild(cb);
            toggle.appendChild(wsEl('span', 'ws-badge', p.type || 'plugin'));
            toggle.appendChild(wsEl('span', 'ws-plugin-name', p.name || p.id || p.folder || '未命名插件'));
            head.appendChild(toggle);
            if (managed) {
                const st = p.status === 'loaded' ? '已启用'
                    : (p.status === 'disabled' ? '已停用'
                    : (p.status === 'error' ? '加载失败'
                    : (p.status === 'builtin' ? '内置加载'
                    : (p.valid ? '' : '清单无效'))));
                if (st) head.appendChild(wsEl('span', 'ws-plugin-state ws-plugin-state-' + (p.status || 'invalid'), st));
            } else if (!p.valid) {
                head.appendChild(wsEl('span', 'ws-plugin-state ws-plugin-state-error', '清单无效'));
            }
            row.appendChild(head);
            const meta = [p.id || p.folder || '', p.version ? 'v' + p.version : '', p.path || ''].filter(Boolean).join(' · ');
            if (meta) row.appendChild(wsEl('div', 'ws-plugin-meta', meta));
            if (p.description) row.appendChild(wsEl('div', 'ws-plugin-desc', p.description));
            if (!p.valid && p.error) row.appendChild(wsEl('div', 'ws-plugin-err-line', p.error));
            if (managed && p.status === 'error' && p.error) row.appendChild(wsEl('div', 'ws-plugin-err-line', p.error));
            if (managed && p.schema && p.schema.length) {
                const cfg = wsEl('div', 'ws-plugin-config');
                for (const f of p.schema) {
                    const line = wsEl('label', 'ws-plugin-field');
                    line.appendChild(wsEl('span', 'ws-plugin-field-label', f.label || f.key));
                    line.appendChild(pluginConfigControl(p, f));
                    if (f.description) line.appendChild(wsEl('span', 'ws-plugin-field-desc', f.description));
                    cfg.appendChild(line);
                }
                row.appendChild(cfg);
            }
            row.title = p.path || '';
            plist.appendChild(row);
        }
        return plugins.length;
    }

    async function scanWorkspaceHandle(handle) {
        if (!handle) throw new Error('没有工作区目录');
        const perm = await DirHandle.query(handle);
        if (perm !== 'granted') {
            const got = await DirHandle.request(handle);
            if (got !== 'granted') throw new Error('没有获得工作区的访问权限');
        }
        setStatus('正在扫描工作区…');
        const info = await SeWorkspace.scan(handle);
        state.workspaceHandle = handle;
        state.workspaceName = info.name || handle.name || '工作区';
        state.workspaceInfo = info;
        state.workspaceSource = 'fsa';
        state.workspaceMap = null;
        await syncWorkspacePlugins(info);
        return info;
    }

    function adoptMapWorkspace(picked, info) {
        state.workspaceHandle = null;
        state.workspaceName = (picked && picked.name) || '工作区';
        state.workspaceInfo = info;
        state.workspaceSource = 'map';
        state.workspaceMap = (picked && picked.map) || null;
        return info;
    }

    /** 选择工作区：支持 FSA 用目录句柄，不支持时退回 webkitdirectory 只读工作区 */
    async function chooseWorkspace() {
        if (wsSupported()) {
            let handle = null;
            try { handle = await SeWorkspace.pick(); }
            catch (e) { setStatus('已取消选择', false); return null; }
            const prevHandle = state.workspaceHandle;
            const info = await scanWorkspaceHandle(handle);
            if (prevHandle !== handle) state.projectEntry = null;
            saveWorkspaceState();
            return info;
        }
        if (window.SeWorkspace && SeWorkspace.pickMap) {
            let picked = null;
            try { picked = await SeWorkspace.pickMap(); }
            catch (e) { setStatus('已取消选择', false); return null; }
            const info = await SeWorkspace.scanMap(picked.map, picked.name);
            adoptMapWorkspace(picked, info);
            await syncWorkspacePlugins(info);
            return info;
        }
        return null;
    }

    function wsEl(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text != null) el.textContent = text;
        return el;
    }

    function renderWorkspaceDialog(info) {
        const projects = Array.isArray(info.projects) ? info.projects : [];
        const plugins = Array.isArray(info.plugins) ? info.plugins : [];
        const warnings = Array.isArray(info.warnings) ? info.warnings : [];
        const managedPlugins = (window.SePluginManager && typeof SePluginManager.getPlugins === 'function')
            ? SePluginManager.getPlugins() : [];
        const pluginTotal = managedPlugins.length || plugins.length;

        const sub = $('wsSub');
        if (sub) {
            const parts = [info.name || state.workspaceName || '工作区', `${projects.length} 个项目`, `${pluginTotal} 个插件`];
            if (info.source === 'map' || state.workspaceSource === 'map') parts.push('只读模式（webkitdirectory）');
            sub.textContent = parts.join(' · ');
        }

        const newBtn = $('wsNewBtn');
        if (newBtn) {
            newBtn.disabled = !wsSupported();
            newBtn.title = wsSupported() ? '在工作区里创建一个示例项目' : '只读模式：当前浏览器不支持直接写盘';
        }

        const list = $('wsProjects');
        if (list) {
            list.innerHTML = '';
            if (!projects.length) {
                list.appendChild(wsEl('div', 'ws-empty', '这个工作区里还没有项目。点右上角「＋ 新建项目」创建一个。'));
            }
            for (const p of projects) {
                const row = wsEl('div', 'ws-project');
                const box = wsEl('div', 'ws-project-info');
                box.appendChild(wsEl('div', 'ws-project-name', p.gameName || p.name || '未命名项目'));
                const metaBits = [p.path ? p.path : '（工作区根目录）'];
                if (p.folder && p.folder !== (p.gameName || p.name)) metaBits.push('文件夹 ' + p.folder);
                if (p.mapCount) metaBits.push(p.mapCount + ' 张地图');
                box.appendChild(wsEl('div', 'ws-project-meta', metaBits.join(' · ')));
                row.appendChild(box);
                const open = wsEl('button', 'btn tiny primary', '打开');
                open.addEventListener('click', () => {
                    closeWorkspaceDialog();
                    openProject({ project: p });
                });
                row.appendChild(open);
                list.appendChild(row);
            }
        }

        const plist = $('wsPlugins');
        const pcount = $('wsPluginCount');
        if (plist) {
            plist.innerHTML = '';
            const shown = renderPluginManagerList(plist, info);
            if (pcount) pcount.textContent = shown ? `${shown} 个` : '';
        }

        const warn = $('wsWarnings');
        if (warn) warn.textContent = warnings.join('\n');
    }

    function showWorkspaceDialog(info) {
        if (!info) return;
        renderWorkspaceDialog(info);
        const d = $('workspaceDialog');
        if (d) d.classList.remove('hidden');
    }

    async function restoreWorkspaceAccess(handle, lastProject) {
        try {
            const info = await scanWorkspaceHandle(handle);
            saveWorkspaceState();
            const entry = lastProject ? info.projects.find((p) => p.path === lastProject) : null;
            if (entry) await openProject({ project: entry });
            else showWorkspaceDialog(info);
        } catch (e) {
            console.error(e);
            setStatus('读取工作区失败：' + (e && e.message ? e.message : e), true);
        }
    }

    /** 顶栏「打开工作区」 */
    async function openWorkspace(opts) {
        // 没有工作区模块（旧浏览器 / 无工作区模块）时保持原来的打开工程流程
        if (!window.SeWorkspace) return openProject(opts);
        const opt = opts || {};
        try {
            if (opt.handle) {
                const info = await scanWorkspaceHandle(opt.handle);
                saveWorkspaceState();
                const entry = opt.lastProject ? info.projects.find((p) => p.path === opt.lastProject) : null;
                if (entry) await openProject({ project: entry });
                else showWorkspaceDialog(info);
                return;
            }
            if (state.workspaceSource === 'fsa' && state.workspaceHandle) {
                try {
                    const info = await scanWorkspaceHandle(state.workspaceHandle);
                    saveWorkspaceState();
                    showWorkspaceDialog(info);
                    return;
                } catch (e) {
                    console.warn('[workspace] 扫描旧工作区失败，重新选择', e);
                    state.workspaceHandle = null;
                    state.workspaceInfo = null;
                    state.workspaceSource = '';
                }
            }
            const info = await chooseWorkspace();
            if (!info) return;
            showWorkspaceDialog(info);
        } catch (e) {
            console.error(e);
            setStatus('打开工作区失败：' + (e && e.message ? e.message : e), true);
        }
    }

    async function pickAgainWorkspace() {
        try {
            const info = await chooseWorkspace();
            if (info) showWorkspaceDialog(info);
        } catch (e) {
            console.error(e);
            setStatus('切换工作区失败：' + (e && e.message ? e.message : e), true);
        }
    }

    function validateNewProjectName() {
        const input = $('npName');
        const hint = $('npHint');
        const createBtn = $('npCreate');
        if (!input || !hint || !createBtn) return { ok: false, name: '', error: '' };
        const raw = input.value;
        const v = window.SeWorkspace ? SeWorkspace.validateName(raw)
            : { ok: false, name: '', error: '缺少工作区模块' };
        let err = v.error || '';
        if (v.ok) {
            const path = `projects/${v.name}`;
            const projects = (state.workspaceInfo && state.workspaceInfo.projects) || [];
            if (projects.some((p) => p.path === path)) err = `已存在同名项目「${v.name}」，请换个名字`;
        }
        if (!raw.trim()) {
            hint.textContent = '输入一个项目名，例如「我的游戏」';
            hint.classList.remove('err');
            createBtn.disabled = true;
            return { ok: false, name: v.name || '', error: '' };
        }
        hint.textContent = err || '项目会创建在 projects/ 下';
        hint.classList.toggle('err', !!err);
        createBtn.disabled = !v.ok || !!err;
        return { ok: v.ok && !err, name: v.name, error: err };
    }

    function openNewProjectDialog() {
        if (!wsSupported()) {
            setStatus('当前浏览器不支持直接写盘，请使用 Chrome / Edge 创建项目', true);
            return;
        }
        const start = () => {
            const input = $('npName');
            if (input) input.value = '';
            const tinfo = SeWorkspace.templateInfo ? SeWorkspace.templateInfo() : null;
            const temp = $('npTemplate');
            if (temp) {
                temp.textContent = tinfo
                    ? `模板：${tinfo.name} · ${tinfo.fileCount} 个文件\n${tinfo.description}`
                    : '找不到内置示例项目模板';
            }
            const hint = $('npHint');
            if (hint) { hint.textContent = '项目会创建在 projects/ 下'; hint.classList.remove('err'); }
            const createBtn = $('npCreate');
            if (createBtn) createBtn.disabled = true;
            const d = $('newProjectDialog');
            if (d) d.classList.remove('hidden');
            try { if (input) input.focus(); } catch (e) { /* ignore */ }
        };
        if (state.workspaceSource === 'fsa' && state.workspaceHandle) {
            start();
            return;
        }
        // 还没有工作区：先选一个，再打开新建框
        chooseWorkspace().then((info) => {
            if (!info) return;
            if (state.workspaceSource === 'fsa' && state.workspaceHandle) {
                saveWorkspaceState();
                start();
            }
        }).catch((e) => {
            console.error(e);
            setStatus('选择工作区失败：' + (e && e.message ? e.message : e), true);
        });
    }

    async function createNewProject() {
        const v = validateNewProjectName();
        if (!v.ok) return;
        if (!state.workspaceHandle || state.workspaceSource !== 'fsa') {
            setStatus('请先打开一个可写的工作区', true);
            return;
        }
        const btn = $('npCreate');
        if (!btn || btn.disabled) return;
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = '创建中…';
        const hint = $('npHint');
        if (hint) { hint.textContent = '正在复制示例项目…'; hint.classList.remove('err'); }
        try {
            const perm = await DirHandle.query(state.workspaceHandle);
            if (perm !== 'granted') {
                const got = await DirHandle.request(state.workspaceHandle);
                if (got !== 'granted') throw new Error('没有获得工作区的写入权限');
            }
            const entry = await SeWorkspace.createProject(state.workspaceHandle, v.name);
            setStatus(`已创建项目「${v.name}」`);
            closeNewProjectDialog();
            closeWorkspaceDialog();
            try {
                const info = await SeWorkspace.scan(state.workspaceHandle);
                state.workspaceInfo = info;
                state.workspaceName = info.name || state.workspaceName;
                await syncWorkspacePlugins(info);
            } catch (e) { /* 扫描失败不影响打开新项目 */ }
            await openProject({ project: entry });
        } catch (e) {
            console.error(e);
            if (hint) {
                hint.textContent = '创建失败：' + (e && e.message ? e.message : e);
                hint.classList.add('err');
            }
            setStatus('创建项目失败：' + (e && e.message ? e.message : e), true);
        } finally {
            btn.disabled = false;
            btn.textContent = label;
        }
    }

    /* ---------------- 工程 ---------------- */

    /**
     * 接管一个目录句柄：检查/申请权限 → 递归读取 → 交给 SeLoader。
     * 同时把这个句柄留作保存目录，避免再选一次。
     */
    async function adoptDirHandle(handle) {
        const perm = await DirHandle.query(handle);
        if (perm !== 'granted') {
            const got = await DirHandle.request(handle);
            if (got !== 'granted') throw new Error('没有获得文件夹的访问权限');
        }
        setStatus('正在读取文件夹…');
        const map = await DirHandle.walk(handle);
        SeLoader.adoptFileMap(map);
        state.dirHandle = handle;
        state.writeHandle = handle;
        DirHandle.save(handle).catch(() => {});
        const rb = $('btnRestore');
        if (rb) rb.classList.add('hidden');
    }

    async function openProject(opts) {
        const btn = $('btnOpen');
        if (btn.disabled) return;
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = '读取中…';
        state.dirHandle = null;
        state.writeHandle = null;
        state.stuffs = [];
        state.mapPick = false;
        if (MapView.setPickMode) MapView.setPickMode(null);

        try {
            const opt = opts || {};
            if (opt.project) {
                // 从工作区打开项目：文件路径相对项目根，写盘句柄指向项目自身
                const entry = opt.project;
                btn.textContent = '读取中…';
                setStatus(`正在读取项目「${entry.gameName || entry.name || ''}」…`);
                if (entry.source === 'fsa' && entry.handle) {
                    const perm = await DirHandle.query(entry.handle);
                    if (perm !== 'granted') {
                        const got = await DirHandle.request(entry.handle);
                        if (got !== 'granted') throw new Error('没有获得项目文件夹的访问权限');
                    }
                    const map = await SeWorkspace.projectFileMap(entry);
                    SeLoader.adoptFileMap(map);
                    state.dirHandle = entry.handle;
                } else {
                    const map = await SeWorkspace.projectFileMap(entry);
                    if (!map || !map.size) throw new Error('项目文件为空');
                    SeLoader.adoptFileMap(map);
                    state.dirHandle = null;
                }
                state.projectEntry = entry;
                state.writeHandle = state.dirHandle || null;
                const rb = $('btnRestore');
                if (rb) rb.classList.add('hidden');
            } else if (opt.handle) {
                btn.textContent = '恢复中…';
                await adoptDirHandle(opt.handle);
                state.projectEntry = {
                    name: opt.handle.name || '工程',
                    folder: opt.handle.name || '',
                    path: '',
                    source: 'fsa',
                    handle: opt.handle,
                    gameName: '',
                    mapCount: 0
                };
            } else if (window.DirHandle && DirHandle.supported()) {
                // 旧方式：直接选一个包含 data/ 与 image/ 的工程根目录
                setStatus('请选择游戏工程文件夹（Chrome / Edge 会记住，刷新后可一键恢复）…');
                let picked = null;
                try {
                    picked = await DirHandle.pick();
                } catch (e) {
                    setStatus('已取消选择', false);
                    return;
                }
                await adoptDirHandle(picked);
                state.projectEntry = {
                    name: picked.name || '工程',
                    folder: picked.name || '',
                    path: '',
                    source: 'fsa',
                    handle: picked,
                    gameName: '',
                    mapCount: 0
                };
            } else {
                try {
                    setStatus('请选择游戏工程文件夹…');
                    await SeLoader.pickFolder();
                } catch (e) {
                    setStatus('已取消选择', false);
                    return;
                }
                state.projectEntry = {
                    name: '本地工程', folder: '', path: '', source: 'map',
                    workspaceMap: null, gameName: '', mapCount: 0
                };
            }

            console.log(`[editor] 已载入 ${SeLoader.fileCount} 个文件`);
            setStatus(`已载入 ${SeLoader.fileCount} 个文件，正在读取工程…`);

            if (!SeLoader.exists('data/system.json')) {
                const all = SeLoader.listFiles('');
                const sample = all.slice(0, 5).join('、') || '（空）';
                const deeper = all.find((p) => p.endsWith('data/system.json'));
                let msg = `找不到 data/system.json\n` +
                    `已载入 ${SeLoader.fileCount} 个文件，例如：${sample}\n` +
                    `请选择包含 data/ 与 image/ 的「游戏根目录」。`;
                if (deeper) {
                    msg += `\n\n检测到更深一层的路径：${deeper}\n→ 请选择往里再进一层的文件夹。`;
                }
                throw new Error(msg);
            }

            state.system = await SeLoader.loadJSON('data/system.json');
            const infoText = await SeLoader.loadText('data/mapinfos.json');
            const info = JSON.parse(infoText);
            state.mapinfos = (info.MapList || []).slice().sort((a, b) => a.Order - b.Order);

            await loadDatabases();
            // 图块组只在 tilesets.json 里存一份：让地图/调色板与设置共用同一个数组，
            // 这样通行/覆盖编辑改的就是待保存的那份数据。
            state.tilesets = (state.dbs.tileset && state.dbs.tileset.raw.tilesetList) || [];
            // 地图顺序/名称也在这里编辑，把它当成一份可保存的「设置」文档
            state.dbs.mapinfos = {
                def: { key: 'mapinfos', path: 'data/mapinfos.json' },
                path: 'data/mapinfos.json',
                raw: info,
                rawText: infoText,
                style: SeSerialize.detect(infoText)
            };
            try {
                const stText = await SeLoader.loadText('data/stuffs.json');
                const st = JSON.parse(stText);
                state.stuffs = Array.isArray(st.stuffs) ? st.stuffs : [];
            } catch (e) {
                state.stuffs = [];
            }
            fillNewMapTilesets();
            renderMapList();

            tilesetCache.clear();
            const projTag = state.projectEntry && state.projectEntry.path ? '@' + state.projectEntry.path : '';
            state.projectKey = `${state.system.GameName || 'project'}${projTag}#${state.mapinfos.length}`;
            // 有目录句柄时保存直接复用（同一个 readwrite 句柄）；旧路径才需要重新选
            state.writeHandle = state.dirHandle || null;
            updateSaveUi();
            restoreDbDrafts();

            $('projectName').textContent = `${state.system.GameName || '未命名游戏'} · ${state.mapinfos.length} 张地图`;
            $('emptyHint').classList.add('hidden');

            // 默认打开起始地图
            const startId = state.system.StartMapID;
            const target = state.mapinfos.find((m) => m.MapID === startId) || state.mapinfos[0];
            fillMapSelect(target ? target.MapID : null);
            if (target) {
                await loadMap(target.MapID);
            }
            if (target) setStatus('工程已打开');
            if (state.projectEntry && state.projectEntry.path && state.workspaceHandle) saveWorkspaceState();
            // PLUGIN API：工程加载完成
            await pluginEmit('project:load', {
                projectKey: state.projectKey,
                mapId: state.current ? state.current.id : null,
                mapCount: state.mapinfos.length,
                projectPath: state.projectEntry ? state.projectEntry.path : '',
                workspace: state.workspaceName || ''
            });
        } catch (e) {
            console.error(e);
            setStatus('读取失败：' + e.message, true);
        } finally {
            btn.disabled = false;
            btn.textContent = label;
        }
    }

    /* ---------------- 地图列表 / 新建地图 ---------------- */

    /** 顶栏地图下拉：按 state.mapinfos 的顺序重建，并尽量保留选中的地图 */
    function fillMapSelect(selectedId) {
        const sel = $('mapSelect');
        if (!sel) return;
        const keep = selectedId != null ? selectedId : (state.current ? state.current.id : null);
        sel.innerHTML = '';
        for (const m of state.mapinfos) {
            const opt = document.createElement('option');
            opt.value = String(m.MapID);
            opt.textContent = `${m.Order}. ${m.MapName}（id ${m.MapID}）`;
            sel.appendChild(opt);
        }
        sel.disabled = state.mapinfos.length === 0;
        if (keep != null && state.mapinfos.some((m) => String(m.MapID) === String(keep))) {
            sel.value = String(keep);
        }
    }

    function renderMapList() {
        const ul = $('mapList');
        if (!ul) return;
        ul.innerHTML = '';
        for (let idx = 0; idx < state.mapinfos.length; idx++) {
            const m = state.mapinfos[idx];
            const li = document.createElement('li');
            li.dataset.id = String(m.MapID);
            li.classList.toggle('active', !!state.current && state.current.id === m.MapID);

            const id = document.createElement('span');
            id.className = 'li-id';
            id.textContent = String(m.MapID);
            const nm = document.createElement('span');
            nm.className = 'li-name';
            nm.textContent = m.MapName || `地图 ${m.MapID}`;
            const meta = document.createElement('span');
            meta.className = 'li-pos';
            meta.textContent = m.MapPath || '';
            // 顺序调整：按钮只改列表顺序，不触发 li 的「打开地图」点击
            const act = document.createElement('span');
            act.className = 'li-act';
            const up = document.createElement('button');
            up.type = 'button';
            up.className = 'btn tiny li-move';
            up.title = '上移';
            if (typeof up.setAttribute === 'function') {
                up.setAttribute('aria-label', `上移地图 ${m.MapName || m.MapID}`);
            }
            up.disabled = idx === 0;
            up.innerHTML = window.SeIcons ? SeIcons.svg('chevrons-up', 14) : '↑';
            up.addEventListener('click', (e) => {
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                moveMapOrder(m.MapID, -1);
            });
            const down = document.createElement('button');
            down.type = 'button';
            down.className = 'btn tiny li-move';
            down.title = '下移';
            if (typeof down.setAttribute === 'function') {
                down.setAttribute('aria-label', `下移地图 ${m.MapName || m.MapID}`);
            }
            down.disabled = idx === state.mapinfos.length - 1;
            down.innerHTML = window.SeIcons ? SeIcons.svg('chevrons-down', 14) : '↓';
            down.addEventListener('click', (e) => {
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                moveMapOrder(m.MapID, 1);
            });
            act.append(up, down);
            li.append(id, nm, meta, act);
            li.addEventListener('click', () => {
                // 点已选中的地图：唤出地图信息（不再重复加载）
                if (state.current && state.current.id === m.MapID) {
                    if (window.Windows) Windows.open('info');
                    return;
                }
                chooseMap(m.MapID);
            });
            ul.appendChild(li);
        }
        $('mapCount').textContent = `${state.mapinfos.length} 张`;
    }

    /**
     * 上移/下移一张地图：同时写回 mapinfos.json 的 MapList 顺序并把 Order 重排成 0..n-1。
     * 只改展示顺序，不动 MapID / MapPath；MapID 仍用于事件与 system.StartMapID 引用。
     */
    function moveMapOrder(mapId, delta) {
        const list = state.mapinfos;
        if (!Array.isArray(list) || !list.length) return false;
        const from = list.findIndex((m) => String(m.MapID) === String(mapId));
        const dir = Number(delta) < 0 ? -1 : 1;
        const to = from < 0 ? -1 : from + dir;
        if (from < 0 || to < 0 || to >= list.length) return false;
        const [item] = list.splice(from, 1);
        list.splice(to, 0, item);
        for (let i = 0; i < list.length; i++) list[i].Order = i;
        const entry = state.dbs && state.dbs.mapinfos;
        if (entry && entry.raw) {
            entry.raw.MapList = list.slice();
            state.dbDirty.mapinfos = true;
        }
        renderMapList();
        fillMapSelect(state.current ? state.current.id : null);
        markDirty();
        updateSaveUi();
        setStatus(`地图「${item.MapName || item.MapID}」已移到第 ${to + 1} 位（保存时写入 mapinfos.json）`);
        return true;
    }

    async function chooseMap(id) {
        if (state.current && state.current.id === id) return;
        if (state.dirty && !window.confirm('当前地图有未保存的修改，切走会丢失，确定继续？')) return;
        const sel = $('mapSelect');
        if (sel) sel.value = String(id);
        await loadMap(id);
    }

    function fillNewMapTilesets() {
        const sel = $('newMapTileset');
        if (!sel) return;
        sel.innerHTML = '';
        for (const t of state.tilesets || []) {
            const opt = document.createElement('option');
            opt.value = String(t.id);
            opt.textContent = `${t.id}. ${t.name}`;
            sel.appendChild(opt);
        }
        if (state.current) sel.value = String(state.current.tilesetId);
    }

    /** 新建地图：写入内存地图 + mapinfos 条目，真正落盘交给保存 */
    function createMap() {
        const name = ($('newMapName').value || '').trim();
        const w = Math.max(1, Math.min(128, Number($('newMapW').value) || 0));
        const h = Math.max(1, Math.min(128, Number($('newMapH').value) || 0));
        const tilesetId = Number($('newMapTileset').value);

        if (!name) return setStatus('给新地图起个名字', true);
        if (!w || !h) return setStatus('长宽要大于 0', true);
        if (!Number.isFinite(tilesetId)) return setStatus('图块组没选', true);
        if (!window.SeSerialize) return setStatus('缺少 serialize.js，无法新建', true);

        const id = state.mapinfos.reduce((mx, m) => Math.max(mx, m.MapID), -1) + 1;
        const total = w * h;
        const raw = {
            MapID: id,
            Width: w,
            Height: h,
            TileID: tilesetId,
            FarImg: ($('newMapFar').value || '').trim(),
            music: ($('newMapMusic').value || '').trim(),
            env: ($('newMapEnv').value || '').trim(),
            MapEventList: [],
            md: [[[-1, total]], [[-1, total]], [[-1, total]]]
        };
        const style = state.dbs.mapinfos ? state.dbs.mapinfos.style : { pretty: true, crlf: true };
        const text = SeSerialize.dump(raw, style);
        const path = `data/map${id}.json`;
        state.newFiles.set(path, text);

        const order = state.mapinfos.reduce((mx, m) => Math.max(mx, m.Order), -1) + 1;
        const entry = { Order: order, MapID: id, MapName: name, MapPath: `map${id}.json` };
        state.dbs.mapinfos.raw.MapList.push(entry);
        state.dbDirty.mapinfos = true;
        state.mapinfos.push(entry);
        state.mapinfos.sort((a, b) => a.Order - b.Order);

        $('newMapBox').classList.add('hidden');
        $('newMapName').value = '';

        loadMap(id);
        renderMapList();
        updateSaveUi();
        setStatus(`已新建地图「${name}」${w}×${h}，保存时会写入 ${path} 与 mapinfos.json`);
    }

    /* ---------------- 右键菜单 / 格子操作 ---------------- */

    function closeMenu() {
        const old = document.querySelector('.ctx-menu');
        if (old && old.remove) old.remove();
        document.removeEventListener('mousedown', menuOutside, true);
        document.removeEventListener('keydown', menuEsc, true);
    }

    function menuOutside(e) {
        const m = document.querySelector('.ctx-menu');
        if (m && m.contains && !m.contains(e.target)) closeMenu();
    }

    function menuEsc(e) {
        if (e.key === 'Escape') closeMenu();
    }

    function showMenu(x, y, items) {
        closeMenu();
        if (!items || !items.length) return;
        const menu = document.createElement('div');
        menu.className = 'ctx-menu';
        for (const it of items) {
            const b = document.createElement('button');
            b.className = 'ctx-item' + (it.danger ? ' danger' : '');
            b.textContent = it.label;
            b.addEventListener('click', () => {
                closeMenu();
                if (it.onClick) it.onClick();
            });
            menu.appendChild(b);
        }
        menu.style.left = Math.min(x, window.innerWidth - 190) + 'px';
        menu.style.top = Math.min(y, window.innerHeight - 220) + 'px';
        document.body.appendChild(menu);
        setTimeout(() => {
            document.addEventListener('mousedown', menuOutside, true);
            document.addEventListener('keydown', menuEsc, true);
        }, 0);
    }

    /** 画布点击：第一次选中/切换，重复点击已选中的目标才弹菜单 */
    function onMapClick(p) {
        const cell = p.cell;
        const ev = p.event;

        if (state.pendingMove) {
            const id = state.pendingMove;
            state.pendingMove = null;
            moveEventTo(id, cell);
            return;
        }

        if (ev) {
            state.selectedCell = null;
            MapView.setSelectedCell(null);
            if (state.selectedEventId === ev.id) {
                showMenu(p.clientX, p.clientY, [
                    { label: '移动事件', onClick: () => beginMove(ev.id) },
                    { label: '复制事件', onClick: () => copyEvent(ev.id) },
                    { label: '删除事件', danger: true, onClick: () => deleteEvent(ev.id) }
                ]);
            } else {
                focusEvent(ev, false);
            }
            return;
        }

        const same = state.selectedCell &&
            state.selectedCell.x === cell.x && state.selectedCell.y === cell.y;
        state.selectedCell = { x: cell.x, y: cell.y };
        MapView.setSelectedCell(state.selectedCell);
        if (!same) {
            setStatus(`已选中格子 (${cell.x}, ${cell.y})，再点一次可新建事件 / 设为起点 / 粘贴`);
            return;
        }
        showCellMenu(cell, p.clientX, p.clientY);
    }

    function showCellMenu(cell, x, y) {
        const items = [
            { label: '新建事件', onClick: () => newEventAt(cell) },
            { label: '设为起点', onClick: () => setStartPoint(cell) }
        ];
        if (state.clipboardEvent) {
            items.push({ label: '粘贴事件', onClick: () => pasteEventAt(cell) });
        }
        showMenu(x, y, items);
    }

    function newEventAt(cell) {
        const ev = EventPanel.addEventAt(cell.x, cell.y);
        if (ev) {
            switchTab('event');
            setStatus(`已在 (${cell.x}, ${cell.y}) 新建事件 ${ev.id}`);
        }
    }

    function copyEvent(id) {
        const ev = EventPanel.getEvent(id);
        if (!ev) return;
        state.clipboardEvent = {
            name: `${ev.name} 副本`,
            pages: JSON.parse(JSON.stringify(ev.pages))
        };
        setStatus(`已复制事件 ${ev.id}「${ev.name}」；到目标格子再点一次 → 粘贴事件`);
    }

    function pasteEventAt(cell) {
        if (!state.clipboardEvent) return;
        const ev = EventPanel.addEventAt(cell.x, cell.y, {
            name: state.clipboardEvent.name,
            pages: JSON.parse(JSON.stringify(state.clipboardEvent.pages))
        });
        if (ev) {
            switchTab('event');
            setStatus(`已粘贴事件 ${ev.id} 到 (${cell.x}, ${cell.y})`);
        }
    }

    function deleteEvent(id) {
        if (EventPanel.deleteEventById(id)) setStatus(`已删除事件 ${id}`);
    }

    function beginMove(id) {
        state.pendingMove = id;
        setStatus(`移动事件 ${id}：点击目标格子（Esc 取消）`);
    }

    function moveEventTo(id, cell) {
        const m = state.current;
        const ev = m && m.events.find((e) => e.id === id);
        if (!ev) return;
        ev.x = cell.x;
        ev.y = cell.y;
        markDirty();
        MapView.selectEvent(id);
        MapView.redraw();
        EventPanel.render(m);
        setStatus(`事件 ${id} 已移动到 (${cell.x}, ${cell.y})`);
    }

    function setStartPoint(cell) {
        const m = state.current;
        if (!m) return;
        const entry = state.dbs.system;
        if (!entry || !entry.raw) return setStatus('system.json 没载入，无法改起点', true);
        entry.raw.StartMapID = m.id;
        entry.raw.StartPos = cell.y * m.width + cell.x;
        state.dbDirty.system = true;
        markDirty();
        updateSaveUi();
        setStatus(`起点已设为地图 ${m.id} 的 (${cell.x}, ${cell.y})，StartPos=${entry.raw.StartPos}（保存时写入 system.json）`);
    }

    /* ---------------- 设置 ---------------- */

    /** 载入 7 个设置 + 只读的引用库（公共事件） */
    async function loadDatabases() {
        state.dbs = {};
        state.dbDirty = {};
        for (const def of DBModel.LIST.concat(DBModel.REFS)) {
            if (!SeLoader.exists(def.path)) continue;
            try {
                const rawText = await SeLoader.loadText(def.path);
                state.dbs[def.key] = {
                    def,
                    path: def.path,
                    raw: JSON.parse(rawText),
                    rawText,
                    style: SeSerialize.detect(rawText)
                };
            } catch (e) {
                console.warn('[editor] 设置载入失败', def.path, e.message);
            }
        }
        DBPanel.setDocs(state.dbs);
    }

    /** 打开工程后提示恢复设置草稿（地图草稿在 maybeRestoreDraft 里处理） */
    function restoreDbDrafts() {
        if (!state.projectKey) return 0;
        let n = 0;
        for (const key of Object.keys(state.dbs)) {
            const e = state.dbs[key];
            const d = Save.readDraft(state.projectKey, e.path);
            if (!d || !d.text) continue;
            try {
                if (JSON.stringify(JSON.parse(d.text)) === JSON.stringify(e.raw)) {
                    Save.clearDraft(state.projectKey, e.path);
                    continue;
                }
            } catch (err) {
                continue;
            }
            const when = new Date(d.at || Date.now()).toLocaleString();
            if (!window.confirm(`${e.path} 有未保存的草稿（${when}），要恢复吗？`)) continue;
            try {
                e.raw = JSON.parse(d.text);
                state.dbDirty[key] = true;
                n++;
            } catch (err) {
                console.warn('[editor] 草稿恢复失败', e.path, err.message);
            }
        }
        if (n) {
            state.dirty = true;
            $('dirtyFlag').classList.remove('hidden');
            DBPanel.setDocs(state.dbs);
            updateSaveUi();
        }
        return n;
    }

    /* ---------------- 地图 ---------------- */

    /**
     * 给跳转选点小地图用：读取任意地图并解码成预览数据（不改动当前编辑中的地图）
     * 当前正在编辑的地图直接用内存里的最新图层（含未保存修改），并带上远景图与事件点
     */
    async function loadMapPreview(mapId) {
        const info = state.mapinfos.find((m) => m.MapID === mapId);
        const cur = state.current;
        if (cur && Number(cur.id) === Number(mapId)) {
            let farImg = null;
            const farName = String(cur.raw && cur.raw.FarImg || '').trim();
            if (farName) {
                try { farImg = await SeLoader.loadImage(SeConfig.PATH.parallax + farName); } catch (e) { farImg = null; }
            }
            return {
                id: cur.id,
                name: cur.name || (info ? info.MapName : `地图 ${mapId}`),
                width: cur.width,
                height: cur.height,
                layers: cur.layers.slice(),
                tileset: cur.tileset,
                farImg,
                events: cur.events || []
            };
        }
        const path = 'data/' + (info && info.MapPath ? info.MapPath : `map${mapId}.json`);
        let rawText;
        if (state.newFiles.has(path)) {
            rawText = state.newFiles.get(path);
        } else {
            if (!SeLoader.exists(path)) throw new Error(`找不到 ${path}`);
            rawText = await SeLoader.loadText(path);
        }
        const raw = JSON.parse(rawText);
        const width = raw.Width;
        const height = raw.Height;
        const total = width * height;
        const layers = (raw.md || []).map((rle) => decodeRLE(rle, total));
        while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));
        const tileset = await getTileset(raw.TileID);
        let farImg = null;
        const farName = String(raw.FarImg || '').trim();
        if (farName) {
            try { farImg = await SeLoader.loadImage(SeConfig.PATH.parallax + farName); } catch (e) { farImg = null; }
        }
        const events = (raw.MapEventList || []).map((ev) => ({
            id: ev.Id,
            name: ev.Name || `Ev${ev.Id}`,
            x: ev.Pos % width,
            y: Math.floor(ev.Pos / width)
        }));
        return {
            id: raw.MapID != null ? raw.MapID : mapId,
            name: info ? info.MapName : `地图 ${mapId}`,
            width,
            height,
            layers,
            tileset,
            farImg,
            events
        };
    }

    async function loadMap(mapId) {
        const token = ++loadToken;
        try {
            setStatus(`正在加载地图 ${mapId}…`);
            const info = state.mapinfos.find((m) => m.MapID === mapId);
            const path = 'data/' + (info && info.MapPath ? info.MapPath : `map${mapId}.json`);

            let rawText;
            if (state.newFiles.has(path)) {
                rawText = state.newFiles.get(path); // 刚新建、还没落盘的地图
            } else {
                if (!SeLoader.exists(path)) throw new Error(`找不到 ${path}`);
                rawText = await SeLoader.loadText(path);
            }
            const raw = JSON.parse(rawText);
            const width = raw.Width;
            const height = raw.Height;
            const total = width * height;

            const layers = (raw.md || []).map((rle) => decodeRLE(rle, total));
            while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));

            const events = (raw.MapEventList || []).map((ev) => ({
                id: ev.Id,
                name: ev.Name || `Ev${ev.Id}`,
                x: ev.Pos % width,
                y: Math.floor(ev.Pos / width),
                pages: ev.PageList || []
            }));

            const tileset = await getTileset(raw.TileID);

            if (token !== loadToken) return; // 已被更新的请求取代

            state.current = {
                id: raw.MapID,
                name: info ? info.MapName : '',
                width,
                height,
                layers,
                events,
                tileset,
                tilesetId: raw.TileID,
                path,
                raw,
                rawText
            };
            state.selectedEventId = null;
            state.selectedCell = null;
            state.pendingMove = null;

            MapView.setMap(state.current, tileset);
            loadFarImage(state.current);
            renderMapInfo(state.current);
            renderMapList();
            EventPanel.render(state.current);
            refreshTileEdit();
            clearHoverInfo();

            // 切图后重置编辑状态
            history.reset();
            stroke = null;
            eventsSnap = snapshotEvents();
            clearDirty();

            state.selCmd = null;
            state.previewPath = '';
            state.previewImage = null;
            MapView.setPreview(null);
            state.mapPick = false;
            if (MapView.setPickMode) MapView.setPickMode(null);
            CmdPanel.clear();
            updateUndoButtons();
            if (tileset) {
                state.selectedTile = Math.min(state.selectedTile, tileset.cols * tileset.rows - 1);
                if (state.selectedTile < -1) {
                    state.tileSel = null;
                    $('selTile').textContent = '自动 ' + (-state.selectedTile - 1);
                } else {
                    const c = state.selectedTile % tileset.cols;
                    const r = Math.floor(state.selectedTile / tileset.cols);
                    state.tileSel = { c0: c, r0: r, c1: c, r1: r };
                    $('selTile').textContent = '#' + state.selectedTile;
                }
            }
            drawPalette(state.current);

            const playBtn = $('btnPlay');
            if (playBtn) playBtn.disabled = false;

            updateSaveUi();
            maybeRestoreDraft();

            if (!tileset || !tileset.img) {
                setStatus(`地图已加载，但图块组 ${raw.TileID} 的图片加载失败（仅显示网格）`, true);
            } else {
                setStatus(`地图「${state.current.name}」已加载：${width}×${height}，${events.length} 个事件`);
            }
        } catch (e) {
            console.error(e);
            setStatus('加载地图失败：' + e.message, true);
        }
    }

    /**
     * 加载当前地图的远景图（image/parallax/<FarImg>），失败则清空
     */
    async function loadFarImage(m) {
        const name = m && m.raw ? String(m.raw.FarImg || '').trim() : '';
        if (!name) {
            if (typeof MapView.setFarImage === 'function') MapView.setFarImage(null);
            return;
        }
        try {
            const img = await SeLoader.loadImage(SeConfig.PATH.parallax + name);
            if (typeof MapView.setFarImage === 'function') MapView.setFarImage(img);
        } catch (e) {
            if (typeof MapView.setFarImage === 'function') MapView.setFarImage(null);
            console.warn('[app] 远景加载失败:', name, e && e.message);
        }
    }

    async function getTileset(id) {
        if (tilesetCache.has(id)) return tilesetCache.get(id);
        const raw = state.tilesets.find((t) => t.id === id);
        if (!raw) {
            console.warn('[app] 找不到图块组', id);
            return null;
        }
        const ts = await Tileset.load(raw);
        tilesetCache.set(id, ts);
        return ts;
    }

    function decodeRLE(rle, total) {
        const out = new Int32Array(total);
        let i = 0;
        for (let k = 0; k + 1 < rle.length; k += 2) {
            const val = rle[k];
            const cnt = rle[k + 1];
            for (let j = 0; j < cnt && i < total; j++) out[i++] = val;
        }
        while (i < total) out[i++] = -1;
        return out;
    }

    /* ---------------- 绘制 / 撤销 ---------------- */

    function onStrokeStart(cell, tool) {
        stroke = {
            changes: [],
            tool: tool || 'brush',
            anchor: (cell && (tool || 'brush') === 'brush') ? { x: cell.x, y: cell.y } : null,
            stamped: false
        };
    }

    function currentTileSel(m) {
        if (state.tileSel) return state.tileSel;
        if (!m || !m.tileset || state.selectedTile < 0) return null;
        const cols = m.tileset.cols;
        const c = state.selectedTile % cols;
        const r = Math.floor(state.selectedTile / cols);
        return { c0: c, r0: r, c1: c, r1: r };
    }

    /** 写一格图块（不重绘，由 onPaintCell 统一重绘） */
    function paintOneCell(cell, nv) {
        const m = state.current;
        if (!m) return false;
        if (cell.x < 0 || cell.y < 0 || cell.x >= m.width || cell.y >= m.height) return false;
        if (state.layer === 'events') return false;
        const layer = state.layer;
        const idx = cell.y * m.width + cell.x;
        const arr = m.layers[layer];
        const old = arr[idx];
        if (old === nv) return false;
        arr[idx] = nv;
        if (stroke) stroke.changes.push({ layer, idx, old, nv });
        markDirty();
        return true;
    }

    /**
     * 落笔绘制：
     * - 橡皮：逐格写入 -1（空图块恒为 -1）
     * - 自动图块 -2..-8：逐格放置自动图块
     * - 普通图块选区：画笔首笔以落笔点为左上角整体绘制图样；
     *   继续涂抹时按图样尺寸平铺（相对落笔点取模）；矩形/填充同样按落笔相位平铺
     */
    function onPaintCell(cell, mode, tool) {
        const m = state.current;
        if (!m) return;
        if (state.layer === 'events') return; // 事件层不改图块

        const st = stroke || { changes: [], tool: tool || 'brush', anchor: null, stamped: false };
        const eraseLike = mode === 'erase';
        let changed = false;
        const flush = () => {
            if (!changed) return;
            MapView.redraw();
            onHoverCell(cell);
        };

        if (eraseLike) {
            changed = paintOneCell(cell, -1);
            flush();
            return;
        }
        if (state.selectedTile < -1) {
            changed = paintOneCell(cell, state.selectedTile);
            flush();
            return;
        }

        const sel = currentTileSel(m);
        if (!sel) {
            changed = paintOneCell(cell, state.selectedTile);
            flush();
            return;
        }
        const pw = sel.c1 - sel.c0 + 1;
        const ph = sel.r1 - sel.r0 + 1;
        if (!st.anchor) st.anchor = { x: cell.x, y: cell.y };
        const ax = st.anchor.x, ay = st.anchor.y;

        if (st.tool === 'brush' && !st.stamped) {
            st.stamped = true;
            for (let dy = 0; dy < ph; dy++) {
                for (let dx = 0; dx < pw; dx++) {
                    const id = Tileset.patternTileId(sel, m.tileset.cols, dx, dy);
                    if (paintOneCell({ x: ax + dx, y: ay + dy }, id)) changed = true;
                }
            }
        }

        const id = Tileset.patternIdAt(sel, m.tileset.cols, cell.x, cell.y, ax, ay);
        if (paintOneCell(cell, id)) changed = true;
        flush();
    }

    function onStrokeEnd() {
        if (!state.current || !stroke || !stroke.changes.length) {
            stroke = null;
            return;
        }
        const changes = stroke.changes;
        stroke = null;
        const apply = (key) => () => {
            const m = state.current;
            if (!m) return;
            for (const c of changes) m.layers[c.layer][c.idx] = c[key];
            markDirty();
            MapView.redraw();
        };
        history.push({
            label: '绘制',
            applyUndo: apply('old'),
            applyRedo: apply('nv')
        });
    }

    /* ---------------- 撤销 / 重做（绘制 + 事件 / 指令） ---------------- */

    const history = window.History.create({
        limit: 120,
        onChange: () => updateUndoButtons()
    });

    function snapshotEvents() {
        return state.current ? JSON.stringify(state.current.events) : '[]';
    }

    function pushEventHistory(label) {
        if (!state.current || typeof eventsSnap !== 'string') return;
        const after = snapshotEvents();
        if (after === eventsSnap) return;

        const before = eventsSnap;
        eventsSnap = after;
        history.push({
            label,
            coalesceKey: 'event:' + (state.selectedEventId ?? '-') + ':' + label,
            applyUndo: () => restoreEvents(before, '已撤销：' + label),
            applyRedo: () => restoreEvents(after, '已重做：' + label)
        });
    }

    function restoreEvents(json, label) {
        if (!state.current) return;
        state.current.events = JSON.parse(json);
        eventsSnap = json;

        const keepId = state.selectedEventId;
        EventPanel.render(state.current);
        if (keepId !== null && keepId !== undefined &&
            state.current.events.some((e) => e.id === keepId)) {
            EventPanel.selectById(keepId);
        }

        state.selectedCell = null;
        MapView.setSelectedCell(null);
        state.selCmd = null;
        state.previewPath = '';
        state.previewImage = null;
        MapView.setPreview(null);
        CmdPanel.clear();

        renderMapInfo(state.current);
        MapView.redraw();
        markDirty();
        setStatus(label);
    }

    function undo() {
        const label = history.undo();
        if (label === '绘制') setStatus('已撤销：绘制');
    }

    function redo() {
        const label = history.redo();
        if (label === '绘制') setStatus('已重做：绘制');
    }

    function updateUndoButtons() {
        $('btnUndo').disabled = !history.canUndo();
        $('btnRedo').disabled = !history.canRedo();
    }

    function markDirty() {
        state.dirty = true;
        $('dirtyFlag').classList.remove('hidden');
        scheduleDraft();
    }

    function clearDirty() {
        state.dirty = false;
        $('dirtyFlag').classList.add('hidden');
    }

    /* ---------------- 调色板 ---------------- */

    function drawPalette(m) {
        const cv = $('palette');
        const ctx = cv.getContext('2d');
        const ts = m && m.tileset;

        if (!ts) {
            cv.width = 256;
            cv.height = 96;
            ctx.clearRect(0, 0, cv.width, cv.height);
            ctx.fillStyle = '#9a9a9a';
            ctx.font = '12px system-ui, sans-serif';
            ctx.fillText('无图集可显示', 12, 28);
            return;
        }

        const autoW = Math.max(7, ts.cols) * 32;
        const w = autoW;
        const h = 32 + ts.rows * 32;
        cv.width = w;
        cv.height = h;

        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, w, h);

        // ---- 第一行：7 个自动图块（封面取各自图块左上角 32×32）----
        ctx.fillStyle = '#ececec';
        ctx.fillRect(0, 0, w, 32);
        for (let i = 0; i < 7; i++) {
            // 调色板第 i 格对应 id = -(i+2)，-2…-8
            const img = ts.autos && ts.autos[i + 1];
            const x = i * 32;
            if (img && window.SeAutoTile) {
                SeAutoTile.drawCover(ctx, img, x, 0, 32);
            } else {
                ctx.fillStyle = 'rgba(0,0,0,0.04)';
                ctx.fillRect(x + 1, 1, 30, 30);
                ctx.fillStyle = 'rgba(0,0,0,0.32)';
                ctx.font = '10px system-ui, sans-serif';
                ctx.fillText('空', x + 10, 20);
            }
        }

        // 分隔线：自动图块与普通图集不连在一起
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 32);
        ctx.lineTo(w, 32);
        ctx.stroke();

        const tw = ts.cols * 32;
        const th = ts.rows * 32;

        // ---- 下方：原图集（从 y=32 开始）----
        if (ts.img) {
            ctx.drawImage(ts.img, 0, 0, tw, th, 0, 32, tw, th);
        }

        // 网格
        ctx.strokeStyle = 'rgba(0,0,0,0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 0; x <= ts.cols; x++) {
            ctx.moveTo(x * 32 + 0.5, 32);
            ctx.lineTo(x * 32 + 0.5, h);
        }
        for (let y = 0; y <= ts.rows; y++) {
            ctx.moveTo(0, 32 + y * 32 + 0.5);
            ctx.lineTo(tw + 0.5, 32 + y * 32 + 0.5);
        }
        ctx.stroke();

        // 选中框：白色打底 + 黑色描边，深浅图块上都清晰
        if (state.selectedTile < -1) {
            const c = -state.selectedTile - 2;
            ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            ctx.lineWidth = 4;
            ctx.strokeRect(c * 32 + 2, 2, 28, 28);
            ctx.strokeStyle = '#111111';
            ctx.lineWidth = 2;
            ctx.strokeRect(c * 32 + 2, 2, 28, 28);
        } else {
            const sel = paletteDrag
                ? {
                    c0: Math.min(paletteDrag.x0, paletteDrag.x1), c1: Math.max(paletteDrag.x0, paletteDrag.x1),
                    r0: Math.min(paletteDrag.y0, paletteDrag.y1), r1: Math.max(paletteDrag.y0, paletteDrag.y1)
                }
                : (state.tileSel || {
                    c0: state.selectedTile % ts.cols, r0: Math.floor(state.selectedTile / ts.cols),
                    c1: state.selectedTile % ts.cols, r1: Math.floor(state.selectedTile / ts.cols)
                });
            const x0 = sel.c0 * 32, y0 = 32 + sel.r0 * 32;
            const ww = (sel.c1 - sel.c0 + 1) * 32, hh = (sel.r1 - sel.r0 + 1) * 32;
            ctx.fillStyle = 'rgba(224,179,46,0.14)';
            ctx.fillRect(x0, y0, ww, hh);
            ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            ctx.lineWidth = 4;
            ctx.strokeRect(x0 + 2, y0 + 2, ww - 4, hh - 4);
            ctx.strokeStyle = '#111111';
            ctx.lineWidth = 2;
            ctx.strokeRect(x0 + 2, y0 + 2, ww - 4, hh - 4);
        }
    }

    /* ---------------- 面板切换 ---------------- */

    function switchTab(name) {
        if (window.Windows) {
            Windows.open(name);
        } else {
            for (const btn of document.querySelectorAll('#tabs .tab')) {
                btn.classList.toggle('active', btn.dataset.tab === name);
            }
            for (const pane of document.querySelectorAll('.pane')) {
                pane.classList.toggle('active', pane.dataset.pane === name);
            }
        }
        if (name === 'db' && window.DBPanel) DBPanel.render();
    }

    /* ---------------- 事件面板 ---------------- */

    EventPanel.init({
        getSwitches: () => (state.system && state.system.Switches) || [],
        getVariables: () => (state.system && state.system.Variables) || [],
        onChange: () => {
            markDirty();
            MapView.redraw();
            pushEventHistory('编辑事件');
        },
        onEventAdded: () => {
            MapView.redraw();
            renderMapInfo(state.current);
            pushEventHistory('事件列表');
        },
        onEventRemoved: () => {
            MapView.redraw();
            renderMapInfo(state.current);
            pushEventHistory('事件列表');
        },
        onCommandSelect: (sel, opt) => selectCommand(sel, opt),
        onSelectEvent: (id) => {
            // 列表里选事件 → 地图同步高亮（不反过来弹窗）
            if (!id) return;
            state.selectedEventId = id;
            state.selectedCell = null;
            MapView.selectEvent(id);
            MapView.setSelectedCell(null);
            MapView.redraw();
        },
        onStructureChange: () => {
            markDirty();
            MapView.redraw();
            pushEventHistory('指令结构');
        }
    });

    /* ---------------- 指令面板 ---------------- */

    const photoCache = new Map();

    CmdPanel.init({
        getEvents: () => (state.current ? state.current.events : []),
        getStuffs: () => state.stuffs || [],
        getMaps: () => state.mapinfos,
        getMapId: () => (state.current ? state.current.id : null),
        getMapWidth: () => (state.current ? state.current.width : 0),
        loadMapPreview: (mapId) => loadMapPreview(mapId),
        getSwitches: () => (state.system && state.system.Switches) || [],
        getVariables: () => (state.system && state.system.Variables) || [],
        getItems: () => (state.dbs.item && state.dbs.item.raw && state.dbs.item.raw.goodslist) || [],
        getWeapons: () => (state.dbs.weapon && state.dbs.weapon.raw && state.dbs.weapon.raw.weapons) || [],
        getArmors: () => (state.dbs.armor && state.dbs.armor.raw && state.dbs.armor.raw.armors) || [],
        onChange: () => {
            markDirty();
            pushEventHistory('指令参数');
            // 目标 ID 之类的参数改了，调色板抬头跟着刷新（步骤选择会清空，可接受）
            if (window.MovePalette) window.MovePalette.render(CmdPanel.getSelected());
        },
        refreshPreview: () => refreshPreview(),
        onDeleteCommand: () => EventPanel.deleteCommand(),
        onToggleElse: (cmd) => EventPanel.toggleElse(cmd),
        onMoveUp: () => EventPanel.moveCommand(-1),
        onMoveDown: () => EventPanel.moveCommand(1)
    });

    /* ---------------- 移动调色板 ---------------- */

    if (window.MovePalette) {
        MovePalette.init({
            getList: () => (window.EventPanel ? EventPanel.getCommands() : null),
            onChange: () => {
                markDirty();
                if (window.EventPanel) EventPanel.refresh();
                pushEventHistory('移动步骤');
            }
        });
    }

    /* ---------------- 设置面板 ---------------- */

    DBPanel.init({
        getMaps: () => state.mapinfos,
        onChange: (key) => {
            state.dbDirty[key] = true;
            markDirty();
            updateSaveUi();
        },
        getDirty: (key) => !!state.dbDirty[key],
        getTilesetImage: async (id) => {
            const ts = await getTileset(id);
            return ts && ts.img;
        },
        onTilesetChange: (raw) => applyTilesetEdit(raw),
        setStatus
    });

    /* ---------------- 图块组：通行 / 四向 / 覆盖 ---------------- */

    let tileEdit = null;
    let tileMode = 'paint';

    function decodeBytes(b64) {
        if (!b64) return new Uint8Array(0);
        try {
            const bin = atob(b64);
            const out = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out;
        } catch (e) {
            return new Uint8Array(0);
        }
    }

    function findTilesetRaw(id) {
        return (state.tilesets || []).find((t) => t.id === id) || null;
    }

    /** 通行/覆盖改动后：让地图、悬停、试玩已经在用的解码对象立刻用上新值 */
    function applyTilesetEdit(raw) {
        const ts = tilesetCache.get(raw.id);
        if (ts) {
            ts.c1 = decodeBytes(raw.c1);
            ts.c2 = decodeBytes(raw.c2);
        }
        state.dbDirty.tileset = true;
        markDirty();
        updateSaveUi();
        MapView.redraw();
    }

    function tileEditTarget() {
        return state.current ? findTilesetRaw(state.current.tilesetId) : null;
    }

    function refreshTileEdit() {
        if (!tileEdit || tileMode === 'paint') return;
        const raw = tileEditTarget();
        if (raw) tileEdit.setSource(raw);
    }

    function setTileMode(mode) {
        // mode: 'paint' 绘制 | 'edit' 编辑（通行 / 四向 / 覆盖 在编辑框自己的工具条里切）
        tileMode = mode;
        const modes = $('tileModes');
        if (modes && modes.querySelectorAll) {
            for (const b of modes.querySelectorAll('.btn')) b.classList.toggle('active', b.dataset.tilemode === mode);
        }
        const paintBox = $('tilePaintBox');
        const editBox = $('tileEditBox');
        if (paintBox) paintBox.classList.toggle('hidden', mode !== 'paint');
        if (editBox) editBox.classList.toggle('hidden', mode !== 'edit');

        if (mode === 'paint') {
            // 进入绘制模式时退出图片/色调预览（预览模式下画布不接受绘制）
            if (state.selCmd) {
                state.selCmd = null;
                MapView.setPreview(null);
                CmdPanel.clear();
            }
            return;
        }

        if (!tileEdit && window.TileEdit && editBox) {
            tileEdit = TileEdit.create(editBox, {
                getImage: async (id) => {
                    const ts = await getTileset(id);
                    return ts && ts.img;
                },
                onChange: applyTilesetEdit,
                onStatus: (s) => setStatus(s)
            });
        }
        refreshTileEdit();
        const raw = tileEditTarget();
        if (raw && window.TileEdit) setStatus(`正在编辑图块组「${raw.name}」：上方切通行 / 四向 / 覆盖，改完记得保存`);
    }

    const tileModesBox = $('tileModes');
    if (tileModesBox && tileModesBox.querySelectorAll) {
        for (const b of tileModesBox.querySelectorAll('.btn')) {
            b.addEventListener('click', () => setTileMode(b.dataset.tilemode));
        }
    }

    /** 退出图片/色调预览并清空指令面板选中 */
    function clearCommandPreview() {
        state.selCmd = null;
        state.previewPath = '';
        state.previewImage = null;
        state.mapPick = false;
        if (MapView.setPickMode) MapView.setPickMode(null);
        MapView.setPreview(null);
        if (window.CmdPanel) CmdPanel.clear();
        if (window.MovePalette) MovePalette.render(null);
    }

    async function selectCommand(sel, opt) {
        state.selCmd = sel;
        CmdPanel.render(sel);
        // 调色板跟着当前指令类型走：选到非移动指令就收起，避免串台
        if (window.MovePalette) MovePalette.render(sel);

        if (!sel || !sel.cmd) {
            MapView.setPreview(null);
            return;
        }

        if (!opt || opt.focus !== false) switchTab('cmd');

        const previewable = sel.cmd.type === 'PhotoModel' || sel.cmd.type === 'PictureModel';
        if (previewable) {
            const ev = state.current && state.current.events.find((e) => e.id === sel.eventId);
            if (ev) MapView.centerScreenOn(ev.x, ev.y);
            state.previewPath = '__none__';
            await refreshPreview();
        } else {
            MapView.setPreview(null);
        }
    }

    async function loadPhotoImage(path) {
        if (!path) return null;
        const full = 'image/picture/' + path;
        if (photoCache.has(full)) return photoCache.get(full);
        try {
            const img = await SeLoader.loadImage(full);
            photoCache.set(full, img);
            return img;
        } catch (e) {
            console.warn('[editor] 图片加载失败:', full, e.message);
            photoCache.set(full, null);
            return null;
        }
    }

    async function refreshPreview() {
        const sel = state.selCmd;
        if (!sel || !sel.cmd) return;
        const cmd = sel.cmd;

        // 画面色调
        if (cmd.type === 'PictureModel') {
            const p = cmd.parm || [];
            const mode = Number(p[0]) || 0;
            if (mode === 3) {
                MapView.setPreview({
                    kind: 'tint',
                    r: p[1] ?? 0,
                    g: p[2] ?? 0,
                    b: p[3] ?? 0,
                    gray: p[4] ?? 0,
                    duration: p[5] ?? 0
                });
            } else if (mode === 4) {
                MapView.setPreview({
                    kind: 'flash',
                    r: p[1] ?? 0,
                    g: p[2] ?? 0,
                    b: p[3] ?? 0,
                    strength: p[4] ?? 100,
                    duration: p[5] ?? 0
                });
            } else {
                MapView.setPreview(null);
            }
            return;
        }

        if (cmd.type !== 'PhotoModel') return;

        const p = cmd.parm || [];
        if (cmd.path !== state.previewPath) {
            state.previewPath = cmd.path;
            state.previewImage = await loadPhotoImage(cmd.path);
        }
        if (!state.selCmd || state.selCmd.cmd !== cmd) return; // 加载期间切走了

        MapView.setPreview({
            kind: 'photo',
            image: state.previewImage,
            x: p[2] ?? 0,
            y: p[3] ?? 0,
            scaleX: p[4] ?? 100,
            scaleY: p[5] ?? 100,
            anchor: p[6] ?? 0,
            rotation: p[8] ?? 0,
            posFromVar: p[9] === 1
        });
    }

    function onPhotoMove(x, y) {
        const sel = state.selCmd;
        if (!sel || !sel.cmd || sel.cmd.type !== 'PhotoModel') return;
        const p = sel.cmd.parm;
        if (!p) return;
        if (p[9] === 1) return; // 位置来自变量：禁止拖动（否则会改写变量编号）
        p[2] = Math.round(x);
        p[3] = Math.round(y);
        CmdPanel.syncPos(x, y);
        refreshPreview();
        markDirty();
        pushEventHistory('拖动图片');
    }

    /* ---------------- 侧栏 ---------------- */

    function renderMapInfo(m) {
        $('infoName').textContent = m.name || `地图 ${m.id}`;
        $('infoSize').textContent = `${m.width} × ${m.height}`;
        $('infoEvents').textContent = String(m.events.length);

        fillInfoTilesets();
        const sel = $('infoTilesetSelect');
        if (sel) sel.value = String(m.tilesetId);
        $('infoMusic').value = (m.raw && m.raw.music) || '';
        $('infoEnv').value = (m.raw && m.raw.env) || '';
        $('infoFar').value = (m.raw && m.raw.FarImg) || '';
    }

    /** 地图设置下拉：图块组 */
    function fillInfoTilesets() {
        const sel = $('infoTilesetSelect');
        if (!sel) return;
        const list = state.tilesets || [];
        if (sel.options && sel.options.length === list.length) return;
        sel.innerHTML = '';
        for (const raw of list) {
            const opt = document.createElement('option');
            opt.value = String(raw.id);
            opt.textContent = `${raw.id}. ${raw.name || ''}`;
            sel.appendChild(opt);
        }
    }

    /**
     * 改地图设置：图块组 / BGM / 环境音 / 远景，直接落到 raw 上，保存时由 buildMapJson 带走。
     */
    async function applyMapSetting(patch) {
        const m = state.current;
        if (!m || !m.raw) return;
        let bad = false;

        if (patch.tilesetId !== undefined && patch.tilesetId !== m.tilesetId) {
            m.tilesetId = patch.tilesetId;
            m.raw.TileID = patch.tilesetId;
            let ts = null;
            try { ts = await getTileset(patch.tilesetId); } catch (e) { ts = null; }
            m.tileset = ts;
            if (typeof MapView.setTileset === 'function') MapView.setTileset(ts);
            else MapView.redraw();
            bad = !ts;
            setStatus(`图块组改为 ${patch.tilesetId}${ts ? '：' + ts.name : '（图片加载失败，仅显示网格）'}`, bad);
        }
        if (patch.music !== undefined) m.raw.music = patch.music;
        if (patch.env !== undefined) m.raw.env = patch.env;
        if (patch.far !== undefined) {
            m.raw.FarImg = patch.far;
            loadFarImage(m);
        }

        renderMapInfo(m);
        markDirty();
        updateSaveUi();
        if (patch.far !== undefined) {
            setStatus(patch.far ? `远景设为 ${patch.far}（试玩里会作为背景）` : '已清除远景');
        } else if (patch.music !== undefined || patch.env !== undefined) {
            setStatus('地图音频设置已更新，保存地图后生效');
        }
    }

    function focusEvent(ev, center) {
        state.selectedEventId = ev.id;
        MapView.selectEvent(ev.id);
        if (center) MapView.centerOn(ev.x, ev.y);
        switchTab('event');
        EventPanel.selectById(ev.id);
        setStatus(`事件 ${ev.id}「${ev.name}」 @ (${ev.x}, ${ev.y})，${ev.pages.length} 个事件页`);
    }

    function clearHoverInfo() {
        $('curPos').textContent = '—';
        $('curTiles').textContent = '—';
        $('curPass').textContent = '—';
        $('curCover').textContent = '—';
        $('curPass').className = '';
    }

    function onHoverCell(cell) {
        const m = state.current;
        if (!cell || !m) {
            clearHoverInfo();
            return;
        }

        const idx = cell.y * m.width + cell.x;
        const ids = m.layers.map((l) => l[idx]);

        $('curPos').textContent = `${cell.x}, ${cell.y}`;
        $('curTiles').textContent = ids.map((v, i) => (v < 0 ? '·' : v)).join(' / ');

        // 四向通行：任一层被挡即视为不可通行
        const arrows = ['↑', '→', '↓', '←'];
        const ts = m.tileset;
        let passText = '—';
        if (ts) {
            passText = arrows.map((a, dir) => {
                const ok = ids.every((id) => Tileset.passable(ts, id, dir));
                return `${a}${ok ? '✓' : '✗'}`;
            }).join(' ');
        }
        const passEl = $('curPass');
        passEl.textContent = passText;
        passEl.className = passText.includes('✗') ? 'pass-no' : 'pass-ok';

        // 覆盖性：逐层
        const covers = ts ? ids.map((id) => Tileset.cover(ts, id)) : [];
        $('curCover').textContent = covers.length ? covers.join(' / ') : '—';
    }

    function setStatus(text, isError) {
        const el = $('status');
        el.textContent = text;
        el.parentElement.classList.toggle('error', !!isError);
        if (isError) showToast(text);
        else hideToast();
    }

    function showToast(text) {
        const t = $('toast');
        t.textContent = text;
        t.classList.remove('hidden');
    }

    function hideToast() {
        $('toast').classList.add('hidden');
    }

    $('toast').addEventListener('click', hideToast);

    /* ---------------- 保存 / 导出 / 草稿 ---------------- */

    function updateSaveUi() {
        const has = !!state.current || Object.keys(state.dbs).length > 0 || state.newFiles.size > 0;
        const s = $('btnSave');
        const x = $('btnExport');
        if (s) s.disabled = !has;
        if (x) x.disabled = !has;
        const mode = $('saveMode');
        if (mode) mode.textContent = Save.canWriteFolder() ? '可写入磁盘' : '导出 ZIP';
    }

    /** 保存/导出共用的文件清单：地图 + 设置 + 新建文件 */
    function collectSaveFiles(target) {
        // PLUGIN API：exportTarget 区分兼容导出（compatible）与完整导出（full，含 UI.json / sidecar）
        const files = Save.planSaveAll({
            map: state.current,
            dbs: state.dbs,
            target: target === Save.EXPORT_TARGETS.full ? Save.EXPORT_TARGETS.full : Save.EXPORT_TARGETS.compatible
        });
        for (const [path, text] of state.newFiles) {
            files.push({ path, text, backupText: null });
        }
        return files;
    }

    /** 保存：优先直接写回工程，不支持就退回下载 */
    /**
     * 保存前校验移动块：步骤坏了、镜像行和 moveList 对不上都别写盘。
     * 返回第一条问题描述（带事件名 / 页号 / 条号），全部正常返回 null。
     */
    function firstMoveBlockError() {
        const move = window.SeCore && window.SeCore.move;
        const map = state.current;
        if (!move || !map) return null;
        for (const ev of map.events || []) {
            const pages = ev.pages || [];
            for (let pi = 0; pi < pages.length; pi++) {
                const list = (pages[pi] && pages[pi].CommandList) || [];
                const where = `事件「${ev.name || ev.id}」第 ${pi + 1} 页`;
                for (let i = 0; i < list.length; i++) {
                    const block = list[i];
                    if (!block || block.type !== move.T.MOVE) continue;
                    const r = move.validate(block);
                    if (r && !r.ok) {
                        const first = (r.errors && r.errors[0]) || { message: '未知问题' };
                        return `${where} · 第 ${i + 1} 条移动块：${first.message}`;
                    }
                    const want = move.mirror(block);
                    const L = block.layer || 0;
                    let have = 0;
                    for (let k = i + 1; k < list.length && (list[k].layer || 0) > L; k++) {
                        if ((list[k].layer || 0) !== L + 1) continue;
                        if (list[k].type === move.T.ITEM || list[k].type === move.T.JUMP) have++;
                    }
                    if (have !== want.length) {
                        return `${where} · 第 ${i + 1} 条移动块：镜像行 ${have} 行，步骤 ${want.length} 行`;
                    }
                }
            }
        }
        return null;
    }

    async function saveCurrent() {
        const moveErr = firstMoveBlockError();
        if (moveErr) {
            setStatus('保存已阻止：' + moveErr, true);
            return;
        }
        let files;
        try {
            files = collectSaveFiles();
        } catch (e) {
            setStatus('导出失败：' + e.message, true);
            return;
        }
        if (!files.length) {
            setStatus('没有需要保存的修改');
            return;
        }
        // PLUGIN API：before:save（可修改 files）
        await pluginEmit('before:save', { target: 'save', exportTarget: Save.EXPORT_TARGETS.compatible, files });

        if (Save.canWriteFolder()) {
            if (!state.writeHandle) {
                try {
                    state.writeHandle = await Save.pickWriteFolder();
                } catch (e) {
                    setStatus('已取消选择保存位置', false);
                    return;
                }
                if (!(await Save.isValidProjectRoot(state.writeHandle))) {
                    state.writeHandle = null;
                    setStatus('这个文件夹里没有 data/system.json，请选择游戏根目录', true);
                    return;
                }
            }
            setStatus('正在写入工程…');
            try {
                const r = await Save.writeToFolder(state.writeHandle, files);
                finishSave(`已保存 ${r.written} 个文件${r.backups ? `，备份 ${r.backups} 个 .bak` : ''}`, false, files);
                await pluginEmit('after:save', { target: 'save', exportTarget: Save.EXPORT_TARGETS.compatible, ok: true, files });
            } catch (e) {
                console.error(e);
                setStatus('保存失败：' + e.message + '（原文件未改动）', true);
                await pluginEmit('after:save', { target: 'save', exportTarget: Save.EXPORT_TARGETS.compatible, ok: false, error: e, files });
            }
            return;
        }

        try {
            Save.downloadFiles(files, 'seweb-save');
            finishSave('浏览器不支持直接写盘，已下载；请覆盖到工程 data/ 目录', true, files);
            await pluginEmit('after:save', { target: 'save', exportTarget: Save.EXPORT_TARGETS.compatible, ok: true, files });
        } catch (e) {
            setStatus('下载失败：' + e.message, true);
            await pluginEmit('after:save', { target: 'save', exportTarget: Save.EXPORT_TARGETS.compatible, ok: false, error: e, files });
        }
    }

    /** 导出：不动原工程，始终走下载（当前地图 + 改动过的设置 + 新建文件） */
    async function exportCurrent(target) {
        const moveErr = firstMoveBlockError();
        if (moveErr) {
            setStatus('导出已阻止：' + moveErr, true);
            return;
        }
        const exportTarget = typeof target === 'string' && Save.EXPORT_TARGETS[target]
            ? target : Save.EXPORT_TARGETS.compatible;
        try {
            const files = collectSaveFiles(exportTarget);
            if (!files.length) {
                setStatus('没有需要导出的修改');
                return;
            }
            await pluginEmit('before:save', { target: 'export', exportTarget, files });
            Save.downloadFiles(files, 'seweb-export');
            setStatus(`已导出 ${files.length} 个文件（含 .bak）`);
            await pluginEmit('after:save', { target: 'export', exportTarget, ok: true, files });
        } catch (e) {
            setStatus('导出失败：' + e.message, true);
            await pluginEmit('after:save', { target: 'export', exportTarget, ok: false, error: e });
        }
    }

    /** 保存成功后把内存里的「磁盘基线」换成本次写出的内容 */
    function finishSave(msg, keepDraft, files) {
        // 同步刚保存/导出的内容到 SeLoader 的内存虚拟文件，避免试玩跳转时读到旧缓存
        if (Array.isArray(files) && window.SeLoader && typeof SeLoader.putText === 'function') {
            for (const f of files) {
                if (!f || typeof f.path !== 'string' || typeof f.text !== 'string') continue;
                try {
                    SeLoader.putText(f.path, f.text, f.path.endsWith('.json') ? 'application/json' : 'text/plain');
                } catch (e) {
                    console.warn('[app] 同步 SeLoader 缓存失败', f.path, e && e.message);
                }
            }
        }
        const m = state.current;
        if (m) {
            try {
                const r = Save.buildMapJson(m);
                m.raw = r.obj;
                m.rawText = r.text;
            } catch (e) {
                console.warn('[app] 更新保存基线失败', e);
            }
            // 下载模式下文件还没真正覆盖到工程，草稿留着，刷新时还能救回来
            if (state.projectKey && !keepDraft) Save.clearDraft(state.projectKey, m.path);
        }
        for (const key of Object.keys(state.dbs)) {
            if (!state.dbDirty[key]) continue;
            const e = state.dbs[key];
            try {
                const r = Save.buildDbJson(e);
                e.raw = r.obj;
                e.rawText = r.text;
            } catch (err) {
                console.warn('[app] 设置基线更新失败', e.path, err.message);
            }
            if (state.projectKey && !keepDraft) Save.clearDraft(state.projectKey, e.path);
        }
        state.dbDirty = {};
        // 下载模式下新文件还没真正落到工程里，保留着，刷新后还能从内存重新加载
        if (!keepDraft) state.newFiles.clear();
        DBPanel.render();
        clearDirty();
        setStatus(msg);
    }

    let draftTimer = 0;

    function scheduleDraft() {
        if (!state.current || !state.projectKey) return;
        clearTimeout(draftTimer);
        draftTimer = setTimeout(flushDraft, 800);
    }

    function flushDraft() {
        clearTimeout(draftTimer);
        draftTimer = 0;
        if (!state.projectKey) return;
        const m = state.current;
        const anyDbDirty = Object.keys(state.dbDirty || {}).some((k) => state.dbDirty[k]);
        if (!state.dirty && !anyDbDirty) {
            if (m && m.raw) Save.clearDraft(state.projectKey, m.path);
            for (const key of Object.keys(state.dbs)) Save.clearDraft(state.projectKey, state.dbs[key].path);
            return;
        }
        if (m && m.raw) {
            try {
                const r = Save.buildMapJson(m);
                Save.saveDraft(state.projectKey, m.path, r.text);
            } catch (e) {
                console.warn('[app] 草稿保存失败', e);
            }
        }
        for (const key of Object.keys(state.dbs)) {
            if (!state.dbDirty[key]) continue;
            const e = state.dbs[key];
            try {
                const r = Save.buildDbJson(e);
                Save.saveDraft(state.projectKey, e.path, r.text);
            } catch (err) {
                console.warn('[app] 设置草稿保存失败', e.path, err.message);
            }
        }
    }

    /** 加载后：若该地图有比磁盘新的草稿，问一句是否恢复 */
    function maybeRestoreDraft() {
        const m = state.current;
        if (!m || !state.projectKey) return;
        const d = Save.readDraft(state.projectKey, m.path);
        if (!d) return;
        // 语义比较：草稿是规范化文本，磁盘原文可能是紧凑/带空白的写法
        let sameAsDisk = false;
        try {
            sameAsDisk = JSON.stringify(JSON.parse(d.text)) === JSON.stringify(JSON.parse(m.rawText));
        } catch (e) {
            sameAsDisk = false;
        }
        if (sameAsDisk) {
            Save.clearDraft(state.projectKey, m.path);
            return;
        }
        const when = new Date(d.at).toLocaleString();
        if (!window.confirm(`发现 ${when} 的未保存草稿，要恢复吗？\n（选「取消」会丢弃这份草稿）`)) {
            Save.clearDraft(state.projectKey, m.path);
            return;
        }
        try {
            applyDraftText(m, d.text);
            markDirty();
            setStatus(`已恢复 ${when} 的草稿，记得保存`);
        } catch (e) {
            console.warn('[app] 草稿恢复失败', e);
            setStatus('草稿恢复失败：' + e.message, true);
        }
    }

    /** 把草稿文本套回当前地图（磁盘基线保持不动，这样保存时才知道哪里改过） */
    function applyDraftText(m, text) {
        const raw = JSON.parse(text);
        const total = m.width * m.height;

        const layers = (raw.md || []).map((rle) => decodeRLE(rle, total));
        while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));

        const events = (raw.MapEventList || []).map((ev) => ({
            id: ev.Id,
            name: ev.Name || `Ev${ev.Id}`,
            x: ev.Pos % m.width,
            y: Math.floor(ev.Pos / m.width),
            pages: ev.PageList || []
        }));

        m.layers = layers;
        m.events = events;
        MapView.setMap(m, m.tileset);
        renderMapInfo(m);
        EventPanel.render(m);
    }

    window.addEventListener('beforeunload', (e) => {
        pluginDispose('beforeunload');
        const anyDbDirty = Object.keys(state.dbDirty || {}).some((k) => state.dbDirty[k]);
        if (!state.dirty && !anyDbDirty) return;
        flushDraft();
        e.preventDefault();
        e.returnValue = '有未保存的修改';
        return e.returnValue;
    });
    window.addEventListener('pagehide', () => pluginDispose('pagehide'));

    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            saveCurrent();
        }
    });

    /* ---------------- 试玩桥（给 play.js 用） ---------------- */

    /** 该格能不能站人：任一方向可通行的顶层图块视为可站，空地视为可站 */
    function walkable(m, x, y) {
        if (!m || x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
        const idx = y * m.width + x;
        let tile = -1;
        for (let l = m.layers.length - 1; l >= 0; l--) {
            const v = m.layers[l][idx];
            if (v >= 0) { tile = v; break; }
        }
        if (tile < 0) return true;
        const ts = m.tileset;
        if (!ts) return true;
        for (let d = 0; d < 4; d++) {
            if (Tileset.passable(ts, tile, d)) return true;
        }
        return false;
    }

    /** 起点：选中事件 → 起始地图 StartPos → 地图中心向外找可通行格 */
    function pickStartCell(m) {
        if (state.selectedEventId != null) {
            const ev = m.events.find((e) => e.id === state.selectedEventId);
            if (ev) return { x: ev.x, y: ev.y };
        }

        if (state.system && state.system.StartMapID === m.id) {
            const pos = Number(state.system.StartPos);
            if (Number.isFinite(pos) && pos >= 0) {
                const x = pos % m.width;
                const y = Math.floor(pos / m.width);
                if (walkable(m, x, y)) return { x, y };
            }
        }

        const cx = Math.floor(m.width / 2);
        const cy = Math.floor(m.height / 2);
        const maxR = Math.max(m.width, m.height);
        for (let r = 0; r <= maxR; r++) {
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
                    const x = cx + dx;
                    const y = cy + dy;
                    if (walkable(m, x, y)) return { x, y };
                }
            }
        }
        return { x: cx, y: cy };
    }

    window.EditorBridge = {
        /** 交给 play.js 的上下文：地图对象 + 起点的格子坐标 */
        getPlayContext() {
            const m = state.current;
            if (!m) return null;
            const cell = pickStartCell(m);
            return { map: m, x: cell.x, y: cell.y, mapName: m.name };
        },
        /**
         * 试玩跳转时取地图：当前地图/newFiles 里的内存地图优先，
         * 没有则返回 null，让引擎回退到磁盘读取。
         */
        getMapForPlay(mapId) {
            const id = mapId | 0;
            const m = state.current;
            if (m && (m.id | 0) === id) {
                return {
                    id: m.id,
                    width: m.width,
                    height: m.height,
                    tilesetId: m.tilesetId,
                    layers: m.layers.map((a) => (a && typeof a.slice === 'function') ? a.slice() : a),
                    events: m.events,
                    raw: m.raw,
                    farImage: m.raw && m.raw.FarImg ? m.raw.FarImg : ''
                };
            }
            const info = state.mapinfos.find((x) => x.MapID === id);
            const path = 'data/' + (info && info.MapPath ? info.MapPath : `map${id}.json`);
            if (state.newFiles && state.newFiles.has(path)) {
                try {
                    const raw = JSON.parse(state.newFiles.get(path));
                    const width = raw.Width;
                    const height = raw.Height;
                    const total = width * height;
                    const layers = (raw.md || []).map((rle) => decodeRLE(rle, total));
                    while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));
                    const events = (raw.MapEventList || []).map((ev) => ({
                        id: ev.Id,
                        name: ev.Name || `Ev${ev.Id}`,
                        x: ev.Pos % width,
                        y: Math.floor(ev.Pos / width),
                        pages: ev.PageList || []
                    }));
                    return {
                        id: raw.MapID != null ? raw.MapID : id,
                        width,
                        height,
                        tilesetId: raw.TileID,
                        layers,
                        events,
                        raw,
                        farImage: raw.FarImg || ''
                    };
                } catch (e) {
                    console.warn('[app] getMapForPlay 解析 newFiles 失败', path, e && e.message);
                }
            }
            return null;
        },
        /** 给调试用的只读快照 */
        getState() {
            return {
                mapId: state.current ? state.current.id : null,
                mapCount: state.mapinfos.length,
                eventCount: state.current ? state.current.events.length : 0,
                newFiles: Array.from(state.newFiles.keys()),
                dbDirty: Object.keys(state.dbDirty),
                selectedCell: state.selectedCell,
                selectedEventId: state.selectedEventId,
                startMapId: state.dbs.system && state.dbs.system.raw ? state.dbs.system.raw.StartMapID : null,
                startPos: state.dbs.system && state.dbs.system.raw ? state.dbs.system.raw.StartPos : null,
                clipboard: !!state.clipboardEvent,
                hasDirHandle: !!state.dirHandle,
                workspace: state.workspaceName || '',
                workspaceSource: state.workspaceSource || '',
                projectPath: state.projectEntry ? state.projectEntry.path : '',
                projectName: state.projectEntry ? state.projectEntry.name : '',
                tilesetId: state.current ? state.current.tilesetId : null,
                music: state.current && state.current.raw ? state.current.raw.music : null,
                env: state.current && state.current.raw ? state.current.raw.env : null,
                far: state.current && state.current.raw ? state.current.raw.FarImg : null,
                canUndo: history.canUndo(),
                canRedo: history.canRedo(),
                undoDepth: history.depth(),
                redoDepth: history.redoDepth()
            };
        },
        /** 供调试：当前地图顺序（mapinfos.json 的内存数据） */
        getMapOrder() {
            const raw = state.dbs.mapinfos && state.dbs.mapinfos.raw;
            const list = raw && Array.isArray(raw.MapList) ? raw.MapList : state.mapinfos;
            return list.map((m) => ({ MapID: m.MapID, Order: m.Order, MapName: m.MapName }));
        },
        /** 供调试：上移（-1）/下移（+1）一张地图 */
        moveMapOrder,
        /** 供调试：手动触发一次撤销 / 重做 */
        undo,
        redo,
        // PLUGIN API：预演将写出的文件列表（不落盘）
        planSaveFiles(target) {
            return collectSaveFiles(target);
        },
        // PLUGIN API：可选的导出目标
        getExportTargets() {
            return Save.EXPORT_TARGETS;
        }
    };

    // PLUGIN API：把现有面板/按钮注册为稳定组件 id，并把命名插槽挂到 DOM
    function registerPluginHostUI() {
        const P = window.SePlugin;
        if (!P || !P.ui) return;
        const ui = P.ui;
        document.querySelectorAll('[data-plugin-slot]').forEach((el) => {
            const name = el.getAttribute('data-plugin-slot');
            if (name) ui.defineSlot(name, el);
        });
        const register = (id, el) => {
            if (id && el) ui.registerComponent(id, { element: el });
        };
        register('toolbar', document.querySelector('.topbar'));
        register('toolbar.open', $('btnOpen'));
        register('toolbar.save', $('btnSave'));
        register('toolbar.export', $('btnExport'));
        register('toolbar.play', $('btnPlay'));
        register('toolbar.mapSelect', $('mapSelect'));
        register('sidebar.left', $('sideLeft'));
        register('sidebar.right', $('sideRight'));
        register('stage', $('stage'));
        register('stage.canvas', $('mapCanvas'));
        register('statusbar', document.querySelector('.statusbar'));
        register('status', $('status'));
        register('play.overlay', $('playOverlay'));
        register('play.screen', $('playScreen'));
        document.querySelectorAll('[data-pane]').forEach((pane) => {
            const key = pane.getAttribute('data-pane');
            if (key) register('panel.' + key, pane);
        });
        $('hostLeft') && register('pane.hostLeft', $('hostLeft'));
        $('hostRight') && register('pane.hostRight', $('hostRight'));
        // PLUGIN API：启动完成，插件可在此注册命令/schema/插槽贡献
        pluginEmit('init', { api: P.api, target: 'editor' });
    }

    // 给插件的受控工程数据接口：只允许读写当前已加载的设置原始对象，并复用编辑器的标脏/保存流程
    function installPluginProjectAdapter() {
        const P = window.SePlugin;
        if (!P || typeof P.setProjectAdapter !== 'function') return;
        P.setProjectAdapter({
            getDbRaw: (key) => (state.dbs && state.dbs[key] ? state.dbs[key].raw : null),
            touchDb: (key) => {
                if (!state.dbs || !state.dbs[key]) return false;
                state.dbDirty[key] = true;
                markDirty();
                updateSaveUi();
                if (window.DBPanel) DBPanel.render();
                return true;
            },
            getProjectKey: () => state.projectKey || ''
        });
    }
    installPluginProjectAdapter();
    registerPluginHostUI();
})();
