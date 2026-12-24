/**
 * plugin-example.mjs — 验证 docs/dev/plugin-example 里的示例插件可按文档手工加载并注册。
 * 用法：node editor/test/plugin-example.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let pass = 0;
function check(name, cond, extra) {
    console.log((cond ? '  ✅ ' : '  ❌ ') + name + (cond || extra === undefined ? '' : ' → ' + extra));
    if (cond) pass++;
    else process.exitCode = 1;
}

function makeEl(tag) {
    const el = {
        tagName: String(tag).toUpperCase(),
        style: { display: '' },
        attrs: {},
        children: [],
        parentNode: null,
        textContent: '',
        className: '',
        title: '',
        href: '',
        rel: '',
        addEventListener() {},
        appendChild(child) {
            if (child.parentNode) child.parentNode.removeChild(child);
            child.parentNode = el;
            el.children.push(child);
            return child;
        },
        removeChild(child) {
            const i = el.children.indexOf(child);
            if (i >= 0) el.children.splice(i, 1);
            child.parentNode = null;
            return child;
        },
        setAttribute(k, v) { el.attrs[k] = String(v); },
        removeAttribute(k) { delete el.attrs[k]; },
        getAttribute(k) { return el.attrs[k] === undefined ? null : el.attrs[k]; }
    };
    return el;
}
function makeStorage() {
    const map = new Map();
    return {
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
        key(i) { return Array.from(map.keys())[i] ?? null; },
        get length() { return map.size; }
    };
}

const head = makeEl('head');
const documentElement = makeEl('html');
const doc = { head, documentElement, createElement: makeEl };
const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: doc,
    localStorage: makeStorage()
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const load = (rel) => vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), sandbox, { filename: rel });
load('player/core/SePlugin.js');
load('core/serialize.js');
load('core/command-tree.js');
load('core/separse.js');
load('editor/js/serialize.js');
load('editor/js/dbmodel.js');
const P = sandbox.SePlugin;

const toolbar = makeEl('div');
P.ui.defineSlot('toolbar-right', toolbar);

vm.runInContext(fs.readFileSync(path.join(root, 'docs/dev/plugin-example/plugin.js'), 'utf8'), sandbox, { filename: 'plugin-example/plugin.js' });
check('示例插件注册自定义指令', P.commands.has('ExampleNoteModel'));
const entry = P.commands.get('ExampleNoteModel');
check('示例指令有默认值与摘要', entry.make().text === '新备注' && entry.summary({ text: '甲' }) === '备注：甲');
check('示例指令 execute 写入插件 storage',
    await (async () => {
        await entry.execute({ type: 'ExampleNoteModel', text: '测试备注' }, {}, {});
        return P.createApi('example-notes').storage.get('lastNote', '') === '测试备注';
    })());

const itemDef = P.schema.getEntity('item');
check('示例插件给 item 加字段 _note', !!itemDef && itemDef.fields.some((f) => f.k === '_note' && f.type === 'text'));
check('fallbackField 兼容导出收拢插件字段', (() => {
    const r = P.schema.applyExportStrategy('item', { id: 1, _note: '保留' }, 'compatible');
    return r.raw._note === undefined && r.raw._pluginData && r.raw._pluginData._note === '保留';
})());
check('full 导出保留插件字段', P.schema.applyExportStrategy('item', { id: 1, _note: '保留' }, 'full').raw._note === '保留');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/dev/plugin-example/manifest.json'), 'utf8'));
let m = null;
try { m = P.manifest.validate(manifest); } catch (e) { /* ignore */ }
check('示例 manifest 合法', !!m && m.id === 'example-notes' && m.type === 'feature');

await P.events.emit('init', { api: P.api, target: 'editor' });
check('init 后示例按钮挂到 toolbar-right', toolbar.children.length === 1 && toolbar.children[0].textContent === '示例');
const themeHandle = P.ui.useTheme('example-notes-dark');
check('示例主题通过 useTheme 注入',
    head.children.some((n) => n.tagName === 'LINK' && n.href.indexOf('example-theme.css') >= 0) &&
    documentElement.getAttribute('data-theme') === 'example-notes-dark');
themeHandle();

await P.events.emit('dispose', { reason: 'test' });
check('dispose 撤销命令/字段/插槽贡献',
    !P.commands.has('ExampleNoteModel') &&
    !P.schema.getEntity('item').fields.some((f) => f.k === '_note') &&
    toolbar.children.length === 0);

console.log(`\n${pass} 项通过`);
