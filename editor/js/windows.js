/**
 * windows.js — 面板停靠管理（左栏 / 地图 / 右栏 三栏布局）
 *
 * 结构（index.html）：
 *   aside#sideLeft  > .side-body > (.side-head > #tabsLeft,  #hostLeft  > .pane) + #railLeft
 *   .gutter[data-gutter=left]
 *   #stage                                   ← 地图，占满剩余空间
 *   .gutter[data-gutter=right]
 *   aside#sideRight > #railRight + .side-body > (.side-head > #tabsRight, #hostRight > .pane)
 *
 * 规则：
 *   - 每个面板（.pane[data-pane]）属于且只属于一栏：assign[key] = 'left' | 'right'。
 *   - 每栏顶部标签条列出全部面板：点别栏的面板＝把它搬到本栏（替换本栏当前面板）；
 *     点本栏正在显示的面板＝收起；点折叠状态的栏标签＝展开。
 *   - 侧栏可折叠（点 rail 竖条），可拖动 gutter 调宽度、双击 gutter 恢复默认宽度。
 *   - 布局状态存 localStorage，键 seweb:dock:v1。
 *   - 对外保持旧浮窗 API：open / close / toggle / focus / isOpen / closeAll。
 */
(function () {
    'use strict';

    var KEYS = ['map', 'info', 'event', 'cmd', 'tile', 'db'];
    var TITLES = { map: '地图', info: '信息', event: '事件', cmd: '指令', db: '数据库', tile: '图块' };
    var SIDES = ['left', 'right'];
    var DEFAULT_ASSIGN = { map: 'left', info: 'right', event: 'right', cmd: 'right', tile: 'right', db: 'right' };
    var DEFAULT_SHOWN = { left: 'map', right: 'event' };
    var DEFAULT_WIDTH = { left: 288, right: 340 };
    var MIN_WIDTH = 210;
    var MAX_WIDTH = 560;
    var COLLAPSED_WIDTH = 30;
    var COMPACT_MAX = 900;
    var STAGE_MIN = 320;
    var STORE_KEY = 'seweb:dock:v1';

    var st = null;      // 布局状态
    var opts = {};      // { onShow(key), onHide(key) }
    var dom = null;     // 侧栏节点
    var panes = {};     // key -> .pane 元素
    var dragging = null;

    /* ---------------- 小工具 ---------------- */

    function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

    function defaultState() {
        return {
            assign: Object.assign({}, DEFAULT_ASSIGN),
            shown: Object.assign({}, DEFAULT_SHOWN),
            collapsed: { left: false, right: false },
            width: Object.assign({}, DEFAULT_WIDTH)
        };
    }

    function loadState() {
        var s = defaultState();
        var raw = null;
        try { raw = localStorage.getItem(STORE_KEY); } catch (e) { }
        if (!raw) return s;
        var saved;
        try { saved = JSON.parse(raw); } catch (e) { return s; }
        if (!saved || typeof saved !== 'object') return s;

        if (saved.assign) {
            KEYS.forEach(function (k) {
                if (saved.assign[k] === 'left' || saved.assign[k] === 'right') s.assign[k] = saved.assign[k];
            });
        }
        if (saved.width) {
            SIDES.forEach(function (side) {
                var w = Number(saved.width[side]);
                if (isFinite(w) && w > 0) s.width[side] = clamp(Math.round(w), MIN_WIDTH, MAX_WIDTH);
            });
        }
        if (saved.collapsed) {
            SIDES.forEach(function (side) { s.collapsed[side] = !!saved.collapsed[side]; });
        }
        if (saved.shown) {
            // 存档里显示在哪一栏，就认定它属于哪一栏；同一面板不能同时出现在两栏
            var used = {};
            SIDES.forEach(function (side) {
                var k = saved.shown[side];
                if (KEYS.indexOf(k) < 0 || used[k]) { s.shown[side] = null; return; }
                used[k] = true;
                s.shown[side] = k;
                s.assign[k] = side;
            });
        }
        return s;
    }

    function saveState() {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch (e) { }
    }

    function sideShowing(k) {
        for (var i = 0; i < SIDES.length; i++) if (st.shown[SIDES[i]] === k) return SIDES[i];
        return null;
    }

    /** 给地图留出最小宽度；窄屏时两栏是盖在地图上的抽屉，不用给地图让位 */
    function maxWidthFor(side) {
        var iw = window.innerWidth || 1440;
        if (iw < COMPACT_MAX) return clamp(iw - 120, MIN_WIDTH, MAX_WIDTH);
        var other = side === 'left' ? 'right' : 'left';
        var otherW = st.collapsed[other] ? COLLAPSED_WIDTH : st.width[other];
        var avail = iw - otherW - STAGE_MIN - 24;
        return clamp(avail, MIN_WIDTH, MAX_WIDTH);
    }

    function iconFor(side, collapsed) {
        if (side === 'left') return collapsed ? '›' : '‹';
        return collapsed ? '‹' : '›';
    }

    /* ---------------- 渲染 ---------------- */

    function buildTabs(side) {
        var box = dom.tabs[side];
        if (!box) return;
        box.innerHTML = '';
        KEYS.forEach(function (k) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'side-tab';
            b.setAttribute('data-key', k);
            b.textContent = TITLES[k];
            b.title = TITLES[k] + '：点击放到' + (side === 'left' ? '左栏' : '右栏') + '，再点一次收起';
            b.addEventListener('click', function () { pick(side, k); });
            box.appendChild(b);
        });
    }

    function syncTabs(side) {
        var box = dom.tabs[side];
        if (!box) return;
        var cur = st.shown[side];
        for (var i = 0; i < box.children.length; i++) {
            var b = box.children[i];
            b.classList.toggle('active', b.getAttribute('data-key') === cur);
        }
    }

    function sync() {
        SIDES.forEach(function (side) {
            var el = dom.side[side];
            if (!el) return;
            var cur = st.shown[side];
            var collapsed = !!st.collapsed[side];
            el.classList.toggle('collapsed', collapsed);
            /* 记住的是作者想要的宽度，窗口不够宽时只在显示上退让，不会把宽度改小存盘 */
            var shownW = collapsed ? COLLAPSED_WIDTH : Math.min(st.width[side], maxWidthFor(side));
            el.style.width = shownW + 'px';
            el.setAttribute('data-active', cur || '');
            if (dom.empty[side]) dom.empty[side].classList.toggle('hidden', !!cur);
            syncTabs(side);

            if (dom.railText[side]) dom.railText[side].textContent = cur ? TITLES[cur] : '面板';
            var rail = dom.rail[side];
            if (rail) {
                var icon = rail.querySelector ? rail.querySelector('.rail-icon') : null;
                if (icon) icon.textContent = iconFor(side, collapsed);
                rail.classList.toggle('collapsed', collapsed);
                rail.title = (collapsed ? '展开' : '收起') + (side === 'left' ? '左栏' : '右栏') +
                    (cur ? ' · ' + TITLES[cur] : '');
            }
        });
    }

    /* ---------------- 面板进出栏 ---------------- */

    function attach(k, side) {
        var el = panes[k];
        if (!el) return;
        var host = dom.host[side];
        if (host && el.parentNode !== host) host.appendChild(el);
        el.classList.remove('hidden');
    }

    function hidePane(k) {
        var el = panes[k];
        if (el) el.classList.add('hidden');
    }

    /** 在某一栏显示面板（替换该栏原面板），并展开该栏 */
    function showIn(k, side) {
        var prev = st.shown[side];
        if (prev && prev !== k) hidePane(prev);
        attach(k, side);
        st.shown[side] = k;
        st.assign[k] = side;
        st.collapsed[side] = false;
        sync();
    }

    /* ---------------- 对外 API ---------------- */

    function open(k) {
        if (!st || !panes[k]) return;
        var side = st.assign[k] === 'left' || st.assign[k] === 'right' ? st.assign[k] : DEFAULT_ASSIGN[k];
        var other = side === 'left' ? 'right' : 'left';
        if (st.shown[other] === k) { hidePane(k); st.shown[other] = null; }
        showIn(k, side);
        saveState();
        if (opts.onShow) opts.onShow(k);
    }

    function close(k) {
        var side = sideShowing(k);
        if (!side) return;
        hidePane(k);
        st.shown[side] = null;
        sync();
        saveState();
        if (opts.onHide) opts.onHide(k);
    }

    function toggle(k) {
        if (sideShowing(k)) close(k);
        else open(k);
    }

    function isOpen(k) {
        return !!st && !!sideShowing(k);
    }

    function closeAll() {
        SIDES.forEach(function (side) {
            var k = st.shown[side];
            if (!k) return;
            hidePane(k);
            st.shown[side] = null;
        });
        sync();
        saveState();
    }

    /** 点标签：本栏已显示的收起；别栏显示的搬过来；折叠的栏展开 */
    function pick(side, k) {
        if (!panes[k]) return;
        if (st.shown[side] === k) { close(k); return; }
        var other = side === 'left' ? 'right' : 'left';
        if (st.shown[other] === k) { hidePane(k); st.shown[other] = null; }
        showIn(k, side);
        saveState();
        if (opts.onShow) opts.onShow(k);
    }

    function toggleCollapse(side) {
        st.collapsed[side] = !st.collapsed[side];
        sync();
        saveState();
    }

    /* ---------------- 侧栏宽度 ---------------- */

    function bindGutter(side) {
        var g = dom.gutter[side];
        if (!g) return;

        g.addEventListener('pointerdown', function (e) {
            if (e.button !== 0 || st.collapsed[side]) return;
            if (e.preventDefault) e.preventDefault();

            var dir = side === 'left' ? 1 : -1;
            var startX = e.clientX;
            var startW = st.width[side];
            dragging = { side: side, id: e.pointerId };

            g.classList.add('active');
            if (document.body) document.body.classList.add('resizing');
            try { if (g.setPointerCapture) g.setPointerCapture(e.pointerId); } catch (err) { }

            function onMove(ev) {
                var w = clamp(Math.round(startW + dir * (ev.clientX - startX)), MIN_WIDTH, maxWidthFor(side));
                if (w === st.width[side]) return;
                st.width[side] = w;
                sync();
            }

            function onUp() {
                dragging = null;
                g.classList.remove('active');
                if (document.body) document.body.classList.remove('resizing');
                g.removeEventListener('pointermove', onMove);
                g.removeEventListener('pointerup', onUp);
                g.removeEventListener('pointercancel', onUp);
                saveState();
            }

            g.addEventListener('pointermove', onMove);
            g.addEventListener('pointerup', onUp);
            g.addEventListener('pointercancel', onUp);
        });

        g.addEventListener('dblclick', function () {
            st.width[side] = DEFAULT_WIDTH[side];
            sync();
            saveState();
        });
    }

    /* ---------------- 启动 ---------------- */

    function onResize() {
        if (!st) return;
        sync();
    }

    function init(o) {
        opts = o || {};
        st = loadState();
        dom = { side: {}, host: {}, tabs: {}, rail: {}, railText: {}, empty: {}, gutter: {} };

        var missing = [];
        SIDES.forEach(function (side) {
            var cap = side === 'left' ? 'Left' : 'Right';
            dom.side[side] = document.getElementById('side' + cap);
            dom.host[side] = document.getElementById('host' + cap);
            dom.tabs[side] = document.getElementById('tabs' + cap);
            dom.rail[side] = document.getElementById('rail' + cap);
            dom.railText[side] = document.getElementById('railText' + cap);
            dom.empty[side] = document.getElementById('empty' + cap);
            dom.gutter[side] = document.querySelector('.gutter[data-gutter="' + side + '"]');
            if (!dom.side[side] || !dom.host[side] || !dom.tabs[side]) missing.push(side);
        });
        if (missing.length) {
            console.warn('[windows] 缺少侧栏节点：' + missing.join(','));
            return;
        }

        panes = {};
        SIDES.forEach(function (side) {
            var list = dom.host[side].querySelectorAll('.pane');
            for (var i = 0; i < list.length; i++) {
                var k = list[i].getAttribute('data-pane');
                if (KEYS.indexOf(k) >= 0) panes[k] = list[i];
            }
        });
        KEYS.forEach(function (k) {
            if (!panes[k]) { console.warn('[windows] 缺少面板：' + k); return; }
            panes[k].classList.add('hidden');
        });

        buildTabs('left');
        buildTabs('right');

        // 窄屏（如手机）默认收起两栏，把整块地方留给地图
        if ((window.innerWidth || 1440) < COMPACT_MAX) {
            st.collapsed.left = true;
            st.collapsed.right = true;
        }

        SIDES.forEach(function (side) {
            var k = st.shown[side];
            if (!k || !panes[k]) { st.shown[side] = null; return; }
            attach(k, side);          // 恢复位置，不触发 onShow
        });

        SIDES.forEach(bindGutter);
        SIDES.forEach(function (side) {
            if (!dom.rail[side]) return;
            dom.rail[side].addEventListener('click', function () { toggleCollapse(side); });
        });

        window.addEventListener('resize', onResize);
        sync();
    }

    window.Windows = {
        init: init,
        open: open,
        close: close,
        toggle: toggle,
        focus: open,
        isOpen: isOpen,
        closeAll: closeAll,
        sideOf: sideShowing
    };
})();
