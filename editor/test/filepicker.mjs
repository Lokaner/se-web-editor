/**
 * 文件选择器单元测试（桩 DOM + 桩 SeLoader）
 * 用法：node editor/test/filepicker.mjs
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

let fails = 0;
function check(label, ok) {
    console.log(`${ok ? '✅' : '❌'} ${label}`);
    if (!ok) fails++;
}

/* ---------------- 桩 DOM ---------------- */
function classListOf(el) {
    const set = new Set();
    return {
        add: (c) => set.add(c),
        remove: (c) => set.delete(c),
        toggle: (c, v) => { v === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (v ? set.add(c) : set.delete(c)); },
        contains: (c) => set.has(c),
        _set: set
    };
}

function makeEl(tag) {
    const el = {
        tagName: tag.toUpperCase(),
        children: [],
        dataset: {},
        style: {},
        _handlers: {},
        textContent: '',
        disabled: false,
        value: '',
        tabIndex: 0,
        width: 0,
        height: 0,
        title: '',
        appendChild(c) { this.children.push(c); return c; },
        append(...cs) { this.children.push(...cs); },
        addEventListener(t, f) { this._handlers[t] = f; },
        removeEventListener() {},
        fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || {}); },
        focus() {},
        scrollIntoView() {},
        querySelectorAll(sel) {
            const want = sel.replace(/^\./, '');
            const out = [];
            const walk = (n) => {
                for (const c of n.children || []) {
                    if (c.classList && c.classList.contains(want)) out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        },
        getContext() {
            return {
                calls: { drawImage: 0, fillRect: 0, clearRect: 0 },
                clearRect() { this.calls.clearRect++; },
                fillRect() { this.calls.fillRect++; },
                drawImage() { this.calls.drawImage++; },
                imageSmoothingEnabled: true
            };
        }
    };
    el.classList = classListOf(el);
    Object.defineProperty(el, 'innerHTML', {
        get() { return el._html || ''; },
        set(v) { el._html = v; el.children.length = 0; }
    });
    Object.defineProperty(el, 'className', {
        get() { return [...el.classList._set].join(' '); },
        set(v) { el.classList._set.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList._set.add(c)); }
    });
    el.classList.add = (c) => { el.classList._set.add(c); };
    return el;
}

const body = makeEl('body');
const documentStub = {
    body,
    createElement: (t) => makeEl(t),
    getElementById: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {}
};

/* ---------------- 桩 SeLoader ---------------- */
const files = [
    'data/map0.json',
    'image/character/Actor1.png',
    'image/character/Actor2.png',
    'image/picture/bg01.png',
    'image/system/IconSet.png',
    'audio/BGM/town.ogg',
    'audio/ENV/forest.ogg',
    'audio/SE/click.ogg'
];
let loadImageCalls = 0;
const SeLoader = {
    isReady: true,
    listFiles: (prefix) => files.filter((f) => f.startsWith(prefix || '')),
    loadImage: (p) => {
        loadImageCalls++;
        return Promise.resolve({ width: 64, height: 32, path: p });
    }
};

const sandbox = {
    window: null,
    document: documentStub,
    SeLoader,
    console,
    setTimeout,
    Promise,
    Math,
    Object,
    Array,
    String,
    Number
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(new URL('../js/filepicker.js', import.meta.url), 'utf8'), sandbox);
const FP = sandbox.window.FilePicker;

const bodyChildren = () => body.children;
const overlay = () => bodyChildren().find((c) => c.classList && c.classList.contains('fp-overlay'));
const gridItems = () => overlay().querySelectorAll('.fp-item');

/* ---------------- 用例 1：打开图片、只列图片、选中当前值 ---------------- */
let picked = null;
FP.open({ kind: 'image', title: '选择行走图', value: 'image/character/Actor2.png', onPick: (p) => { picked = p; } });
const ov = overlay();
check('浮层已创建并显示', !!ov && !ov.classList.contains('hidden'));
check('只列图片（4 个）', gridItems().length === 4);
check('当前值被选中', gridItems().some((it) => it.classList.contains('sel') && it.dataset.path === 'image/character/Actor2.png'));
check('缩略图已加载', loadImageCalls > 0);

/* ---------------- 用例 2：单击选中后点「选择这个」 ---------------- */
const firstItem = gridItems()[0];
firstItem.fire('click');
// 通过侧栏按钮触发选择
const sideBtn = bodyChildren().length ? findDeep(ov, (n) => n.classList && n.classList.contains('fp-pick')) : null;
if (sideBtn) sideBtn.fire('click');
check('选择后回调只收到文件名', picked === 'Actor1.png');
check('选择后浮层关闭', ov.classList.contains('hidden'));

