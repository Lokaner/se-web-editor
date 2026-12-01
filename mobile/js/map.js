/**
 * map.js —— 手机端地图画布：三层图块、远景、事件方块、拖动/双指缩放/点选
 * 依赖：Tileset（只读）、UI
 */
(function () {
    'use strict';

    const TILE = 32;
    const MIN_SCALE = 0.25;
    const MAX_SCALE = 2.5;

    let canvas = null;
    let ctx = null;
    let dpr = 1;
    let cb = null;

    const S = {
        map: null,
        ts: null,
        far: null,
        scale: 1,
        ox: 0,
        oy: 0,
        selId: null,
        pointers: new Map(),
        drag: null,
        pinch: null,
        tap: null
    };

    function init(node, opts) {
        canvas = node;
        cb = (opts && opts.onTap) || function () {};
        ctx = canvas.getContext('2d');
        bind();
        resize();
        window.addEventListener('resize', resize);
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
        fit();
    }

    function setSelected(id) {
        S.selId = id == null ? null : id;
        redraw();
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

    function eventAt(cell) {
        const m = S.map;
        if (!m || !cell) return null;
        for (const ev of m.events) {
            if (ev.x === cell.x && ev.y === cell.y) return ev;
        }
        return null;
    }

    function redraw() {
        if (!ctx || !canvas) return;
        const vw = canvas.clientWidth || 320;
        const vh = canvas.clientHeight || 400;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);
        ctx.fillStyle = '#f7f1dd';
        ctx.fillRect(0, 0, vw, vh);

        const m = S.map;
        if (!m) return;

        const mw = m.width * TILE * S.scale;
        const mh = m.height * TILE * S.scale;
        ctx.save();
        ctx.translate(S.ox, S.oy);
        ctx.scale(S.scale, S.scale);
        ctx.imageSmoothingEnabled = false;

        if (S.far && S.far.width) {
            try { ctx.drawImage(S.far, 0, 0, m.width * TILE, m.height * TILE); } catch (e) { /* ignore */ }
        } else {
            ctx.fillStyle = '#fbf6e6';
            ctx.fillRect(0, 0, m.width * TILE, m.height * TILE);
        }

        const ts = S.ts;
        if (ts && ts.img) {
            const cols = ts.cols;
            for (let l = 0; l < 3; l++) {
                const arr = m.layers[l];
                if (!arr) continue;
                for (let i = 0; i < arr.length; i++) {
                    const t = arr[i];
                    if (t < 0) continue;
                    const sx = (t % cols) * TILE;
                    const sy = Math.floor(t / cols) * TILE;
                    const dx = (i % m.width) * TILE;
                    const dy = Math.floor(i / m.width) * TILE;
                    ctx.drawImage(ts.img, sx, sy, TILE, TILE, dx, dy, TILE, TILE);
                }
            }
        }

        // 网格（放大时才画，避免糊成一片）
        if (S.scale >= 0.8) {
            ctx.strokeStyle = 'rgba(169, 123, 0, 0.10)';
            ctx.lineWidth = 1 / S.scale;
            for (let x = 0; x <= m.width; x++) {
                ctx.beginPath();
                ctx.moveTo(x * TILE, 0);
                ctx.lineTo(x * TILE, m.height * TILE);
                ctx.stroke();
            }
            for (let y = 0; y <= m.height; y++) {
                ctx.beginPath();
                ctx.moveTo(0, y * TILE);
                ctx.lineTo(m.width * TILE, y * TILE);
                ctx.stroke();
            }
        }

        // 事件方块
        for (const ev of m.events) {
            const size = S.scale < 0.6 ? 20 : 26;
            const dx = ev.x * TILE + (TILE - size) / 2;
            const dy = ev.y * TILE + (TILE - size) / 2;
            ctx.fillStyle = 'rgba(255, 213, 74, 0.92)';
            ctx.fillRect(dx, dy, size, size);
            ctx.strokeStyle = '#a97b00';
            ctx.lineWidth = 1.5 / S.scale;
            ctx.strokeRect(dx, dy, size, size);
            if (S.scale >= 0.55) {
                ctx.fillStyle = '#3a2f00';
                ctx.font = '11px system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(String(ev.id), dx + size / 2, dy + size / 2 + 0.5);
            }
            if (ev.id === S.selId) {
                ctx.strokeStyle = '#c0442f';
                ctx.lineWidth = 2.5 / S.scale;
                ctx.strokeRect(dx - 3, dy - 3, size + 6, size + 6);
            }
        }

        ctx.restore();

        ctx.strokeStyle = '#ecdcaa';
        ctx.lineWidth = 1;
        ctx.strokeRect(S.ox, S.oy, mw, mh);
    }

    function bind() {
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.offsetX, e.offsetY);
        }, { passive: false });
    }

    function pos(e) {
        const r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function onDown(e) {
        if (!S.map) return;
        const p = pos(e);
        S.pointers.set(e.pointerId, p);
        if (S.pointers.size === 1) {
            S.tap = { x: p.x, y: p.y, at: Date.now(), moved: false };
            S.drag = { x: p.x, y: p.y, ox: S.ox, oy: S.oy };
        } else if (S.pointers.size === 2) {
            const pts = [...S.pointers.values()];
            S.pinch = {
                dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
                scale: S.scale,
                mx: (pts[0].x + pts[1].x) / 2,
                my: (pts[0].y + pts[1].y) / 2
            };
            S.drag = null;
        }
        if (canvas.setPointerCapture) {
            try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }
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
                if (S.tap) S.tap.moved = true;
                redraw();
            }
            return;
        }

        if (S.drag) {
            const dx = p.x - S.drag.x;
            const dy = p.y - S.drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 6 && S.tap) S.tap.moved = true;
            S.ox = S.drag.ox + dx;
            S.oy = S.drag.oy + dy;
            redraw();
        }
    }

    function onUp(e) {
        const had = S.pointers.has(e.pointerId);
        S.pointers.delete(e.pointerId);
        if (S.pointers.size < 2) S.pinch = null;
        if (S.pointers.size === 1) {
            const only = [...S.pointers.values()][0];
            S.drag = { x: only.x, y: only.y, ox: S.ox, oy: S.oy };
        }
        if (!had) return;
        if (S.pointers.size === 0) {
            const tap = S.tap;
            S.tap = null;
            S.drag = null;
            if (tap && !tap.moved && Date.now() - tap.at < 600) {
                const cell = screenToCell(tap.x, tap.y);
                cb({ cell: cell, event: eventAt(cell) });
            }
        }
    }

    window.MobileMap = {
        init: init, setMap: setMap, setSelected: setSelected,
        fit: fit, zoomBy: zoomBy, redraw: redraw, resize: resize
    };
})();
