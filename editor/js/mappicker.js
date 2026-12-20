/**
 * mappicker.js — 跳转目的地小地图弹窗
 *
 * 在弹窗里显示一张地图的缩略视图：
 *   - 点击格子 → 回调 { mapId, x, y, pos }（pos = y * width + x）并关闭
 *   - 按住拖动 → 平移地图（不触发选点）
 *   - 滚轮 → 缩放地图
 *   - 主角跳转时左侧列出所有地图，点选可切地图（回调 onMapChange）
 *
 * 渲染复用 window.Tileset / window.SeAutoTile
 * 暴露：window.MapPicker
 *
 *   MapPicker.open({
 *     title, maps, showMapList, mapId, fallbackMapId, currentPos,
 *     loadMap: async (mapId) => ({ id, name, width, height, layers, tileset }),
 *     onMapChange: (mapId, mapInfo) => void,
 *     onPick: ({ mapId, x, y, pos }) => void
 *   })
 */
(function (global) {
    'use strict';

    const TILE = 32;
    const VIEW_W = 620;
    const VIEW_H = 420;
    const DRAG_THRESHOLD = 4; // px：超过才算拖动，否则算点击
    const MIN_VISIBLE = 80;   // 平移时至少留 80px 地图在视口内
    const DPR = Math.max(1, Math.min(3, global.devicePixelRatio || 1));

    let overlay = null;
    let box = null;
    let titleEl = null;
    let mapsPane = null;
    let mapsListEl = null;
    let metaEl = null;
    let footEl = null;
    let canvas = null;
    let g = null;
    let keyHandler = null;

    let cfg = null;
    let opened = false;
    let mapData = null;
    let mapId = null;
    let mapButtons = [];
    let loadToken = 0;
    let zoom = 1;
    let camX = 0;
    let camY = 0;
    let dragging = null; // { startX, startY, camX, camY, moved }
    let hover = null;
    let selected = null;

    function mk(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text != null) el.textContent = text;
        return el;
    }

    function clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function build() {
        overlay = mk('div', 'picker-overlay mpk-overlay');
        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay) close();
        });

        box = mk('div', 'picker-box mpk-box');
        const head = mk('div', 'picker-head');
        titleEl = mk('div', 'picker-title', '选择跳转目的地');
        const btn = mk('button', 'picker-close', '×');
        btn.type = 'button';
        btn.addEventListener('click', close);
        head.appendChild(titleEl);
        head.appendChild(btn);

        const body = mk('div', 'mpk-body');

        mapsPane = mk('div', 'mpk-maps');
        const mapsHead = mk('div', 'mpk-maps-title', '所有地图');
        mapsListEl = mk('div', 'mpk-maps-list');
        mapsPane.appendChild(mapsHead);
        mapsPane.appendChild(mapsListEl);

        const main = mk('div', 'mpk-main');
        metaEl = mk('div', 'mpk-meta');
        const view = mk('div', 'mpk-view');
        canvas = mk('canvas', 'mpk-canvas');
        canvas.width = VIEW_W * DPR;
        canvas.height = VIEW_H * DPR;
        g = canvas.getContext('2d');
        view.appendChild(canvas);
        footEl = mk('div', 'mpk-foot');

        main.appendChild(metaEl);
        main.appendChild(view);
        main.appendChild(footEl);
        body.appendChild(mapsPane);
        body.appendChild(main);
        box.appendChild(head);
        box.appendChild(body);
        overlay.appendChild(box);
        document.body.appendChild(overlay);

        canvas.addEventListener('mousedown', onDown);
        canvas.addEventListener('mousemove', onCanvasMove);
        canvas.addEventListener('mouseleave', onCanvasLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        global.addEventListener('mousemove', onMove);
        global.addEventListener('mouseup', onUp);
        global.addEventListener('resize', () => {
            if (!opened) return;
            fitCanvas();
            draw();
        });

        keyHandler = (e) => {
            if (!opened) return;
            if (e.key === 'Escape') { e.preventDefault(); close(); }
        };
        document.addEventListener('keydown', keyHandler);
    }

    /**
     * 画布显示尺寸：始终按 VIEW_W:VIEW_H 等比缩放，绝不被 flex 压扁成非方形格子。
     * 摆不下时整体缩小（而不是只压高度），坐标换算用 canvas.getBoundingClientRect 还原回 VIEW 坐标。
     */
    function fitCanvas() {
        if (!canvas) return;
        const vw = (global.innerWidth || 1280);
        const vh = (global.innerHeight || 800);
        const hasMaps = box && box.classList && box.classList.contains('with-maps');
        const mapsW = hasMaps ? 240 : 40;
        const availW = Math.max(220, Math.min(VIEW_W, vw * 0.94 - mapsW));
        const availH = Math.max(140, Math.min(VIEW_H, vh * 0.8 - 130));
        const sc = Math.min(1, availW / VIEW_W, availH / VIEW_H);
        canvas.style.width = Math.round(VIEW_W * sc) + 'px';
        canvas.style.height = Math.round(VIEW_H * sc) + 'px';
    }

    /* ---------------- 坐标 / 相机 ---------------- */

    function cellFromPoint(px, py) {
        if (!mapData) return null;
        const wx = camX + px / zoom;
        const wy = camY + py / zoom;
        return { x: Math.floor(wx / TILE), y: Math.floor(wy / TILE) };
    }

    function inMap(cell) {
        return !!(mapData && cell && cell.x >= 0 && cell.y >= 0
            && cell.x < mapData.width && cell.y < mapData.height);
    }

    function pointFromEvent(e) {
        let rect = null;
        if (canvas.getBoundingClientRect) rect = canvas.getBoundingClientRect();
        const left = rect ? rect.left : 0;
        const top = rect ? rect.top : 0;
        const rw = rect && rect.width > 0 ? rect.width : VIEW_W;
        const rh = rect && rect.height > 0 ? rect.height : VIEW_H;
        return {
            x: (e.clientX - left) * (VIEW_W / rw),
            y: (e.clientY - top) * (VIEW_H / rh)
        };
    }

    function clampCamera() {
        if (!mapData) return;
        const mw = mapData.width * TILE;
        const mh = mapData.height * TILE;
        const vw = VIEW_W / zoom;
        const vh = VIEW_H / zoom;
        const minX = MIN_VISIBLE / zoom - vw;
        const maxX = mw - MIN_VISIBLE / zoom;
        const minY = MIN_VISIBLE / zoom - vh;
        const maxY = mh - MIN_VISIBLE / zoom;
        camX = minX > maxX ? (mw - vw) / 2 : clamp(camX, minX, maxX);
        camY = minY > maxY ? (mh - vh) / 2 : clamp(camY, minY, maxY);
    }

    function centerCamera() {
        if (!mapData) return;
        camX = (mapData.width * TILE - VIEW_W / zoom) / 2;
        camY = (mapData.height * TILE - VIEW_H / zoom) / 2;
        clampCamera();
    }

    function centerOnCell(x, y) {
        camX = x * TILE + TILE / 2 - VIEW_W / (2 * zoom);
        camY = y * TILE + TILE / 2 - VIEW_H / (2 * zoom);
        clampCamera();
    }

    /* ---------------- 绘制 ---------------- */

    function drawTileCell(m, ts, data, x, y) {
        const id = data[y * m.width + x];
        if (id === -1) return;

        if (id < -1) {
            if (!global.SeAutoTile || !ts || !ts.autos) return;
            const slot = global.Tileset && global.Tileset.autoSlot
                ? global.Tileset.autoSlot(id) : (-id - 1);
            if (slot < 0) return;
            const img = ts.autos[slot];
            if (!img) return;
            const mask = global.SeAutoTile.maskAt(data, m.width, m.height, x, y, id);
            global.SeAutoTile.draw(g, img, x * TILE, y * TILE, TILE, mask);
            return;
        }

        if (!ts || !ts.img) return;
        const cols = ts.cols || 1;
        const sx = (id % cols) * TILE;
        const sy = Math.floor(id / cols) * TILE;
        const iw = ts.img.width || 0;
        const ih = ts.img.height || 0;
        if (sy + TILE > ih || sx + TILE > iw) return;
        g.drawImage(ts.img, sx, sy, TILE, TILE, x * TILE, y * TILE, TILE, TILE);
    }

    function drawMark(cell, fill, stroke) {
        if (!cell) return;
        g.fillStyle = fill;
        g.fillRect(cell.x * TILE + 1, cell.y * TILE + 1, TILE - 2, TILE - 2);
        g.strokeStyle = stroke;
        g.lineWidth = Math.max(1.5, 2 / zoom);
        g.strokeRect(cell.x * TILE + 1, cell.y * TILE + 1, TILE - 2, TILE - 2);
    }

    function draw() {
        if (!g) return;
        g.setTransform(DPR, 0, 0, DPR, 0, 0);
        g.clearRect(0, 0, VIEW_W, VIEW_H);
        g.fillStyle = '#f3f1ea';
        g.fillRect(0, 0, VIEW_W, VIEW_H);
        if (!mapData) return;

        const m = mapData;
        const ts = m.tileset;
        const x0 = Math.max(0, Math.floor(camX / TILE));
        const y0 = Math.max(0, Math.floor(camY / TILE));
        const x1 = Math.min(m.width - 1, Math.ceil((camX + VIEW_W / zoom) / TILE) - 1);
        const y1 = Math.min(m.height - 1, Math.ceil((camY + VIEW_H / zoom) / TILE) - 1);

        g.save();
        g.imageSmoothingEnabled = false;
        g.translate(-camX * zoom, -camY * zoom);
        g.scale(zoom, zoom);

        // 远景图（与 MapView 一致：拉伸铺满整张地图，在图层下面）
        if (m.farImg) {
            try { g.drawImage(m.farImg, 0, 0, m.width * TILE, m.height * TILE); } catch (e) { /* 忽略损坏图片 */ }
        }

        if (ts) {
            for (let l = 0; l < m.layers.length; l++) {
                const data = m.layers[l];
                for (let y = y0; y <= y1; y++) {
                    for (let x = x0; x <= x1; x++) {
                        drawTileCell(m, ts, data, x, y);
                    }
                }
            }
        }

        if (zoom >= 0.45) {
            g.strokeStyle = 'rgba(0,0,0,.07)';
            g.lineWidth = 1 / zoom;
            for (let x = x0; x <= x1 + 1; x++) {
                g.beginPath();
                g.moveTo(x * TILE, y0 * TILE);
                g.lineTo(x * TILE, (y1 + 1) * TILE);
                g.stroke();
            }
            for (let y = y0; y <= y1 + 1; y++) {
                g.beginPath();
                g.moveTo(x0 * TILE, y * TILE);
                g.lineTo((x1 + 1) * TILE, y * TILE);
                g.stroke();
            }
        }

        // 事件层：每格右上角一个小方块，方便找可跳转的位置（点击仍选格子坐标）
        const evs = Array.isArray(m.events) ? m.events : [];
        for (let i = 0; i < evs.length; i++) {
            const ev = evs[i];
            if (!ev || ev.x < x0 || ev.x > x1 || ev.y < y0 || ev.y > y1) continue;
            const bx = ev.x * TILE + TILE - 10;
            const by = ev.y * TILE + 3;
            g.fillStyle = '#b45309';
            g.fillRect(bx, by, 7, 7);
            g.lineWidth = 1;
            g.strokeStyle = '#ffffff';
            g.strokeRect(bx, by, 7, 7);
        }

        if (hover && inMap(hover)) drawMark(hover, 'rgba(0,0,0,.06)', 'rgba(0,0,0,.38)');
        if (selected && inMap(selected)) drawMark(selected, 'rgba(224,179,46,.24)', '#c9a227');
        g.restore();
    }

    function updateMeta() {
        if (metaEl) {
            metaEl.textContent = mapData
                ? `${mapData.name || ('地图 ' + mapId)} · ${mapData.width}×${mapData.height}`
                : '正在加载地图…';
        }
        updateFoot();
    }

    function updateFoot() {
        if (!footEl) return;
        let text = '拖动平移 · 点击格子选择坐标 · 滚轮缩放';
        if (mapData && Array.isArray(mapData.events) && mapData.events.length) text += ' · 小方块 = 事件';
        if (mapData && hover && inMap(hover)) {
            text += ` · 指向 (${hover.x}, ${hover.y}) Pos ${hover.y * mapData.width + hover.x}`;
        }
        if (mapData && selected && inMap(selected)) {
            text += ` · 已选 (${selected.x}, ${selected.y}) Pos ${selected.y * mapData.width + selected.x}`;
        }
        footEl.textContent = text;
    }

    /* ---------------- 地图列表 ---------------- */

    function getMaps() {
        return cfg && Array.isArray(cfg.maps) ? cfg.maps : [];
    }

    function mapKey(m) {
        if (m == null) return null;
        if (m.MapID != null) return m.MapID;
        if (m.id != null) return m.id;
        if (m.mapId != null) return m.mapId;
        return null;
    }

    function mapName(m, id) {
        return m && (m.MapName || m.name) ? (m.MapName || m.name) : ('地图 ' + id);
    }

    function updateMapButtons() {
        for (const b of mapButtons) {
            if (b.el && b.el.classList) b.el.classList.toggle('active', Number(b.id) === Number(mapId));
        }
    }

    function renderMapList() {
        if (!mapsListEl) return;
        mapsListEl.innerHTML = '';
        mapButtons = [];
        const maps = getMaps();
        if (!maps.length) {
            mapsListEl.appendChild(mk('div', 'mpk-empty', '（没有地图）'));
            return;
        }
        for (const m of maps) {
            const id = mapKey(m);
            if (id == null) continue;
            const btn = mk('button', 'mpk-map-item');
            btn.type = 'button';
            btn.appendChild(mk('span', 'mpk-map-name', mapName(m, id)));
            btn.appendChild(mk('span', 'mpk-map-id', '#' + id));
            btn.addEventListener('click', () => {
                if (Number(id) === Number(mapId) && mapData) return;
                if (cfg && typeof cfg.onMapChange === 'function') cfg.onMapChange(id, m);
                loadMap(id, false);
            });
            mapsListEl.appendChild(btn);
            mapButtons.push({ el: btn, id });
        }
        updateMapButtons();
    }

    /* ---------------- 加载 ---------------- */

    async function loadMap(nextId, preserveSelection) {
        const token = ++loadToken;
        mapId = nextId != null ? nextId : null;
        mapData = null;
        hover = null;
        selected = null;
        dragging = null;
        updateMapButtons();
        updateMeta();

        if (mapId == null) {
            if (footEl) footEl.textContent = '请选择一张地图';
            draw();
            return;
        }
        if (!cfg || typeof cfg.loadMap !== 'function') {
            if (footEl) footEl.textContent = '缺少地图加载器';
            draw();
            return;
        }
        try {
            const data = await cfg.loadMap(mapId);
            if (token !== loadToken || !opened) return;
            if (!data || !Array.isArray(data.layers)) throw new Error('地图数据无效');
            mapData = {
                id: data.id != null ? data.id : mapId,
                name: data.name || '',
                width: data.width | 0,
                height: data.height | 0,
                layers: data.layers,
                tileset: data.tileset || null,
                farImg: data.farImg || null,
                events: Array.isArray(data.events) ? data.events : []
            };

            const fit = Math.min(
                VIEW_W / Math.max(1, mapData.width * TILE),
                VIEW_H / Math.max(1, mapData.height * TILE)
            );
            zoom = clamp(fit, 0.5, 2);

            if (preserveSelection && cfg && cfg.currentPos != null) {
                const pos = Number(cfg.currentPos);
                if (Number.isFinite(pos) && pos >= 0) {
                    const sx = pos % mapData.width;
                    const sy = Math.floor(pos / mapData.width);
                    if (sx >= 0 && sy >= 0 && sx < mapData.width && sy < mapData.height) {
                        selected = { x: sx, y: sy };
                        centerOnCell(sx, sy);
                    }
                }
            }
            if (!selected) centerCamera();
            clampCamera();
            updateMeta();
            draw();
        } catch (e) {
            if (token !== loadToken || !opened) return;
            mapData = null;
            if (metaEl) metaEl.textContent = `加载地图 ${mapId} 失败`;
            if (footEl) footEl.textContent = (e && e.message) ? e.message : String(e);
            draw();
        }
    }

    /* ---------------- 交互 ---------------- */

    function handlePick(e) {
        const pt = pointFromEvent(e);
        const cell = cellFromPoint(pt.x, pt.y);
        if (!inMap(cell)) return;
        selected = cell;
        updateFoot();
        draw();
        const payload = {
            mapId: mapData.id,
            x: cell.x,
            y: cell.y,
            pos: cell.y * mapData.width + cell.x
        };
        const cb = cfg && cfg.onPick;
        try {
            if (typeof cb === 'function') cb(payload);
        } finally {
            close();
        }
    }

    function onDown(e) {
        if (!mapData) return;
        if (e.button != null && e.button !== 0) return;
        if (e.preventDefault) e.preventDefault();
        dragging = {
            startX: e.clientX,
            startY: e.clientY,
            camX,
            camY,
            moved: false
        };
    }

    function onMove(e) {
        if (!dragging || !mapData) return;
        const dx = e.clientX - dragging.startX;
        const dy = e.clientY - dragging.startY;
        if (!dragging.moved && Math.sqrt(dx * dx + dy * dy) > DRAG_THRESHOLD) dragging.moved = true;
        if (dragging.moved) {
            camX = dragging.camX - dx / zoom;
            camY = dragging.camY - dy / zoom;
            clampCamera();
            if (canvas.classList) canvas.classList.add('dragging');
            hover = null;
            updateFoot();
            draw();
        }
    }

    function onUp(e) {
        if (!dragging) return;
        const d = dragging;
        dragging = null;
        if (canvas.classList) canvas.classList.remove('dragging');
        if (d.moved) return;
        handlePick(e);
    }

    function onCanvasMove(e) {
        if (!mapData || dragging) return;
        const pt = pointFromEvent(e);
        const cell = cellFromPoint(pt.x, pt.y);
        hover = inMap(cell) ? cell : null;
        updateFoot();
        draw();
    }

    function onCanvasLeave() {
        if (dragging) return;
        if (hover) {
            hover = null;
            updateFoot();
            draw();
        }
    }

    function onWheel(e) {
        if (!mapData) return;
        if (e.preventDefault) e.preventDefault();
        const pt = pointFromEvent(e);
        const wx = camX + pt.x / zoom;
        const wy = camY + pt.y / zoom;
        const factor = (e.deltaY || 0) < 0 ? 1.15 : (1 / 1.15);
        const nz = clamp(zoom * factor, 0.25, 4);
        zoom = nz;
        camX = wx - pt.x / zoom;
        camY = wy - pt.y / zoom;
        clampCamera();
        updateFoot();
        draw();
    }

    /* ---------------- 对外 ---------------- */

    function open(options) {
        cfg = options || {};
        if (!overlay) build();
        opened = true;
        mapData = null;
        hover = null;
        selected = null;
        dragging = null;
        titleEl.textContent = cfg.title || '选择跳转目的地';

        const showList = !!cfg.showMapList;
        mapsPane.style.display = showList ? '' : 'none';
        box.classList.toggle('with-maps', showList);
        if (showList) renderMapList();
        fitCanvas();

        let initialId = cfg.mapId != null && cfg.mapId !== '' ? cfg.mapId : null;
        if (showList) {
            const maps = getMaps();
            const found = maps.some((m) => Number(mapKey(m)) === Number(initialId));
            if (!found) {
                if (cfg.fallbackMapId != null) initialId = cfg.fallbackMapId;
                else if (maps.length) initialId = mapKey(maps[0]);
            }
        } else if (initialId == null) {
            initialId = cfg.fallbackMapId != null ? cfg.fallbackMapId : null;
        }

        overlay.style.display = 'flex';
        loadMap(initialId, true);
        return { close };
    }

    function close() {
        if (!overlay) return;
        opened = false;
        loadToken++;
        overlay.style.display = 'none';
        mapData = null;
        mapId = null;
        hover = null;
        selected = null;
        dragging = null;
        cfg = null;
        mapButtons = [];
        if (mapsListEl) mapsListEl.innerHTML = '';
    }

    function getState() {
        return {
            open: opened,
            mapId,
            hasMap: !!mapData,
            zoom,
            camX,
            camY,
            selected: selected ? { x: selected.x, y: selected.y } : null,
            hover: hover ? { x: hover.x, y: hover.y } : null
        };
    }

    global.MapPicker = { open, close, isOpen: () => opened, getState };
})(typeof window !== 'undefined' ? window : globalThis);
