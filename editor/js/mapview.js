/**
 * mapview.js — 地图画布：缩放 / 平移 / 悬停 / 事件标记
 * 依赖：Tileset
 * 暴露：window.MapView
 */
(function() {
    'use strict';

    const TILE = 32;
    const RULER_H = 18;   // 顶部坐标条高度（CSS px）
    const RULER_W = 26;   // 左侧坐标条宽度

    const S = {
        canvas: null,
        ctx: null,
        stage: null,
        map: null, // { width, height, layers:[Int32Array x3], events:[] }
        tileset: null,
        tilesetId: 0,
        farImg: null,
        zoom: 2,
        camX: 0,
        camY: 0,
        hover: null, // {x,y}
        selected: null, // event id
        selectedCell: null, // {x,y} 选中的空格子（弹出新建/起点/粘贴菜单用）
        paintMode: 'pan', // pan | brush | erase
        layer: 0, // 当前正在编辑的图层（填充工具需要读同层数值）
        tool: 'brush', // brush | rect | fill（rect/fill 只在 paintMode 非 pan 时生效）
        preview: null, // 图片指令预览 { image, x, y, scaleX, scaleY, anchor, rotation }
        previewRect: null,
        onHover: null,
        onSelectEvent: null,
        onMapClick: null, // ({cell, event, clientX, clientY}) => void
        onPaint: null, // (cell, mode) => void
        onStrokeStart: null,
        onStrokeEnd: null,
        onPhotoMove: null, // (x, y) 逻辑坐标
        pickMode: null // (cell) => void，在地图上选点时占一次点击
    };

    let dragging = false;
    let dragStart = null;
    let spaceDown = false;
    let painting = false;
    let paintMode = 'brush';
    let lastPaintKey = '';
    let photoDrag = null;
    let rectDrag = null; // { x0, y0, x1, y1 }

    /* ---------------- 初始化 ---------------- */

    function init(canvasId, stageId) {
        S.canvas = document.getElementById(canvasId);
        S.stage = document.getElementById(stageId);
        S.ctx = S.canvas.getContext('2d');

        bindPointer();
        window.addEventListener('resize', redraw);
        if (window.ResizeObserver) new ResizeObserver(redraw).observe(S.stage);
    }

    function setHandlers(h) {
        S.onHover = h.onHover || null;
        S.onSelectEvent = h.onSelectEvent || null;
        S.onMapClick = h.onMapClick || null;
        S.onPaint = h.onPaint || null;
        S.onStrokeStart = h.onStrokeStart || null;
        S.onStrokeEnd = h.onStrokeEnd || null;
        S.onPhotoMove = h.onPhotoMove || null;
    }

    function setSelectedCell(cell) {
        S.selectedCell = cell ? { x: cell.x, y: cell.y } : null;
        redraw();
    }

    function setPickMode(fn) {
        S.pickMode = typeof fn === 'function' ? fn : null;
        if (S.canvas) S.canvas.style.cursor = S.pickMode ? 'crosshair' : '';
    }

    /* ---------------- 图片预览 ---------------- */

    const SCREEN_W = 512;
    const SCREEN_H = 320;
    const LOGICAL_W = 1152;
    const K = SCREEN_W / LOGICAL_W; // 逻辑坐标 → 屏幕坐标

    function setPreview(p) {
        S.preview = p || null;
        redraw();
    }

    /** 把"屏幕"中心对准某个格子（用于图片预览） */
    function centerScreenOn(tx, ty) {
        S.camX = tx * TILE - SCREEN_W / 2;
        S.camY = ty * TILE - SCREEN_H / 2;
        redraw();
    }

    /** 计算屏幕框与图片矩形（设备像素） */
    function layoutPreview() {
        const w = S.stage.clientWidth;
        const h = S.stage.clientHeight;
        const pad = 30;
        const sc = Math.min((w - pad * 2) / SCREEN_W, (h - pad * 2) / SCREEN_H);
        const rw = SCREEN_W * sc;
        const rh = SCREEN_H * sc;
        const rx = (w - rw) / 2;
        const ry = (h - rh) / 2;
        return { w, h, sc, rw, rh, rx, ry };
    }

    function photoBox(lay) {
        const p = S.preview;
        if (!p || p.kind !== 'photo' || !p.image) return null;
        // 位置来自变量时，parm[2]/[3] 存的是变量编号，不能当作坐标
        if (p.posFromVar) return null;
        const sw = p.image.width * (p.scaleX / 100) * K * lay.sc;
        const sh = p.image.height * (p.scaleY / 100) * K * lay.sc;
        const px = lay.rx + p.x * K * lay.sc;
        const py = lay.ry + p.y * K * lay.sc;
        const col = p.anchor % 3;
        const row = Math.floor(p.anchor / 3);
        const ox = [0, sw / 2, sw][col];
        const oy = [0, sh / 2, sh][row];
        return { sw, sh, px, py, ox, oy };
    }

    /* ---------------- 数据 ---------------- */

    function setMap(map, tileset) {
        S.map = map;
        S.tileset = tileset;
        S.selected = null;
        S.selectedCell = null;
        S.pickMode = null;
        if (S.canvas) S.canvas.style.cursor = '';
        if (window.EvSprite) EvSprite.prepare(map, redraw);
        fit();
    }

    function getMap() {
        return S.map;
    }

    /** 换图块组：只换数据，不动相机（改地图设置时用，避免视角跳回中心） */
    function setTileset(tileset) {
        S.tileset = tileset;
        redraw();
    }

    /** 设置远景图（null = 无远景）；编辑器里拉伸铺满整张地图 */
    function setFarImage(img) {
        S.farImg = img || null;
        redraw();
    }

    /* ---------------- 视图变换 ---------------- */

    function viewSize() {
        return { w: S.stage.clientWidth / S.zoom, h: S.stage.clientHeight / S.zoom };
    }

    function fit() {
        if (!S.map) return;
        const { clientWidth: sw, clientHeight: sh } = S.stage;
        const mw = S.map.width * TILE;
        const mh = S.map.height * TILE;
        S.zoom = clamp(Math.min(sw / mw, sh / mh), 0.5, 4);
        const v = viewSize();
        S.camX = (mw - v.w) / 2;
        S.camY = (mh - v.h) / 2;
        redraw();
    }

    function setZoom(z, anchorClientX, anchorClientY) {
        if (!S.map) return;
        const nz = clamp(z, 0.4, 12);
        if (nz === S.zoom) return;

        const rect = S.canvas.getBoundingClientRect();
        const ax = anchorClientX === undefined ? rect.width / 2 : anchorClientX - rect.left;
        const ay = anchorClientY === undefined ? rect.height / 2 : anchorClientY - rect.top;

        // 光标下的世界坐标保持不变
        const wx = S.camX + ax / S.zoom;
        const wy = S.camY + ay / S.zoom;

        S.zoom = nz;
        S.camX = wx - ax / nz;
        S.camY = wy - ay / nz;

        redraw();
    }

    function zoomBy(delta, clientX, clientY) {
        setZoom(S.zoom * (delta > 0 ? 0.9 : 1.1), clientX, clientY);
    }

    function getZoom() {
        return S.zoom;
    }

    /** 把世界坐标格子居中 */
    function centerOn(tx, ty) {
        if (!S.map) return;
        const v = viewSize();
        S.camX = (tx + 0.5) * TILE - v.w / 2;
        S.camY = (ty + 0.5) * TILE - v.h / 2;
        redraw();
    }

    function screenToTile(clientX, clientY) {
        if (!S.map) return null;
        const rect = S.canvas.getBoundingClientRect();
        const wx = S.camX + (clientX - rect.left) / S.zoom;
        const wy = S.camY + (clientY - rect.top) / S.zoom;
        return { x: Math.floor(wx / TILE), y: Math.floor(wy / TILE) };
    }

    function selectEvent(id) {
        S.selected = id;
        redraw();
    }

    /* ---------------- 交互 ---------------- */

    function insideMap(cell) {
        return !!(cell && S.map && cell.x >= 0 && cell.y >= 0 &&
            cell.x < S.map.width && cell.y < S.map.height);
    }

    function paintAt(cell, mode, tool) {
        const key = cell.x + ',' + cell.y;
        if (key === lastPaintKey) return;
        lastPaintKey = key;
        if (S.onPaint) S.onPaint(cell, mode, tool || 'brush');
    }

    /** 填充：把与起点相连、图块号相同的整片区域都画一遍（4 邻接） */
    function fillAt(start) {
        if (!S.map) return;
        const layer = S.layer;
        const arr = S.map.layers[layer];
        const w = S.map.width, h = S.map.height;
        const old = arr[start.y * w + start.x];
        const seen = new Uint8Array(w * h);
        const stack = [{ x: start.x, y: start.y }];
        let guard = w * h;
        if (S.onStrokeStart) S.onStrokeStart(start, 'fill');
        while (stack.length && guard-- > 0) {
            const c = stack.pop();
            if (c.x < 0 || c.y < 0 || c.x >= w || c.y >= h) continue;
            const i = c.y * w + c.x;
            if (seen[i] || arr[i] !== old) continue;
            seen[i] = 1;
            if (S.onPaint) S.onPaint({ x: c.x, y: c.y }, 'brush', 'fill');
            stack.push({ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y },
                { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 });
        }
        if (S.onStrokeEnd) S.onStrokeEnd();
        redraw();
    }

    function bindPointer() {
        S.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

        S.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            zoomBy(e.deltaY, e.clientX, e.clientY);
        }, { passive: false });

        S.canvas.addEventListener('mousedown', (e) => {
            const cell = screenToTile(e.clientX, e.clientY);
            if (S.pickMode) return; // 等待在地图上点一个格子：不触发平移/绘制

            // ---- 图片预览模式 ----
            if (S.preview) {
                if (e.button === 0 && hitPhoto(e.clientX, e.clientY)) {
                    const lay = layoutPreview();
                    photoDrag = {
                        startX: e.clientX, startY: e.clientY,
                        origX: S.preview.x, origY: S.preview.y,
                        scale: lay.sc
                    };
                    e.preventDefault();
                    return;
                }
                if (e.button === 1 || spaceDown || e.button === 0) {
                    dragging = true;
                    dragStart = { x: e.clientX, y: e.clientY, camX: S.camX, camY: S.camY };
                    S.stage.classList.add('dragging');
                }
                return;
            }

            // 平移：中键 / 空格 / 平移工具
            const wantPan = e.button === 1 || spaceDown ||
                (e.button === 0 && S.paintMode === 'pan');
            if (wantPan) {
                dragging = true;
                dragStart = { x: e.clientX, y: e.clientY, camX: S.camX, camY: S.camY };
                S.stage.classList.add('dragging');
                return;
            }

            // 矩形 / 填充（左键；右键仍走橡皮）—— 事件层不画图，直接跳过
            if (S.layer !== 'events' && e.button === 0 && insideMap(cell) && S.tool !== 'brush') {
                e.preventDefault();
                if (S.tool === 'fill') { fillAt(cell); return; }
                if (S.tool === 'rect') {
                    rectDrag = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y };
                    if (S.onStrokeStart) S.onStrokeStart(cell, 'rect');
                    redraw();
                    return;
                }
            }

            // 绘制：左键画笔，右键擦除（事件层只选事件，不改图块）
            if (S.layer !== 'events' && (e.button === 0 || e.button === 2) && insideMap(cell)) {
                paintMode = e.button === 2 ? 'erase' : (S.paintMode === 'pan' ? 'brush' : S.paintMode);
                painting = true;
                lastPaintKey = '';
                if (S.onStrokeStart) S.onStrokeStart(cell, 'brush');
                paintAt(cell, paintMode, 'brush');
                e.preventDefault();
            }
        });

        window.addEventListener('mousemove', (e) => {
            if (photoDrag) {
                const dx = e.clientX - photoDrag.startX;
                const dy = e.clientY - photoDrag.startY;
                const nx = photoDrag.origX + dx / (photoDrag.scale * K);
                const ny = photoDrag.origY + dy / (photoDrag.scale * K);
                if (S.onPhotoMove) S.onPhotoMove(nx, ny);
                return;
            }

            if (dragging) {
                S.camX = dragStart.camX - (e.clientX - dragStart.x) / S.zoom;
                S.camY = dragStart.camY - (e.clientY - dragStart.y) / S.zoom;
                redraw();
                return;
            }

            if (S.preview) return; // 预览模式不跟踪格子

            const cell = screenToTile(e.clientX, e.clientY);
            const next = insideMap(cell) ? cell : null;
            const changed = (!next !== !S.hover) ||
                (next && S.hover && (next.x !== S.hover.x || next.y !== S.hover.y));
            S.hover = next;
            if (changed) {
                redraw();
                if (S.onHover) S.onHover(next);
            }

            if (rectDrag) {
                if (next) {
                    rectDrag.x1 = next.x;
                    rectDrag.y1 = next.y;
                    redraw();
                }
                return;
            }

            if (painting && next) paintAt(next, paintMode, 'brush');
        });

        window.addEventListener('mouseup', () => {
            if (photoDrag) photoDrag = null;
            if (dragging) {
                dragging = false;
                S.stage.classList.remove('dragging');
            }
            if (rectDrag) {
                const r = rectDrag;
                rectDrag = null;
                const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1);
                const y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
                for (let y = y0; y <= y1; y++) {
                    for (let x = x0; x <= x1; x++) {
                        const cell = { x, y };
                        if (insideMap(cell) && S.onPaint) S.onPaint(cell, 'brush', 'rect');
                    }
                }
                if (S.onStrokeEnd) S.onStrokeEnd();
                redraw();
                return;
            }
            if (painting) {
                painting = false;
                if (S.onStrokeEnd) S.onStrokeEnd();
            }
        });

        S.canvas.addEventListener('click', (e) => {
            if (!S.map) return;
            if (S.pickMode) {
                const cell = screenToTile(e.clientX, e.clientY);
                if (!cell || !insideMap(cell)) return;
                const fn = S.pickMode;
                S.pickMode = null;
                S.canvas.style.cursor = '';
                fn(cell);
                return;
            }
            if (S.preview) return; // 预览模式下点画布不切换选中事件，避免预览被意外关掉
            const onEvents = S.layer === 'events';
            if (!onEvents && S.paintMode !== 'pan') return; // 绘制模式下不选格子
            const cell = screenToTile(e.clientX, e.clientY);
            if (!cell || !insideMap(cell)) return;
            const ev = onEvents
                ? (S.map.events.find((v) => v.x === cell.x && v.y === cell.y) || null)
                : null;
            if (S.onMapClick) {
                S.onMapClick({ cell, event: ev, clientX: e.clientX, clientY: e.clientY });
            } else if (ev && S.onSelectEvent) {
                S.onSelectEvent(ev);
            }
        });

        // 键盘
        window.addEventListener('keydown', (e) => {
            if (document.body.classList.contains('playing')) return; // 试玩时把键盘让给播放器
            if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
            if (e.code === 'Space') { spaceDown = true; e.preventDefault(); return; }

            const step = 40 / S.zoom;
            if (e.key === '=' || e.key === '+') { setZoom(S.zoom * 1.2); e.preventDefault(); }
            else if (e.key === '-') { setZoom(S.zoom / 1.2); e.preventDefault(); }
            else if (e.key === 'ArrowLeft') { S.camX -= step; redraw(); e.preventDefault(); }
            else if (e.key === 'ArrowRight') { S.camX += step; redraw(); e.preventDefault(); }
            else if (e.key === 'ArrowUp') { S.camY -= step; redraw(); e.preventDefault(); }
            else if (e.key === 'ArrowDown') { S.camY += step; redraw(); e.preventDefault(); }
            else if (e.key === '0') fit();
        });

        window.addEventListener('keyup', (e) => {
            if (e.code === 'Space') spaceDown = false;
        });
    }

    /* ---------------- 绘制 ---------------- */

    /**
     * 事件层：先铺事件格，再把第一页行走图按游戏里的姿势叠上去。
     * 行走图可能比格子高（48px 帧），所以格子只做「这里挂着事件」的提示，
     * 真正的形象以 EvSprite 画出来的为准。
     */
    function drawEvents(ctx, m) {
        ctx.imageSmoothingEnabled = false;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (const ev of m.events) {
            const isSel = ev.id === S.selected;
            const x = ev.x * TILE;
            const y = ev.y * TILE;
            ctx.fillStyle = isSel ? 'rgba(17,17,17,0.16)' : 'rgba(17,17,17,0.07)';
            ctx.fillRect(x, y, TILE, TILE);
            ctx.strokeStyle = isSel ? '#111' : 'rgba(17,17,17,0.5)';
            ctx.lineWidth = (isSel ? 2 : 1) / S.zoom;
            ctx.strokeRect(x + 0.5 / S.zoom, y + 0.5 / S.zoom, TILE - 1 / S.zoom, TILE - 1 / S.zoom);
        }

        // 行走图单独一轮，保证压在任何格子之上
        for (const ev of m.events) {
            if (window.EvSprite) EvSprite.draw(ctx, ev);
        }

        // 编号角标：行走图会盖住格子中心，编号挪到左上角
        ctx.font = `600 ${Math.max(8, 9 / S.zoom)}px system-ui, sans-serif`;
        for (const ev of m.events) {
            const isSel = ev.id === S.selected;
            const bx = ev.x * TILE + 2 / S.zoom;
            const by = ev.y * TILE + 2 / S.zoom;
            const label = String(ev.id);
            const w = Math.max(11, ctx.measureText(label).width + 6 / S.zoom);
            const h = Math.max(11, 11 / S.zoom);
            ctx.fillStyle = isSel ? '#111' : 'rgba(255,255,255,0.85)';
            ctx.fillRect(bx, by, w, h);
            ctx.fillStyle = isSel ? '#fff' : '#111';
            ctx.fillText(label, bx + w / 2, by + h / 2);
        }

        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    function redraw() {
        const ctx = S.ctx;
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        const w = S.stage.clientWidth;
        const h = S.stage.clientHeight;
        if (S.canvas.width !== Math.round(w * dpr) || S.canvas.height !== Math.round(h * dpr)) {
            S.canvas.width = Math.round(w * dpr);
            S.canvas.height = Math.round(h * dpr);
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, S.canvas.width, S.canvas.height);
        if (!S.map) return;

        if (S.preview) {
            drawPreview(ctx, dpr);
            return;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.translate(-S.camX * S.zoom, -S.camY * S.zoom);
        ctx.scale(S.zoom, S.zoom);

        const m = S.map;

        // ---- 远景：拉伸铺满整张地图（与游戏里一致，不是视差） ----
        if (S.farImg) {
            ctx.drawImage(S.farImg, 0, 0, m.width * TILE, m.height * TILE);
        }

        const ts = S.tileset;
        const v = viewSize();
        const x0 = Math.max(0, Math.floor(S.camX / TILE) - 1);
        const y0 = Math.max(0, Math.floor(S.camY / TILE) - 1);
        const x1 = Math.min(m.width - 1, Math.ceil((S.camX + v.w) / TILE) + 1);
        const y1 = Math.min(m.height - 1, Math.ceil((S.camY + v.h) / TILE) + 1);

        // ---- 三层图块 ----
        if (ts) {
            for (let l = 0; l < m.layers.length; l++) {
                const data = m.layers[l];
                for (let y = y0; y <= y1; y++) {
                    for (let x = x0; x <= x1; x++) {
                        drawTileCell(ctx, m, ts, data, x, y, x * TILE, y * TILE, TILE);
                    }
                }
            }
        } else {
            // 没有图集：画格子底纹
            ctx.fillStyle = '#f2f2f2';
            ctx.fillRect(0, 0, m.width * TILE, m.height * TILE);
        }

        // ---- 网格 ----
        if (S.zoom >= 1.4) {
            ctx.strokeStyle = 'rgba(0,0,0,0.07)';
            ctx.lineWidth = 1 / S.zoom;
            ctx.beginPath();
            for (let x = 0; x <= m.width; x++) {
                ctx.moveTo(x * TILE, 0);
                ctx.lineTo(x * TILE, m.height * TILE);
            }
            for (let y = 0; y <= m.height; y++) {
                ctx.moveTo(0, y * TILE);
                ctx.lineTo(m.width * TILE, y * TILE);
            }
            ctx.stroke();
        }

        // ---- 事件层：只有切到「E」才显示事件格与行走图 ----
        if (S.layer === 'events') {
            drawEvents(ctx, m);
        }

        // ---- 选中的格子（再点一次会弹出新建/起点/粘贴）----
        if (S.selectedCell) {
            const sc = S.selectedCell;
            ctx.strokeStyle = '#111';
            ctx.lineWidth = 2 / S.zoom;
            ctx.setLineDash([4 / S.zoom, 3 / S.zoom]);
            ctx.strokeRect(sc.x * TILE + 1, sc.y * TILE + 1, TILE - 2, TILE - 2);
            ctx.setLineDash([]);
        }

        // ---- 矩形拖拽预览 ----
        if (rectDrag) {
            const rx = Math.min(rectDrag.x0, rectDrag.x1);
            const ry = Math.min(rectDrag.y0, rectDrag.y1);
            const rw = Math.abs(rectDrag.x1 - rectDrag.x0) + 1;
            const rh = Math.abs(rectDrag.y1 - rectDrag.y0) + 1;
            ctx.fillStyle = 'rgba(17, 17, 17, 0.10)';
            ctx.fillRect(rx * TILE, ry * TILE, rw * TILE, rh * TILE);
            ctx.strokeStyle = '#111';
            ctx.lineWidth = 2 / S.zoom;
            ctx.setLineDash([5 / S.zoom, 3 / S.zoom]);
            ctx.strokeRect(rx * TILE + 1, ry * TILE + 1, rw * TILE - 2, rh * TILE - 2);
            ctx.setLineDash([]);
        }

        // ---- 悬停高亮（白底描黑边，深浅底图都看得清）----
        if (S.hover) {
            const hx = S.hover.x * TILE + 1;
            const hy = S.hover.y * TILE + 1;
            ctx.strokeStyle = 'rgba(255,255,255,0.92)';
            ctx.lineWidth = 3 / S.zoom;
            ctx.strokeRect(hx, hy, TILE - 2, TILE - 2);
            ctx.strokeStyle = '#111';
            ctx.lineWidth = 1 / S.zoom;
            ctx.strokeRect(hx, hy, TILE - 2, TILE - 2);
        }

        // ---- 坐标尺（固定贴在视口上沿/左沿）----
        drawRulers(ctx, dpr);
    }

    /** 刻度间隔：让每个标签之间至少留 34px，避免挤在一起 */
    function rulerStep(px) {
        const steps = [1, 2, 5, 10, 20, 50, 100, 500];
        for (const s of steps) if (s * px >= 34) return s;
        return 500;
    }

    function drawRulers(ctx, dpr) {
        const m = S.map;
        if (!m) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingEnabled = true;

        const w = S.stage.clientWidth;
        const h = S.stage.clientHeight;
        const px = TILE * S.zoom;            // 一格在屏幕上的像素
        const step = rulerStep(px);
        const offX = S.camX * S.zoom;
        const offY = S.camY * S.zoom;

        // 背景条
        ctx.fillStyle = 'rgba(255,255,255,0.93)';
        ctx.fillRect(0, 0, w, RULER_H);
        ctx.fillRect(0, 0, RULER_W, h);

        // 边界线
        ctx.strokeStyle = '#e2e2e2';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, RULER_H + 0.5);
        ctx.lineTo(w, RULER_H + 0.5);
        ctx.moveTo(RULER_W + 0.5, 0);
        ctx.lineTo(RULER_W + 0.5, h);
        ctx.stroke();

        // 角上的留白
        ctx.fillStyle = '#fafafa';
        ctx.fillRect(0, 0, RULER_W, RULER_H);

        const visX0 = Math.max(0, Math.floor(S.camX / TILE));
        const visX1 = Math.min(m.width, Math.ceil((S.camX + w / S.zoom) / TILE));
        const visY0 = Math.max(0, Math.floor(S.camY / TILE));
        const visY1 = Math.min(m.height, Math.ceil((S.camY + h / S.zoom) / TILE));
        const minor = px >= 7;               // 每格小刻度
        const hover = S.hover;

        // 悬停列/行的醒目底色
        if (hover && hover.x >= 0 && hover.x < m.width) {
            const sx = hover.x * px - offX;
            if (sx + px > RULER_W) {
                ctx.fillStyle = 'rgba(17,17,17,0.07)';
                ctx.fillRect(Math.max(RULER_W, sx), 0, Math.min(px, w - sx), RULER_H);
            }
        }
        if (hover && hover.y >= 0 && hover.y < m.height) {
            const sy = hover.y * px - offY;
            if (sy + px > RULER_H) {
                ctx.fillStyle = 'rgba(17,17,17,0.07)';
                ctx.fillRect(0, Math.max(RULER_H, sy), RULER_W, Math.min(px, h - sy));
            }
        }

        ctx.font = '10px system-ui, sans-serif';
        ctx.textBaseline = 'middle';

        // 顶部：列坐标
        ctx.textAlign = 'left';
        for (let i = visX0; i <= visX1; i++) {
            const sx = i * px - offX;
            if (sx < RULER_W - 1) continue;
            const isMajor = i % step === 0;
            ctx.strokeStyle = isMajor ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.16)';
            ctx.beginPath();
            ctx.moveTo(sx + 0.5, isMajor ? 1 : RULER_H - 5);
            ctx.lineTo(sx + 0.5, RULER_H);
            ctx.stroke();
            if (isMajor && sx + 2 < w) {
                ctx.fillStyle = hover && hover.x === i ? '#111' : '#4a4a4a';
                ctx.fillText(String(i), sx + 3, RULER_H / 2);
            }
        }

        // 左侧：行坐标
        ctx.textAlign = 'left';
        for (let i = visY0; i <= visY1; i++) {
            const sy = i * px - offY;
            if (sy < RULER_H - 1) continue;
            const isMajor = i % step === 0;
            ctx.strokeStyle = isMajor ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.16)';
            ctx.beginPath();
            ctx.moveTo(isMajor ? 1 : RULER_W - 5, sy + 0.5);
            ctx.lineTo(RULER_W, sy + 0.5);
            ctx.stroke();
            if (isMajor) {
                ctx.fillStyle = hover && hover.y === i ? '#111' : '#4a4a4a';
                ctx.fillText(String(i), 3, sy + 2 + 5);
            }
        }

        // 角落：显示悬停格，否则显示地图尺寸
        ctx.textAlign = 'center';
        ctx.fillStyle = '#4a4a4a';
        ctx.font = '9px system-ui, sans-serif';
        const inMap = hover && hover.x >= 0 && hover.x < m.width && hover.y >= 0 && hover.y < m.height;
        const corner = inMap ? `${hover.x},${hover.y}` : `${m.width}×${m.height}`;
        ctx.fillText(corner, RULER_W / 2, RULER_H / 2);

        S.rulerInfo = { step, px, cols: visX1 - visX0, rows: visY1 - visY0, minor };
    }

    function clamp(v, a, b) {
        return v < a ? a : (v > b ? b : v);
    }

    function setPaintMode(mode) {
        S.paintMode = mode;
    }

    function getPaintMode() {
        return S.paintMode;
    }

    function setTool(tool) {
        S.tool = tool === 'rect' || tool === 'fill' ? tool : 'brush';
        rectDrag = null;
    }

    function setLayer(layer) {
        S.layer = layer === 'events' ? 'events' : (layer | 0);
        redraw();
    }

    function getTool() {
        return S.tool;
    }

    /* ---------------- 图片预览绘制 ---------------- */

    function hitPhoto(clientX, clientY) {
        if (!S.preview || S.preview.kind !== 'photo' || !S.previewRect) return false;
        if (S.preview.posFromVar) return false; // 变量定位不可拖动
        const rect = S.canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const b = S.previewRect;
        return x >= b.px - b.ox && x <= b.px - b.ox + b.sw &&
            y >= b.py - b.oy && y <= b.py - b.oy + b.sh;
    }

    /**
     * 画面色调：RGB -100~100（负压暗 / 正提亮），灰度 0~100
     * 用 multiply + lighter 两次叠加近似原引擎的 shader 效果
     */
    function applyTint(ctx, lay, t) {
        const r = clamp(t.r ?? 0, -100, 100) / 100;
        const g = clamp(t.g ?? 0, -100, 100) / 100;
        const b = clamp(t.b ?? 0, -100, 100) / 100;

        const dn = [Math.min(0, r), Math.min(0, g), Math.min(0, b)];
        const up = [Math.max(0, r), Math.max(0, g), Math.max(0, b)];

        ctx.save();
        ctx.beginPath();
        ctx.rect(lay.rx, lay.ry, lay.rw, lay.rh);
        ctx.clip();

        if (dn[0] < 0 || dn[1] < 0 || dn[2] < 0) {
            ctx.globalCompositeOperation = 'multiply';
            ctx.fillStyle = `rgb(${Math.round(255 * (1 + dn[0]))},${Math.round(255 * (1 + dn[1]))},${Math.round(255 * (1 + dn[2]))})`;
            ctx.fillRect(lay.rx, lay.ry, lay.rw, lay.rh);
        }
        if (up[0] > 0 || up[1] > 0 || up[2] > 0) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = `rgb(${Math.round(255 * up[0])},${Math.round(255 * up[1])},${Math.round(255 * up[2])})`;
            ctx.fillRect(lay.rx, lay.ry, lay.rw, lay.rh);
        }
        ctx.restore();
    }

    /** 把地图画到给定 2D 上下文（指定缩放与相机偏移） */
    /* ---------------- 单格绘制（普通图块 / 自动图块） ---------------- */

    /**
     * 画一格图块到 ctx2 的 (dx,dy)，尺寸 size（地图坐标系）
     * 自动图块（-2…-8）按同层邻接实时合成
     */
    function drawTileCell(ctx2, m, ts, data, x, y, dx, dy, size) {
        const id = data[y * m.width + x];
        if (id === -1) return;

        if (id < -1) {
            if (!window.SeAutoTile || !ts.autos) return;
            const img = ts.autos[window.Tileset.autoSlot(id)];
            if (!img) return;
            const mask = SeAutoTile.maskAt(data, m.width, m.height, x, y, id);
            SeAutoTile.draw(ctx2, img, dx, dy, size, mask);
            return;
        }

        const sx = (id % ts.cols) * TILE;
        const sy = Math.floor(id / ts.cols) * TILE;
        if (sy + TILE > ts.img.height || sx + TILE > ts.img.width) return;
        ctx2.drawImage(ts.img, sx, sy, TILE, TILE, dx, dy, size, size);
    }

    function drawMapTo(ctx2, scale, camX, camY, viewW, viewH, ox, oy) {
        const m = S.map;
        const ts = S.tileset;
        if (!ts) return;

        const x0 = Math.max(0, Math.floor(camX / TILE) - 1);
        const y0 = Math.max(0, Math.floor(camY / TILE) - 1);
        const x1 = Math.min(m.width - 1, Math.ceil((camX + viewW / scale) / TILE) + 1);
        const y1 = Math.min(m.height - 1, Math.ceil((camY + viewH / scale) / TILE) + 1);

        ctx2.imageSmoothingEnabled = false;
        ctx2.save();
        ctx2.translate(ox, oy);
        ctx2.scale(scale, scale);
        ctx2.translate(-camX, -camY);
        for (let l = 0; l < m.layers.length; l++) {
            const data = m.layers[l];
            for (let y = y0; y <= y1; y++) {
                for (let x = x0; x <= x1; x++) {
                    drawTileCell(ctx2, m, ts, data, x, y, x * TILE, y * TILE, TILE);
                }
            }
        }
        ctx2.restore();
    }

    /* ---------------- 色调预览（逐像素，精确） ---------------- */

    let tintCanvas = null;

    /**
 * 逐像素上色（与引擎 player/render/SeTint.js、游戏 wiki 的顺序一致）：
     *   1. RGB：-100~100 → ±255 通道偏移，先加偏移、**暂不裁剪**
     *   2. 灰度：用加完偏移（未裁剪）的像素算 Rec.601 亮度，往亮度靠拢 gray%
     *   3. 四舍五入并裁剪到 0~255
     * 顺序很关键：反色（红 -100）同时配灰度时，必须先反色再算亮度。
     */
    function tintPixels(data, t) {
        const dr = clamp(t.r ?? 0, -100, 100) * 2.55;
        const dg = clamp(t.g ?? 0, -100, 100) * 2.55;
        const db = clamp(t.b ?? 0, -100, 100) * 2.55;
        const gray = clamp(t.gray ?? 0, 0, 100) / 100;

        for (let i = 0; i < data.length; i += 4) {
            let r = data[i] + dr;
            let g = data[i + 1] + dg;
            let b = data[i + 2] + db;

            if (gray > 0) {
                const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                r += (lum - r) * gray;
                g += (lum - g) * gray;
                b += (lum - b) * gray;
            }

            data[i] = r < 0 ? 0 : (r > 255 ? 255 : Math.round(r));
            data[i + 1] = g < 0 ? 0 : (g > 255 ? 255 : Math.round(g));
            data[i + 2] = b < 0 ? 0 : (b > 255 ? 255 : Math.round(b));
        }
    }

    /** 闪烁预览：显示峰值（进度 0），强度越弱峰值越低、后续衰减越快 */
    function flashPixels(data, f) {
        const strength = clamp(f.strength ?? 1, 1, 100);
        const s = strength / 100;
        const dr = clamp(f.r ?? 0, -100, 100) * 2.55 * s;
        const dg = clamp(f.g ?? 0, -100, 100) * 2.55 * s;
        const db = clamp(f.b ?? 0, -100, 100) * 2.55 * s;
        for (let i = 0; i < data.length; i += 4) {
            data[i] = clamp(Math.round(data[i] + dr), 0, 255);
            data[i + 1] = clamp(Math.round(data[i + 1] + dg), 0, 255);
            data[i + 2] = clamp(Math.round(data[i + 2] + db), 0, 255);
        }
    }

    function drawTintPreview(ctx, dpr, lay) {
        // 离屏按设备像素渲染（与图片预览同样清晰），但像素总量封顶，避免大屏逐像素卡顿
        let q = dpr > 0 ? dpr : 1;
        const cap = Math.sqrt(1.6e6 / Math.max(1, lay.rw * lay.rh));
        if (q > cap) q = Math.max(1, cap);

        const w = Math.max(1, Math.round(lay.rw * q));
        const h = Math.max(1, Math.round(lay.rh * q));

        if (!tintCanvas) tintCanvas = document.createElement('canvas');
        if (tintCanvas.width !== w || tintCanvas.height !== h) {
            tintCanvas.width = w;
            tintCanvas.height = h;
        }
        const octx = tintCanvas.getContext('2d');

        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, w, h);
        octx.fillStyle = '#000';
        octx.fillRect(0, 0, w, h);
        drawMapTo(octx, lay.sc * q, S.camX, S.camY, w, h, 0, 0);

        try {
            const img = octx.getImageData(0, 0, w, h);
            if (S.preview.kind === 'flash') flashPixels(img.data, S.preview);
            else tintPixels(img.data, S.preview);
            octx.putImageData(img, 0, 0);
        } catch (e) {
            console.warn('[MapView] 逐像素色调失败，退回叠加近似:', e.message);
            const fb = S.preview.kind === 'flash'
                ? {
                    r: (S.preview.r ?? 0) * (clamp(S.preview.strength ?? 1, 1, 100) / 100),
                    g: (S.preview.g ?? 0) * (clamp(S.preview.strength ?? 1, 1, 100) / 100),
                    b: (S.preview.b ?? 0) * (clamp(S.preview.strength ?? 1, 1, 100) / 100),
                    gray: 0
                }
                : S.preview;
            applyTint(octx, { rx: 0, ry: 0, rw: w, rh: h }, fb);
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, lay.w, lay.h);
        ctx.fillStyle = 'rgba(0,0,0,0.58)';
        ctx.fillRect(0, 0, lay.w, lay.h);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tintCanvas, lay.rx, lay.ry, lay.rw, lay.rh);

        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 2;
        ctx.strokeRect(lay.rx, lay.ry, lay.rw, lay.rh);

        const t = S.preview;
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = '11px system-ui, sans-serif';
        if (t.kind === 'flash') {
            ctx.fillText(`闪烁 R${t.r} G${t.g} B${t.b} · 强度 ${t.strength} · ${t.duration} 帧（峰值）`, lay.rx, lay.ry - 6);
        } else {
            ctx.fillText(`色调 R${t.r} G${t.g} B${t.b} · 灰度 ${t.gray}% · ${t.duration} 帧`, lay.rx, lay.ry - 6);
        }
    }

    function drawPreview(ctx, dpr) {
        const lay = layoutPreview();
        if (S.preview.kind === 'tint' || S.preview.kind === 'flash') {
            drawTintPreview(ctx, dpr, lay);
            return;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, lay.w, lay.h);

        // 背景暗化
        ctx.fillStyle = 'rgba(0,0,0,0.58)';
        ctx.fillRect(0, 0, lay.w, lay.h);

        // 屏幕区域内：画地图
        ctx.save();
        ctx.beginPath();
        ctx.rect(lay.rx, lay.ry, lay.rw, lay.rh);
        ctx.clip();
        ctx.fillStyle = '#000';
        ctx.fillRect(lay.rx, lay.ry, lay.rw, lay.rh);

        ctx.translate(lay.rx, lay.ry);
        ctx.scale(lay.sc, lay.sc);
        ctx.translate(-S.camX, -S.camY);
        ctx.imageSmoothingEnabled = false;

        const m = S.map;
        const ts = S.tileset;
        if (ts) {
            const x0 = Math.max(0, Math.floor(S.camX / TILE) - 1);
            const y0 = Math.max(0, Math.floor(S.camY / TILE) - 1);
            const x1 = Math.min(m.width - 1, Math.ceil((S.camX + SCREEN_W) / TILE) + 1);
            const y1 = Math.min(m.height - 1, Math.ceil((S.camY + SCREEN_H) / TILE) + 1);
            for (let l = 0; l < m.layers.length; l++) {
                const data = m.layers[l];
                for (let y = y0; y <= y1; y++) {
                    for (let x = x0; x <= x1; x++) {
                        drawTileCell(ctx, m, ts, data, x, y, x * TILE, y * TILE, TILE);
                    }
                }
            }
        }
        ctx.filter = 'none';
        ctx.restore();

        // ---- 图片 ----
        {
            const box = photoBox(lay);
            S.previewRect = box;

            if (S.preview.posFromVar) {
                ctx.fillStyle = '#fff';
                ctx.font = '12px system-ui, sans-serif';
                ctx.fillText('位置来自变量（parm[2]/[3] 是变量编号），无法预览', lay.rx + 10, lay.ry + 20);
                ctx.fillStyle = 'rgba(255,255,255,0.7)';
                ctx.fillText(`变量 #${S.preview.x} / #${S.preview.y}`, lay.rx + 10, lay.ry + 38);
            } else if (box && S.preview.image) {
                ctx.save();
                ctx.translate(box.px, box.py);
                if (S.preview.rotation) ctx.rotate(S.preview.rotation * Math.PI / 180);
                ctx.drawImage(S.preview.image, -box.ox, -box.oy, box.sw, box.sh);
                ctx.restore();

                ctx.strokeStyle = 'rgba(255,255,255,0.92)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([5, 3]);
                ctx.strokeRect(box.px - box.ox, box.py - box.oy, box.sw, box.sh);
                ctx.setLineDash([]);
            } else if (!S.preview.image) {
                ctx.fillStyle = '#fff';
                ctx.font = '12px system-ui, sans-serif';
                ctx.fillText('图片未加载（检查路径）', lay.rx + 8, lay.ry + 16);
            }
        }

        // 屏幕边框
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = 2;
        ctx.strokeRect(lay.rx, lay.ry, lay.rw, lay.rh);

        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText('屏幕 512 × 320', lay.rx, lay.ry - 6);
    }

    window.MapView = {
        init,
        setHandlers,
        setMap,
        setTileset,
        setFarImage,
        getMap,
        getZoom,
        setZoom,
        fit,
        centerOn,
        selectEvent,
        setSelectedCell,
        setPickMode,
        redraw,
        setPaintMode,
        getPaintMode,
        setTool,
        getTool,
        setLayer,
        screenToTile,
        getCamera: () => ({ x: S.camX, y: S.camY, zoom: S.zoom }),
        setPreview,
        centerScreenOn,
        getRulerInfo: () => S.rulerInfo || null
    };
})();
