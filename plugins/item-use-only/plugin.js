/**
 * 物品仅使用插件
 *
 * 默认让物品页的操作菜单只保留「使用」，隐藏内建的「移动」「丢弃」；
 * 两个项都可以在插件的 manifest.config 中分别开关（工作区插件管理界面里可视化配置）。
 * 过滤后只剩一个操作时，物品页按 A 会直接执行该操作，不会弹出二次确认菜单。
 * 用于还原原版 SE 编辑器里物品只能使用（且按 A 直接使用）的效果。
 *
 * 加载方式：在 editor/index.html、mobile/index.html 的 SePlugin.js 之后引入本文件；
 * 移除对应 <script> 即可关闭插件（恢复 使用/移动/丢弃 三个选项）。
 */
(function (root) {
    'use strict';

    var P = root.SePlugin;
    if (!P || typeof P.createApi !== 'function') return;
    if (typeof P.ui.filterItemActions !== 'function' || typeof P.ui.registerItemActionFilter !== 'function') {
        console.warn('[物品仅使用] 当前宿主的 SePlugin 版本不支持物品操作过滤，已跳过');
        return;
    }

    var api = P.createApi('item-use-only');
    var handles = [];
    var config = { disableMove: true, disableDiscard: true };
    if (api.config && typeof api.config.get === 'function') {
        var saved = api.config.get();
        if (saved && typeof saved === 'object') config = Object.assign(config, saved);
    }

    handles.push(api.ui.registerItemActionFilter(function (actions) {
        var out = [];
        for (var i = 0; i < actions.length; i++) {
            var a = actions[i];
            if (!a) continue;
            if (a.action === 'move' && config.disableMove !== false) continue;
            if (a.action === 'discard' && config.disableDiscard !== false) continue;
            out.push(a);
        }
        return out.length ? out : actions;
    }));

    handles.push(api.events.on('config:change', function (payload) {
        var cfg = payload && payload.config;
        if (cfg && typeof cfg === 'object') {
            config = Object.assign({ disableMove: true, disableDiscard: true }, cfg);
        }
    }));

    api.events.on('dispose', function () {
        while (handles.length) {
            try { handles.pop()(); } catch (e) { /* ignore */ }
        }
    });
})(typeof window !== 'undefined' ? window : globalThis);