function findDeep(root, pred) {
    for (const c of root.children || []) {
        if (pred(c)) return c;
        const hit = findDeep(c, pred);
        if (hit) return hit;
    }
    return null;
}

/* ---------------- 用例 3：搜索过滤 ---------------- */
picked = null;
FP.open({ kind: 'image', value: '', onPick: (p) => { picked = p; } });
const ov3 = overlay();
const search = findDeep(ov3, (n) => n.classList && n.classList.contains('fp-search'));
search.value = 'picture';
search.fire('input');
check('搜索 picture 只剩 1 个', gridItems().length === 1);

/* ---------------- 用例 4：Esc 关闭且不回调 ---------------- */
ov3.fire('keydown', { key: 'Escape', preventDefault() {} });
check('Esc 关闭浮层', ov3.classList.contains('hidden'));
check('Esc 不触发回调', picked === null);

/* ---------------- 用例 5：音频模式 ---------------- */
let audioPicked = null;
FP.open({ kind: 'audio', value: '', onPick: (p) => { audioPicked = p; } });
const ov5 = overlay();
check('音频模式只列音频（3 个）', gridItems().length === 3);
check('音频文件名出现在网格里', gridItems().some((it) => it.dataset.path === 'audio/BGM/town.ogg'));

/* ---------------- 用例 6：makeButton ---------------- */
const btn = FP.makeButton(() => 'image/picture/bg01.png', (p) => { audioPicked = p; }, { kind: 'image' });
check('makeButton 返回按钮', !!btn && btn.tagName === 'BUTTON');
btn.fire('click', { stopPropagation() {} });
const ov6 = overlay();
check('点按钮打开选择器', !ov6.classList.contains('hidden'));
check('按钮打开时带上了当前值（按文件名匹配）', gridItems().some((it) => it.classList.contains('sel') && it.dataset.path === 'image/picture/bg01.png'));

/* ---------------- 用例 6.5：图片/音频切换 ---------------- */
FP.open({ kind: 'image', value: '', onPick: () => {} });
const ov65 = overlay();
const audBtn = findDeep(ov65, (n) => n.classList && n.classList.contains('fp-kind') && n.dataset.kind === 'audio');
audBtn.fire('click');
check('切到音频标签后只列音频', gridItems().length === 3 && gridItems().every((it) => it.dataset.path.startsWith('audio/')));
FP.close();
/* ---------------- 用例 6.6：目录限制 ---------------- */
let rootPicked = null;
FP.open({ kind: 'image', roots: ['image/character'], value: '', onPick: (p) => { rootPicked = p; } });
const ov66 = overlay();
check('限制 character 后只列该目录', gridItems().length === 2 && gridItems().every((it) => it.dataset.path.startsWith('image/character/')));
const charChip = findDeep(ov66, (n) => n.classList && n.classList.contains('fp-kind'));
check('目录限制时标签显示目录名', charChip && charChip.textContent === 'character' && charChip.classList.contains('active'));
gridItems()[0].fire('click');
findDeep(ov66, (n) => n.classList && n.classList.contains('fp-pick')).fire('click');
check('目录限制下选中的是 character 里的图', rootPicked === 'Actor1.png');

FP.open({ kind: 'audio', roots: ['audio/BGM', 'audio/ENV', 'audio/SE'], value: '', onPick: () => {} });
const ov66b = overlay();
check('音频默认打开第一个目录 BGM', gridItems().length === 1 && gridItems()[0].dataset.path === 'audio/BGM/town.ogg');
const envChip = findDeep(ov66b, (n) => n.classList && n.classList.contains('fp-kind') && n.dataset.scope === 'audio/ENV');
envChip.fire('click');
check('切到 ENV 只剩 1 个', gridItems().length === 1 && gridItems()[0].dataset.path === 'audio/ENV/forest.ogg');
FP.close();
/* ---------------- 用例 7：没打开工程时的空态 ---------------- */
FP.close();
sandbox.window.SeLoader = { isReady: false, listFiles: () => [], loadImage: () => Promise.resolve(null) };
FP.open({ kind: 'image', value: '', onPick: () => {} });
check('没有工程时列表为空', gridItems().length === 0);
const empty = findDeep(overlay(), (n) => n.classList && n.classList.contains('fp-empty'));
check('没有工程时显示空提示', !!empty && !empty.classList.contains('hidden'));

console.log(`\n${fails ? '❌ 有 ' + fails + ' 项失败' : '✅ 全部通过'}`);
process.exit(fails ? 1 : 0);
