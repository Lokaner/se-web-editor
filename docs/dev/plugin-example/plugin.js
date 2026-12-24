/**
 * 示例插件：演示 SePlugin 预留接口的最小用法。
 *
 * 手工加载：在 editor/index.html 里 SePlugin.js 之后、app.js 之前加一行
 *   <script src="../docs/dev/plugin-example/plugin.js"></script>
 *
 * 它做四件事：
 *   1. 注册自定义指令 ExampleNoteModel（参数表单/摘要/执行链均走注册表）
 *   2. 给 item 增加字段 _note，并用 fallbackField 策略兼容旧格式导出
 *   3. 在 init 时往 toolbar-right 插槽挂一个“示例”按钮
 *   4. 注册一个运行时 widget，在画面上显示最近一次备注
 */
(function () {
    'use strict';

    var root = typeof window !== 'undefined' ? window : globalThis;
    var P = root.SePlugin;
    if (!P || typeof P.createApi !== 'function') return; // SePlugin.js 尚未加载

    var api = P.createApi('example-notes');
    var handles = [];

    // 1) 自定义指令：普通对象字段用 key，Se 风格参数槽用 p
    handles.push(api.commands.registerCommand({
        id: 'ExampleNoteModel',
        name: '示例备注',
        group: '扩展',
        schema: {
            cn: '示例备注',
            group: '扩展',
            fields: [
                { key: 'text', label: '备注内容', kind: 'text' },
                { key: 'color', label: '颜色', kind: 'select', options: [[0, '灰'], [1, '绿']] }
            ]
        },
        make: function () { return { text: '新备注', color: 0 }; },
        summary: function (cmd) { return '备注：' + String(cmd.text || ''); },
        execute: async function (cmd) {
            api.storage.set('lastNote', String(cmd.text || ''));
        }
    }));

    // 2) 数据结构扩展 + 导出策略
    handles.push(api.schema.extendSchema('item', [
        { k: '_note', label: '插件备注', type: 'text', default: '' }
    ], {
        exportStrategy: { type: 'fallbackField', fallbackField: '_pluginData' }
    }));

    // 3) 运行时 widget：显示 lastNote（subscribe 每次状态发布时回调）
    handles.push(api.ui.registerWidget({
        id: 'example-notes-badge',
        slot: 'stage-overlay',
        layer: 'over',
        order: 100,
        subscribe: function () { /* 可在这里触发 DOM 缓存刷新等 */ },
        render: function (ctx, state) {
            if (!ctx || !ctx.canvas) return;
            var note = api.storage.get('lastNote', '');
            if (!note) return;
            var w = ctx.canvas.width;
            var h = ctx.canvas.height;
            ctx.save();
            ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
            ctx.fillRect(8, h - 28, Math.min(w - 16, 220), 20);
            ctx.fillStyle = '#ffffff';
            ctx.font = '12px sans-serif';
            ctx.fillText('备注：' + note, 14, h - 14);
            ctx.restore();
        }
    }));

    // 4) 主题定义（不自动启用；示例按钮可切换）
    handles.push(api.ui.registerTheme({
        id: 'example-notes-dark',
        href: '../docs/dev/plugin-example/example-theme.css'
    }));

    api.events.on('init', function (payload) {
        if (!payload || payload.target !== 'editor') return;
        var doc = root.document;
        if (!doc || typeof doc.createElement !== 'function') return;

        var btn = doc.createElement('button');
        btn.className = 'btn';
        btn.textContent = '示例';
        btn.title = '示例插件：点击切换示例主题 / 输出当前备注';
        var themeOn = false;
        btn.addEventListener('click', function () {
            themeOn = !themeOn;
            if (themeOn) {
                handles.push(api.ui.useTheme('example-notes-dark'));
            } else {
                api.ui.useTheme(null); // 禁用当前主题
            }
            console.log('[示例插件] 当前备注：' + (api.storage.get('lastNote', '') || '（空）'));
        });
        handles.push(api.ui.mount('toolbar-right', btn));
    });

    api.events.on('dispose', function () {
        while (handles.length) {
            try { handles.pop()(); } catch (e) { /* ignore */ }
        }
    });
})();
