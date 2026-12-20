/**
 * icons.js — 编辑器所有 SVG 图标的集中定义（来自 Tabler Icons https://tabler.io/icons ，MIT）
 * 要改图标：只改下面 ICONS 里的 path/图形内容即可。
 * 用法：
 *   window.SeIcons.svg('brush')                  → 24×24 线性 SVG 字符串（默认 stroke=currentColor）
 *   window.SeIcons.svg('arrow-down', 22)         → 指定尺寸
 *   <span data-icon="brush"></span>              → 页面加载时自动填入对应 SVG
 *   CSS 变量 --icon-chevron                       → 下拉箭头（由 chevron-down 自动生成）
 */
(function() {
    const ICONS = {
        /* ---------- 地图工具栏 ---------- */
        'brush': '<path d="M4 20L4 16L17 3L21 7L8 20L4 20"/><path d="M4.5 15.5L8.5 19.5"/><path d="M15 5L19 9"/>',
        'eraser': '<path d="M19 20h-10.5l-4.21 -4.3a1 1 0 0 1 0 -1.41l10 -10a1 1 0 0 1 1.41 0l5 5a1 1 0 0 1 0 1.41l-9.2 9.3"/><path d="M18 13.3l-6.3 -6.3"/>',
        'square': '<path d="M3 5a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14"/>',
        'bucket-droplet': '<path d="M5 16l1.465 1.638a2 2 0 1 1 -3.015 .099l1.55 -1.737"/><path d="M13.737 9.737c2.299 -2.3 3.23 -5.095 2.081 -6.245c-1.15 -1.15 -3.945 -.217 -6.244 2.082c-2.3 2.299 -3.231 5.095 -2.082 6.244c1.15 1.15 3.946 .218 6.245 -2.081"/><path d="M7.492 11.818c.362 .362 .768 .676 1.208 .934l6.895 4.047c1.078 .557 2.255 -.075 3.692 -1.512c1.437 -1.437 2.07 -2.614 1.512 -3.692c-.372 -.718 -1.72 -3.017 -4.047 -6.895a6.015 6.015 0 0 0 -.934 -1.208"/>',
        'arrows-move': '<path d="M18 9l3 3l-3 3"/><path d="M15 12h6"/><path d="M6 9l-3 3l3 3"/><path d="M3 12h6"/><path d="M9 18l3 3l3 -3"/><path d="M12 15v6"/><path d="M15 6l-3 -3l-3 3"/><path d="M12 3v6"/>',

        /* ---------- 下拉箭头 ---------- */
        'chevron-down': '<path d="M6 9l6 6l6 -6"/>',

        /* ---------- 移动调色板：走向 / 转向 ---------- */
        'arrow-down': '<circle cx="12" cy="7.6" r="3.3" fill="currentColor"/><path d="M9.8 13.1l2.2 4.4l2.2 -4.4"/>',
        'arrow-left': '<circle cx="16.4" cy="12" r="3.3" fill="currentColor"/><path d="M10.9 9.8l-4.4 2.2l4.4 2.2"/>',
        'arrow-right': '<circle cx="7.6" cy="12" r="3.3" fill="currentColor"/><path d="M13.1 9.8l4.4 2.2l-4.4 2.2"/>',
        'arrow-up': '<circle cx="12" cy="16.4" r="3.3" fill="currentColor"/><path d="M9.8 10.9l2.2 -4.4l2.2 4.4"/>',
        'arrow-badge-down': '<circle cx="12" cy="7.6" r="3.3" fill="currentColor"/><path d="M15.1 15.1a4.4 4.4 0 0 1 -6.23 0"/>',
        'arrow-badge-left': '<circle cx="16.4" cy="12" r="3.3" fill="currentColor"/><path d="M8.89 15.11a4.4 4.4 0 0 1 0 -6.23"/>',
        'arrow-badge-right': '<circle cx="7.6" cy="12" r="3.3" fill="currentColor"/><path d="M15.11 8.89a4.4 4.4 0 0 1 0 6.23"/>',
        'arrow-badge-up': '<circle cx="12" cy="16.4" r="3.3" fill="currentColor"/><path d="M8.89 8.89a4.4 4.4 0 0 1 6.23 0"/>',

        /* ---------- 移动调色板：动作 ---------- */
        'arrow-sharp-turn-left': '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 5A7 7 0 0 0 5 12"/><path d="M5 12l-2 -2M5 12l2 -2"/>',
        'arrow-sharp-turn-right': '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 5A7 7 0 0 1 19 12"/><path d="M19 12l-2 -2M19 12l2 -2"/>',
        'rotate-2': '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 5A7 7 0 0 1 12 19"/><path d="M12 19l2 -2M12 19l2 2"/>',
        'dice-5': '<circle cx="12" cy="12" r="3" fill="currentColor"/><circle cx="12" cy="12" r="7" fill="none"/><path d="M12 5l-2 -2M12 5l-2 2"/><path d="M12 19l2 -2M12 19l2 2"/>',
        // 靠近主角：圆 - 右箭头 - S
        'circle-arrow-right-s': '<circle cx="4" cy="12" r="2.5" fill="currentColor"/><path d="M9 11l2.5 1l-2.5 1"/><path d="M20 8H17A2 2 0 0 0 17 12H19A2 2 0 0 1 19 16H16"/>',
        // 远离主角：左箭头 - 圆 - S
        'arrow-left-circle-s': '<path d="M4 11l-2.5 1l2.5 1"/><circle cx="9" cy="12" r="2.5" fill="currentColor"/><path d="M20 8H17A2 2 0 0 0 17 12H19A2 2 0 0 1 19 16H16"/>',
        // 面向主角：圆 - 右圆弧 - S
        'circle-arc-right-s': '<circle cx="4" cy="12" r="2.5" fill="currentColor"/><path d="M9 10.23a2.5 2.5 0 0 1 0 3.54"/><path d="M20 8H17A2 2 0 0 0 17 12H19A2 2 0 0 1 19 16H16"/>',
        // 背向主角：左圆弧 - 圆 - S
        'arc-left-circle-s': '<path d="M4 13.77a2.5 2.5 0 0 1 0 -3.54"/><circle cx="9" cy="12" r="2.5" fill="currentColor"/><path d="M20 8H17A2 2 0 0 0 17 12H19A2 2 0 0 1 19 16H16"/>',
        'chevrons-up': '<path d="M7 11l5 -5l5 5"/><path d="M7 17l5 -5l5 5"/>',
        'chevrons-down': '<path d="M7 7l5 5l5 -5"/><path d="M7 13l5 5l5 -5"/>',
        'run': '<path d="M11.007 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M4 17l5 1l.75 -1.5"/><path d="M15 21v-4l-4 -3l1 -6"/><path d="M7 12v-3l5 -1l3 3l3 1"/>',

        /* ---------- 移动调色板：速度 / 频率 / 坐标 ---------- */
        'gauge': '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M13.41 10.59l2.59 -2.59"/><path d="M7 12a5 5 0 0 1 5 -5"/>',
        'activity': '<path d="M3 12h4l3 8l4 -16l3 8h4"/>',
        'arrow-bounce': '<path d="M10 18h4"/><path d="M3 8a9 9 0 0 1 9 9v1l1.428 -4.285a12 12 0 0 1 6.018 -6.938l.554 -.277"/><path d="M15 6h5v5"/>',
        'map-pin': '<path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0"/>',
        'cliff-jumping': '<path d="M10.5 18l2.5 2l2 -2"/><path d="M18 21l3 -3l-4 -2l-2 -5"/><path d="M9 8l3 3l3 1l4 -2l3 -2"/><path d="M3 21v-1l2 -3l.5 -2.5l1.5 -2.5l-1 -5l1 -3l-1 -1l-2 .5l-2 -.5"/><path d="M13.007 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/>',
        'hourglass': '<path d="M6.5 7h11"/><path d="M6.5 17h11"/><path d="M6 20v-2a6 6 0 1 1 12 0v2a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1"/><path d="M6 4v2a6 6 0 1 0 12 0v-2a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1"/>'
    };

    function svg(name, size) {
        const body = ICONS[name];
        if (!body) return '';
        const s = size || 24;
        return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor"' +
            ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            body + '</svg>';
    }

    function applyIcons(root) {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        const nodes = (root || document).querySelectorAll('[data-icon]');
        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            const name = el.getAttribute('data-icon');
            if (name && ICONS[name]) el.innerHTML = svg(name);
        }
    }

    function applyCssIcons() {
        if (typeof document === 'undefined' || !document.documentElement || !document.documentElement.style) return;
        const body = ICONS['chevron-down'];
        if (!body) return;
        const raw =
            '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"' +
            ' stroke="#555" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
        document.documentElement.style.setProperty('--icon-chevron', 'url("data:image/svg+xml,' +
            encodeURIComponent(raw) + '")');
    }

    window.SeIcons = {
        icons: ICONS,
        get: function(name) {
            return ICONS[name] || '';
        },
        names: function() {
            return Object.keys(ICONS);
        },
        svg: svg,
        apply: applyIcons,
        applyCss: applyCssIcons
    };

    applyIcons();
    applyCssIcons();
})();
