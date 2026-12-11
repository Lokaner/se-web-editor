/**
 * map.js —— 手机端地图画布（完整的图块编辑）
 * 图层 0/1/2 + 事件层 E；工具 平移/画笔/橡皮/矩形/填充；自动图块；事件行走图
 * 依赖：Tileset、SeAutoTile、EvSprite
 */
(function () {
    'use strict';

    const TILE = 32;
    const MIN_SCALE = 0.25;
    const MAX_SCALE = 3;
    const AUTO_SLOTS = 8;

    let canvas = null;
    let ctx = null;
    let dpr = 1;
    let cb = {};

    const S = {
        map: null,
        ts: null,
        far: null,
        scale: 1,
        ox: 0,
        oy: 0,
        layer: 0,          // 0 | 1 | 2 | 'events'
        tool: 'pan',       // pan | brush | erase | rect | fill
        brush: -1,
        selId: null,
        pointers: new Map(),
        drag: null,
        pinch: null,
        tap: null,
        stroke: null,
        rectDrag: null,
        hover: null
    };

    function init(node, opts) {
        canvas = node;
        cb = opts || {};
        ctx = canvas.getContext('2d');
        bind();
        resize();
        window.addEventListener('resize', resize);
        if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
    }

    function resize() {
        if (!canvas) return;
        const w = canvas.clientWidth || 320;
        const h = canvas.clientHeight || 400;
        dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        redraw();
    }

    function setMap(map, ts, far) {
        S.map = map;
        S.ts = ts;
        S.far = far || null;
        S.selId = null;
        S.stroke = null;
        S.rectDrag = null;
        if (window.EvSprite) EvSprite.prepare(map, redraw);
        fit();
    }

    function setTileset(ts) {
        S.ts = ts || null;
        redraw();
    }

    function setFar(far) {
        S.far = far || null;
        redraw();
    }

    function setSelected(id) {
        S.selId = id == null ? null : id;
        redraw();
    }

    function setLayer(layer) {
        S.layer = layer === 'events' ? 'events' : Math.max(0, Math.min(2, Number(layer) || 0));
        S.rectDrag = null;
        redraw();
    }

    function setTool(tool) {
        S.tool = ['pan', 'brush', 'erase', 'rect', 'fill'].indexOf(tool) >= 0 ? tool : 'pan';
        S.rectDrag = null;
        redraw();
    }

    function setBrush(id) {
        S.brush = Number(id);
    }

    function fit() {
        const m = S.map;
        if (!m || !canvas) return;
        const vw = canvas.clientWidth || 320;
        const vh = canvas.clientHeight || 400;
        const mw = m.width * TILE;
        const mh = m.height * TILE;
        S.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.min(vw / mw, vh / mh) * 0.94));
        S.ox = (vw - mw * S.scale) / 2;
        S.oy = (vh - mh * S.scale) / 2;
        redraw();
    }

    function zoomBy(factor, cx, cy) {
        if (!canvas) return;
        const vw = canvas.clientWidth || 320;
        const vh = canvas.clientHeight || 400;
        const px = cx == null ? vw / 2 : cx;
        const py = cy == null ? vh / 2 : cy;
        const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, S.scale * factor));
        const k = next / S.scale;
        S.ox = px - (px - S.ox) * k;
        S.oy = py - (py - S.oy) * k;
        S.scale = next;
        redraw();
    }

    function screenToCell(x, y) {
        const m = S.map;
        if (!m) return null;
        const cx = Math.floor((x - S.ox) / (TILE * S.scale));
        const cy = Math.floor((y - S.oy) / (TILE * S.scale));
        if (cx < 0 || cy < 0 || cx >= m.width || cy >= m.height) return null;
        return { x: cx, y: cy };
    }

    /** 格子中心在页面里的坐标（测试和外部定位用） */
    function cellToClient(cx, cy) {
        if (!canvas) return null;
        const r = canvas.getBoundingClientRect();
        return {
            x: r.left + S.ox + (cx + 0.5) * TILE * S.scale,
            y: r.top + S.oy + (cy + 0.5) * TILE * S.scale
        };
    }

    function eventAt(cell) {
        const m = S.map;
        if (!m || !cell) return null;
        for (const ev of m.events) {
            if (ev.x === cell.x && ev.y === cell.y) return ev;
        }
        return null;
    }

    /* ---------------- 绘制 ---------------- */

    function drawTileCell(m, ts, arr, x, y) {
        const id = arr[y * m.width + x];
        if (id === -1) return;
        const dx = x * TILE;
        const dy = y * TILE;

        if (id < -1) {
            if (!window.SeAutoTile || !ts.autos) return;
            const img = ts.autos[Tileset.autoSlot(id)];
            if (!img) return;
            const mask = SeAutoTile.maskAt(arr, m.width, m.height, x, y, id);
            SeAutoTile.draw(ctx, img, dx, dy, TILE, mask);
            return;
        }

        if (!ts.img) return;
        const sx = (id % ts.cols) * TILE;
        const sy = Math.floor(id / ts.cols) * TILE;
        ctx.drawImage(ts.img, sx, sy, TILE, TILE, dx, dy, TILE, TILE);
    }

    function drawEvents(m) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (const ev of m.events) {
            const isSel = ev.id === S.selId;
            const x = ev.x * TILE;
            const y = ev.y * TILE;
            ctx.fillStyle = isSel ? 'rgba(17,17,17,0.16)' : 'rgba(17,17,17,0.07)';
            ctx.fillRect(x, y, TILE, TILE);
            ctx.strokeStyle = isSel ? '#111' : 'rgba(17,17,17,0.5)';
            ctx.lineWidth = (isSel ? 2 : 1) / S.scale;
            ctx.strokeRect(x + 0.5 / S.scale, y + 0.5 / S.scale, TILE - 1 / S.scale, TILE - 1 / S.scale);
        }

        for (const ev of m.events) {
            if (window.EvSprite) EvSprite.draw(ctx, ev);
        }

        ctx.font = `600 ${Math.max(8, 9 / S.scale)}px system-ui, sans-serif`;
        for (const ev of m.events) {
            const isSel = ev.id === S.selId;
            const bx = ev.x * TILE + 2 / S.scale;
            const by = ev.y * TILE + 2 / S.scale;
            const label = String(ev.id);
            const w = Math.max(11, ctx.measureText(label).width + 6 / S.scale);
            const h = Math.max(11, 11 / S.scale);
            ctx.fillStyle = isSel ? '#111' : 'rgba(255,255,255,0.86)';
            ctx.fillRect(bx, by, w, h);
            ctx.fillStyle = isSel ? '#fff' : '#111';
            ctx.fillText(label, bx + w / 2, by + h / 2);
        }

        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    function redraw() {
        if (!ctx || !canvas) return;
        const vw = canvas.clientWidth || 320;
        const vh = canvas.clientHeight || 400;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        ctx.fillStyle = '#e9e9e9';
        ctx.fillRect(0, 0, vw, vh);

        const m = S.map;
        if (!m) return;

        ctx.save();
        ctx.translate(S.ox, S.oy);
        ctx.scale(S.scale, S.scale);
        ctx.imageSmoothingEnabled = false;

        if (S.far && S.far.width) {
            try { ctx.drawImage(S.far, 0, 0, m.width * TILE, m.height * TILE); } catch (e) { /* ignore */ }
        } else {
            ctx.fillStyle = '#fafafa';
            ctx.fillRect(0, 0, m.width * TILE, m.height * TILE);
        }

        const ts = S.ts;
        for (let l = 0; l < 3; l++) {
            const arr = m.layers[l];
            if (!arr || !ts) continue;
            for (let y = 0; y < m.height; y++) {
                for (let x = 0; x < m.width; x++) drawTileCell(m, ts, arr, x, y);
            }
        }

        // 网格：只在放大到能看清时画
        if (S.scale >= 0.8) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.07)';
            ctx.lineWidth = 1 / S.scale;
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

        // 事件层才画事件
        if (S.layer === 'events') drawEvents(m);

        // 矩形预览
        if (S.rectDrag) {
            const r = S.rectDrag;
            const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1);
            const y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
            ctx.fillStyle = 'rgba(17,17,17,0.12)';
            ctx.fillRect(x0 * TILE, y0 * TILE, (x1 - x0 + 1) * TILE, (y1 - y0 + 1) * TILE);
            ctx.strokeStyle = '#111';
            ctx.lineWidth = 2 / S.scale;
            ctx.setLineDash([5 / S.scale, 3 / S.scale]);
            ctx.strokeRect(x0 * TILE + 1, y0 * TILE + 1, (x1 - x0 + 1) * TILE - 2, (y1 - y0 + 1) * TILE - 2);
            ctx.setLineDash([]);
        }

        // 悬停/手指下的格子
        if (S.hover) {
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 3 / S.scale;
            ctx.strokeRect(S.hover.x * TILE + 1, S.hover.y * TILE + 1, TILE - 2, TILE - 2);
            ctx.strokeStyle = '#111';
            ctx.lineWidth = 1 / S.scale;
            ctx.strokeRect(S.hover.x * TILE + 1, S.hover.y * TILE + 1, TILE - 2, TILE - 2);
        }

        ctx.restore();

        ctx.strokeStyle = '#cfcfcf';
        ctx.lineWidth = 1;
        ctx.strokeRect(S.ox, S.oy, m.width * TILE * S.scale, m.height * TILE * S.scale);
    }

    /* ---------------- 绘制动作 ---------------- */

    function beginStroke() {
        S.stroke = { changes: [] };
        if (cb.onStrokeStart) cb.onStrokeStart();
    }

    function paintAt(cell, mode) {
        const m = S.map;
        if (!m || S.layer === 'events') return;
        const idx = cell.y * m.width + cell.x;
        const arr = m.layers[S.layer];
        if (!arr) return;
        const nv = mode === 'erase' ? -1 : S.brush;
        const old = arr[idx];
        if (old === nv) return;
        arr[idx] = nv;
        if (S.stroke) S.stroke.changes.push({ layer: S.layer, idx, old, nv });
        redraw();
        if (cb.onPaint) cb.onPaint(cell, mode);
    }

    function fillAt(cell) {
        const m = S.map;
        if (!m || S.layer === 'events') return;
        const arr = m.layers[S.layer];
        if (!arr) return;
        const target = arr[cell.y * m.width + cell.x];
        const nv = S.brush;
        if (target === nv) return;

        beginStroke();
        const w = m.width, h = m.height;
        const seen = new Uint8Array(w * h);
        const stack = [cell.y * w + cell.x];
        let guard = 0;
        while (stack.length && guard++ < 400000) {
            const i = stack.pop();
            if (seen[i]) continue;
            seen[i] = 1;
            if (arr[i] !== target) continue;
            arr[i] = nv;
            S.stroke.changes.push({ layer: S.layer, idx: i, old: target, nv });
            const x = i % w, y = (i - x) / w;
            if (x > 0) stack.push(i - 1);
            if (x < w - 1) stack.push(i + 1);
            if (y > 0) stack.push(i - w);
            if (y < h - 1) stack.push(i + w);
        }
        redraw();
        if (cb.onStrokeEnd) cb.onStrokeEnd(S.stroke ? S.stroke.changes.slice() : []);
        S.stroke = null;
    }

    function commitRect() {
        const m = S.map;
        const r = S.rectDrag;
        S.rectDrag = null;
        if (!m || !r) return;
        const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1);
        const y0 = Math.min(r.y0, r.y1), y1 = Math.max(r.y0, r.y1);
        beginStroke();
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) paintAt({ x, y }, 'brush');
        }
        redraw();
        if (cb.onStrokeEnd) cb.onStrokeEnd(S.stroke ? S.stroke.changes.slice() : []);
        S.stroke = null;
    }

    /* ---------------- 手势 ---------------- */

    function bind() {
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        canvas.addEventListener('pointerleave', (e) => {
            if (S.pointers.size === 0) { S.hover = null; redraw(); }
        });
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.offsetX, e.offsetY);
        }, { passive: false });
        canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    function pos(e) {
        const r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function canPaint() {
        return S.map && S.layer !== 'events' && S.tool !== 'pan';
    }

    function onDown(e) {
        if (!S.map) return;
        const p = pos(e);
        const cell = screenToCell(p.x, p.y);
        S.pointers.set(e.pointerId, p);
        if (canvas.setPointerCapture) {
            try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }

        if (S.pointers.size === 2) {
            const pts = [...S.pointers.values()];
            S.pinch = {
                dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
                scale: S.scale,
                mx: (pts[0].x + pts[1].x) / 2,
                my: (pts[0].y + pts[1].y) / 2
            };
            S.drag = null;
            S.tap = null;
            if (S.stroke) { S.stroke = null; }
            return;
        }

        S.tap = { x: p.x, y: p.y, at: Date.now(), moved: false };
        S.hover = cell;
        if (canPaint() && cell) {
            if (S.tool === 'rect') {
                S.rectDrag = { x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y };
                redraw();
                return;
            }
            if (S.tool === 'fill') {
                fillAt(cell);
                return;
            }
            beginStroke();
            paintAt(cell, S.tool === 'erase' ? 'erase' : 'brush');
            return;
        }

        S.drag = { x: p.x, y: p.y, ox: S.ox, oy: S.oy };
        redraw();
    }

    function onMove(e) {
        if (!S.pointers.has(e.pointerId)) return;
        const p = pos(e);
        S.pointers.set(e.pointerId, p);

        if (S.pinch && S.pointers.size >= 2) {
            const pts = [...S.pointers.values()];
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            if (S.pinch.dist > 10) {
                const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, S.pinch.scale * (dist / S.pinch.dist)));
                const k = next / S.scale;
                S.ox = S.pinch.mx - (S.pinch.mx - S.ox) * k;
                S.oy = S.pinch.my - (S.pinch.my - S.oy) * k;
                S.scale = next;
                redraw();
            }
            return;
        }

        if (S.tap) {
            if (Math.abs(p.x - S.tap.x) + Math.abs(p.y - S.tap.y) > 6) S.tap.moved = true;
        }

        const cell = screenToCell(p.x, p.y);
        S.hover = cell;

        if (S.rectDrag) {
            if (cell) { S.rectDrag.x1 = cell.x; S.rectDrag.y1 = cell.y; redraw(); }
            return;
        }

        if (S.stroke && cell) {
            paintAt(cell, S.tool === 'erase' ? 'erase' : 'brush');
            return;
        }

        if (S.drag) {
            S.ox = S.drag.ox + (p.x - S.drag.x);
            S.oy = S.drag.oy + (p.y - S.drag.y);
            redraw();
        }
    }

    function onUp(e) {
        const had = S.pointers.has(e.pointerId);
        S.pointers.delete(e.pointerId);
        if (S.pointers.size < 2) S.pinch = null;
        if (!had) return;

        if (S.pointers.size === 1) {
            const only = [...S.pointers.values()][0];
            S.drag = { x: only.x, y: only.y, ox: S.ox, oy: S.oy };
            S.stroke = null;
            return;
        }

        if (S.pointers.size === 0) {
            if (S.stroke) {
                const changes = S.stroke.changes;
                S.stroke = null;
                if (cb.onStrokeEnd && changes.length) cb.onStrokeEnd(changes);
            }
            if (S.rectDrag) { commitRect(); S.drag = null; S.tap = null; return; }

            const tap = S.tap;
            const wasDrag = S.drag;
            S.tap = null;
            S.drag = null;

            if (tap && !tap.moved && Date.now() - tap.at < 700) {
                const cell = screenToCell(tap.x, tap.y);
                if (cb.onTap) cb.onTap({ cell: cell, event: eventAt(cell) });
            } else if (wasDrag) {
                redraw();
            }
        }
    }

    window.MobileMap = {
        init, setMap, setSelected, setTileset, setFar,
        setLayer, setTool, setBrush, getBrush: () => S.brush, getTool: () => S.tool, getLayer: () => S.layer,
        screenToCell, cellToClient,
        fit, zoomBy, redraw, resize
    };
})();
