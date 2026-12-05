/**
 * playdebug.mjs — 试玩调试面板的单元测试
 * 用法：node editor/test/playdebug.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

/* ---------------- 极简 DOM ---------------- */
class ClassList {
    constructor(node) { this.node = node; this.set = new Set(); }
    add(...n) { for (const x of n) this.set.add(x); this.node.className = [...this.set].join(' '); }
    remove(...n) { for (const x of n) this.set.delete(x); this.node.className = [...this.set].join(' '); }
    contains(n) { return this.set.has(n); }
    toggle(n) { if (this.set.has(n)) this.remove(n); else this.add(n); }
}

class El {
    constructor(tag) {
        this.tagName = (tag || 'div').toUpperCase();
        this.children = [];
        this.className = '';
        this.textContent = '';
        this.id = '';
        this.type = '';
        this.title = '';
        this._handlers = {};
        this.classList = new ClassList(this);
    }
    get firstChild() { return this.children[0] || null; }
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; }
    removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) this.children.splice(i, 1);
        return c;
    }
    addEventListener(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); }
    fire(type, ev) { for (const fn of this._handlers[type] || []) fn(ev || {}); }
    allText() {
        return [this.textContent].concat(this.children.map((c) => c.allText())).join('\n');
    }
}

const overlay = new El('div');
overlay.id = 'playOverlay';
const byId = { playOverlay: overlay };

globalThis.document = {
    createElement: (tag) => new El(tag),
    getElementById: (id) => byId[id] || null,
    body: new El('body')
};
globalThis.window = globalThis;

/* ---------------- 桩模块 ---------------- */
globalThis.SePlayer = { getPosition: () => ({ x: 3, y: 4 }) };
globalThis.SeCommand = {
    isRunning: () => true,
    isParallelRunning: () => false,
    isWaiting: () => true
};
globalThis.SeEvent = {
    getDebug: () => [
        { id: 1, name: '色调大使', x: 0, y: 0, page: 0, execute: 3, busy: true },
        { id: 7, name: '剧情大使', x: 2, y: 3, page: 1, execute: 4, busy: false }
    ]
};
globalThis.SeInterpreter = {
    getVars: () => [0, 5, 0],
    getSwitches: () => [1, 0, 0],
    getTrace: () => [
        { cmd: { type: 'VariableModel', parm: [0, 1, 1, 0, 5, 0], layer: 0 }, at: 1 },
        { cmd: { type: 'DialogModel', content: '你好', layer: 0, place: 0 }, at: 2 }
    ]
};
globalThis.CmdSchema = {
    get: (type) => ({
        summary: (cmd) => type === 'VariableModel' ? 'v2 += 5' : '对话 你好'
    })
};

/* ---------------- 加载 ---------------- */
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'editor', 'js', 'playdebug.js'), 'utf8'), { filename: 'playdebug.js' });
const PD = globalThis.PlayDebug;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('✅ ' + name); }
    else { fail++; console.log('❌ ' + name + (extra ? ' — ' + extra : '')); }
}

/* ---------------- 用例 ---------------- */
ok('初始关闭', PD.isOpen() === false);
PD.update(60, { system: {}, mapName: 'x' });
ok('关闭时 update 不建 DOM', overlay.children.length === 0);

PD.open();
ok('打开后挂到 playOverlay', overlay.children.length === 1);
const root = overlay.children[0];
ok('打开后不隐藏', !String(root.className).includes('hidden'));

PD.update(58, {
    system: {
        Variables: ['任务进度', '过场id', '时间计量'],
        Switches: ['离开过便利店', 's2', 's3']
    },
    mapName: '便利店'
});

const text = root.allText();
ok('显示 FPS', text.includes('58 fps'), text.slice(0, 80));
ok('显示地图名', text.includes('便利店'));
ok('显示玩家坐标', text.includes('玩家 (3, 4)'));
ok('阻塞/等待状态', text.includes('阻塞 是') && text.includes('等待中'));
ok('事件行带页号与类型', text.includes('#1 色调大使 p1 并行'), text);
ok('忙碌事件有标记', text.includes('▶'));
ok('非零变量带名字', text.includes('v2 过场id = 5'));
ok('零变量不显示', !text.includes('v1 '));
ok('开启的开关显示', text.includes('s1 离开过便利店'));
ok('关闭的开关不显示', !text.includes('s2 '));
ok('最近指令用中文摘要', text.includes('对话 你好') && text.includes('v2 += 5'));
ok('最近指令新的在前', text.indexOf('对话 你好') < text.indexOf('v2 += 5'));

PD.toggle();
ok('toggle 关闭', PD.isOpen() === false && String(root.className).includes('hidden'));

PD.open();
PD.close();
ok('close 隐藏', String(root.className).includes('hidden'));

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
