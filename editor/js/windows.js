/**
 * windows.js — 把右侧固定面板改成可拖动浮窗
 *
 * 每个 .pane 变成一个浮窗：
 *   - 点底部标签打开 / 聚焦；再点一次关闭
 *   - 按住标题栏拖动；右下角可缩放（CSS resize）
 *   - 标题栏「—」最小化（只留标题），「×」关闭
 *   - 位置和大小记在 localStorage
 *
 * 暴露：window.Windows
 *   init({ onShow })
 *   open(key) / close(key) / toggle(key) / focus(key) / isOpen(key) / closeAll()
 */
(function() {
    'use strict';

    const TITLES = {
        map: '地图',
        info: '地图信息',
        event: '事件',
        cmd: '指令',
        db: '数据库',
        tile: '图块'
    };

    const DEFAULT_GEO = {
        map: { x: 20, y: 16, w: 320, h: 480 },
        info: { x: 20, y: 40, w: 320, h: 460 },
        event: { x: 360, y: 16, w: 390, h: 600 },
        cmd: { x: 760, y: 16, w: 380, h: 600 },
        db: { x: 140, y: 56, w: 800, h: 620 },
        tile: { x: 20, y: 44, w: 340, h: 540 }
    };

    let layer = null;
    let opts = {};
    let zTop = 30;
    let panes = {};

    const geoKey = (key) => 'seweb:win:geo:' + key;

    function readGeo(key) {
        try {
            const raw = localStorage.getItem(geoKey(key));
            if (!raw) return null;
            const g = JSON.parse(raw);
            if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.w)) return null;
            return g;
        } catch (e) {
            return null;
        }
    }

    function writeGeo(key, g) {
        try {
            localStorage.setItem(geoKey(key), JSON.stringify(g));
        } catch (e) { /* 隐私模式下写不了就算了 */ }
    }

    /** 把窗口限制在可视区域内，并保证标题栏可见 */
    function clampToLayer(g) {
        const W = layer.clientWidth || window.innerWidth;
        const H = layer.clientHeight || window.innerHeight;
        const minVisible = 120;
        const w = Math.max(240, Math.min(g.w, W - 16));
        const h = Math.max(160, Math.min(g.h, H - 16));
        const x = Math.max(-(w - minVisible), Math.min(g.x, W - minVisible));
        const y = Math.max(0, Math.min(g.y, H - 40));
        return { x, y, w, h };
    }

    function applyGeo(el, g) {
        const c = clampToLayer(g);
        el.style.left = c.x + 'px';
        el.style.top = c.y + 'px';
        el.style.width = c.w + 'px';
        el.style.height = c.h + 'px';
    }

    function currentGeo(el) {
        return {
            x: parseFloat(el.style.left) || 0,
            y: parseFloat(el.style.top) || 0,
            w: parseFloat(el.style.width) || el.offsetWidth || 320,
            h: parseFloat(el.style.height) || el.offsetHeight || 400
        };
    }

    function buildHead(key, el) {
        const head = document.createElement('div');
        head.className = 'win-head';

        const title = document.createElement('span');
        title.className = 'win-title';
        title.textContent = TITLES[key] || key;
        head.appendChild(title);

        const min = document.createElement('button');
        min.className = 'win-btn';
        min.type = 'button';
        min.title = '最小化 / 展开';
        min.textContent = '—';
        min.addEventListener('click', (e) => {
            e.stopPropagation();
            el.classList.toggle('min');
            writeGeo(key, currentGeo(el));
        });
        head.appendChild(min);

        const close = document.createElement('button');
        close.className = 'win-btn';
        close.type = 'button';
        close.title = '关闭';
        close.textContent = '×';
        close.addEventListener('click', (e) => {
            e.stopPropagation();
            closeWin(key);
        });
        head.appendChild(close);

        // 标题栏必须在最前面（pane 里原本已经有内容）
        if (el.firstChild) el.insertBefore(head, el.firstChild);
        else el.appendChild(head);
        return head;
    }

    function bindDrag(key, el, head) {
        let dragging = null;

        head.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            if (e.target.closest('.win-btn')) return;
            focus(key);
            dragging = {
                id: e.pointerId,
                sx: e.clientX,
                sy: e.clientY,
                ox: parseFloat(el.style.left) || 0,
                oy: parseFloat(el.style.top) || 0
            };
            el.classList.add('dragging');
            try { head.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            e.preventDefault();
        });

        head.addEventListener('pointermove', (e) => {
            if (!dragging || e.pointerId !== dragging.id) return;
            const g = currentGeo(el);
            g.x = dragging.ox + (e.clientX - dragging.sx);
            g.y = dragging.oy + (e.clientY - dragging.sy);
            applyGeo(el, g);
        });

        const end = (e) => {
            if (!dragging || (e && e.pointerId !== dragging.id)) return;
            dragging = null;
            el.classList.remove('dragging');
            writeGeo(key, currentGeo(el));
        };
        head.addEventListener('pointerup', end);
        head.addEventListener('pointercancel', end);
        head.addEventListener('lostpointercapture', end);

        // 双击标题栏：在「默认大小」和「当前大小」之间切换
        head.addEventListener('dblclick', (e) => {
            if (e.target.closest('.win-btn')) return;
            el.classList.toggle('max');
            if (el.classList.contains('max')) applyGeo(el, { x: 12, y: 12, w: layer.clientWidth - 24, h: layer.clientHeight - 24 });
            else applyGeo(el, readGeo(key) || DEFAULT_GEO[key] || { x: 40, y: 40, w: 340, h: 460 });
            writeGeo(key, currentGeo(el));
        });
    }

    function setTabState(key, state) {
        for (const btn of document.querySelectorAll('#tabs .tab')) {
            if (btn.dataset.tab !== key) continue;
            btn.classList.toggle('open', state === 'open' || state === 'focused');
            btn.classList.toggle('active', state === 'focused');
        }
    }

    function refreshTabs() {
        let focused = null;
        for (const [key, rec] of Object.entries(panes)) {
            if (rec.el.classList.contains('hidden')) setTabState(key, 'closed');
            else if (rec.z >= zTop - 0.5) { focused = key; setTabState(key, 'focused'); }
            else setTabState(key, 'open');
        }
        // 如果焦点窗口被关掉了，把最上面的窗口标成 active
        if (!focused) {
            let best = null;
            for (const [key, rec] of Object.entries(panes)) {
                if (rec.el.classList.contains('hidden')) continue;
                if (!best || rec.z > best.z) best = rec;
            }
            if (best) setTabState(best.key, 'focused');
        }
    }

    function focus(key) {
        const rec = panes[key];
        if (!rec) return;
        rec.z = ++zTop;
        rec.el.style.zIndex = String(rec.z);
        refreshTabs();
    }

    function open(key) {
        const rec = panes[key];
        if (!rec) return;
        const el = rec.el;
        if (el.classList.contains('hidden')) {
            el.classList.remove('hidden');
            el.classList.remove('min');
            applyGeo(el, readGeo(key) || DEFAULT_GEO[key] || { x: 40, y: 40, w: 340, h: 460 });
        }
        focus(key);
        if (typeof opts.onShow === 'function') opts.onShow(key);
    }

    function closeWin(key) {
        const rec = panes[key];
        if (!rec) return;
        writeGeo(key, currentGeo(rec.el));
        rec.el.classList.add('hidden');
        rec.el.classList.remove('max');
        refreshTabs();
        if (typeof opts.onHide === 'function') opts.onHide(key);
    }

    function toggle(key) {
        const rec = panes[key];
        if (!rec) return;
        if (rec.el.classList.contains('hidden')) {
            open(key);
            return;
        }
        // 已经聚焦 → 收起；只是被别的窗口盖住 → 提到最前
        if (rec.z === zTop) closeWin(key);
        else focus(key);
    }

    function closeAll() {
        for (const key of Object.keys(panes)) closeWin(key);
    }

    function isOpen(key) {
        const rec = panes[key];
        return !!rec && !rec.el.classList.contains('hidden');
    }

    function init(o) {
        opts = o || {};
        layer = document.getElementById('floatLayer');
        if (!layer) {
            console.warn('[Windows] 找不到 #floatLayer');
            return;
        }

        panes = {};
        for (const el of layer.querySelectorAll('.pane')) {
            const key = el.dataset.pane;
            el.classList.add('win');
            el.classList.add('hidden');
            const head = buildHead(key, el);
            bindDrag(key, el, head);
            panes[key] = { key, el, z: 0 };
        }

        for (const btn of document.querySelectorAll('#tabs .tab')) {
            btn.addEventListener('click', () => toggle(btn.dataset.tab));
        }

        window.addEventListener('resize', () => {
            for (const [key, rec] of Object.entries(panes)) {
                if (rec.el.classList.contains('hidden')) continue;
                applyGeo(rec.el, currentGeo(rec.el));
            }
        });

        // 打开第一个面板（地图），其余收起
        if (panes.map) open('map');
    }

    window.Windows = { init, open, close: closeWin, toggle, focus, isOpen, closeAll };
})();
