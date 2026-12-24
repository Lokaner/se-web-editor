/**
 * jumpaccept.mjs — JumpModel 运行时验收：跳转对象为事件 / 克隆模板
 *
 * 走真实试玩链路（play.js + SeRunner + SeEvent + SeInterpreter + SePlayer）：
 *   1. 事件 A 的指令链：变量模式跳转事件 2 → 模板直连克隆 → 模板变量克隆
 *   2. 目标事件被移走、克隆事件生成在指定格，运行期事件列表同步更新
 *   3. 被移动的事件仍能按新位置/原页触发交互
 *   4. 克隆体仍是完整事件（可按其指令触发）
 *   5. 模板数据不被克隆过程污染
 *
 * 不依赖真实工程目录。
 * 运行：node editor/test/jumpaccept.mjs
 */
import fs from 'node:fs';

const jsDir = new URL('../../player/', import.meta.url);

/* ---------------- Canvas / DOM 桩 ---------------- */

function makeCtx(canvas) {
    const noop = () => {};
    const base = {
        canvas, imageSmoothingEnabled: false, globalAlpha: 1,
        fillStyle: '#000', strokeStyle: '#000', font: '10px sans-serif',
        textAlign: 'left', textBaseline: 'top', lineWidth: 1,
        measureText: () => ({ width: 10 }),
        createPattern: () => ({}),
        save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, setTransform: noop,
        clearRect: noop, fillRect: noop, strokeRect: noop,
        beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
        fill: noop, stroke: noop, clip: noop, drawImage: noop, fillText: noop, strokeText: noop,
        putImageData: noop,
        getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
    };
    return new Proxy(base, {
        get(t, p) { return p in t ? t[p] : noop; },
        set(t, p, v) { t[p] = v; return true; }
    });
}

function makeCanvas(id) {
    const cv = {
        id, width: 0, height: 0, style: {}, _handlers: {}, _texts: [],
        classList: {
            _set: new Set(),
            add(c) { this._set.add(c); }, remove(c) { this._set.delete(c); },
            contains(c) { return this._set.has(c); }, toggle() {}
        },
        addEventListener(t, f) { this._handlers[t] = f; },
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: cv.width, height: cv.height }),
        getContext() { return (cv._ctx ||= makeCtx(cv)); },
        get textContent() { return cv._texts[cv._texts.length - 1] || ''; },
        set textContent(v) { cv._texts.push(String(v)); }
    };
    return cv;
}

const els = new Map();
function el(id) {
    if (!els.has(id)) els.set(id, makeCanvas(id));
    return els.get(id);
}

globalThis.window = globalThis;
globalThis.devicePixelRatio = 1;
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');

const rafQueue = [];
globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };
globalThis.cancelAnimationFrame = () => { rafQueue.length = 0; };
globalThis.addEventListener = () => {};

globalThis.document = {
    readyState: 'complete',
    getElementById: (id) => el(id),
    createElement(tag) {
        if (tag === 'canvas') return makeCanvas('tmp');
        return {
            tagName: String(tag).toUpperCase(), style: {}, complete: true,
            width: 256, height: 320, src: '', onload: null, onerror: null,
            setAttribute() {}, addEventListener() {},
            classList: { add() {}, remove() {}, toggle() {} }
        };
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    body: {
        classList: {
            _set: new Set(),
            add(c) { this._set.add(c); }, remove(c) { this._set.delete(c); },
            contains(c) { return this._set.has(c); }
        },
        appendChild() {}
    },
    addEventListener() {}
};

/* ---------------- 合成数据 ---------------- */

const W = 10, H = 10, TOTAL = W * H;
const inc = (idx) => ({ type: 'VariableModel', layer: 0, parm: [0, 1, idx, 0, 1, 0] }); // 变量[idx] += 1

const system = {
    GameName: '合成', StartMapID: 0, StartPos: 0,
    Variables: new Array(10).fill(0), Switches: new Array(10).fill(0), role: [0]
};
const rolelist = { roleList: [{ id: 0, name: '测试', path: '', careerid: 0, slevel: 1, elevel: 1, equips: [] }] };
const tilesets = { tilesetList: [{ id: 0, name: '空', path: '', width: 8, height: 8, c1: '', c2: '' }] };

// 模板 5：可交互，交互时变量 6 += 1；Pos 99 是哨兵，克隆不得改动它
const stuffsData = {
    stuffs: [
        {
            Id: 5, Name: '克隆体', Pos: 99,
            PageList: [{ Pass: 0, Execute: 0, HeadPath: '', CommandList: [inc(6)] }]
        }
    ]
};
const stuffsSnapshot = JSON.stringify(stuffsData);

// 事件 1 在玩家正下方，交互后执行：
//   变量模式跳转事件 2 到 (1,2) → 直连克隆模板 5 到 (3,2) → 变量克隆模板 5 到 (2,1)
const event1 = {
    id: 1, name: '控制台', x: 2, y: 3,
    pages: [{
        Pass: 0, Execute: 0, HeadPath: '',
        CommandList: [
            { type: 'JumpModel', layer: 0, parm: [1, 2, 0, 2, 1, 0] },
            { type: 'JumpModel', layer: 0, parm: [2, 5, 2 * W + 3, 0, 0, 0] },
            { type: 'JumpModel', layer: 0, parm: [3, 5, 3, 0, 4, 0] }
        ]
    }]
};
// 事件 2 初始在 (7,7)，被跳转移动后仍可交互（交互时变量 5 += 1）
const event2 = {
    id: 2, name: '目标事件', x: 7, y: 7,
    pages: [{ Pass: 0, Execute: 0, HeadPath: '', CommandList: [inc(5)] }]
};

const commonevent = { CommonevList: [] };

globalThis.SeLoader = {
    fileCount: 4,
    exists: () => true,
    async pickFolder() {},
    async loadJSON(p) {
        if (p.includes('system')) return system;
        if (p.includes('rolelist')) return rolelist;
        if (p.includes('tilesets')) return tilesets;
        if (p.includes('commonevent')) return commonevent;
        if (p.includes('stuffs')) return stuffsData;
        throw new Error('未预置: ' + p);
    },
    async loadText(p) { return JSON.stringify(await this.loadJSON(p)); },
    async loadImage(p) { return { src: p, width: 256, height: 320, complete: true }; }
};

/* ---------------- 加载播放器模块 ---------------- */

const modules = [
    'core/SeConfig.js', 'map/SeTileset.js', 'map/SeMap.js', 'render/SeCamera.js', 'actor/SeEvent.js',
    'render/SeRenderer.js', 'input/SeInput.js', 'actor/SePlayer.js', 'ui/SeUI.js', 'input/SeTouch.js',
    'command/PhotoModel.js', 'command/DialogModel.js', 'command/PictureModel.js',
    'command/AudioModel.js', 'command/SeCommand.js', 'command/SeInterpreter.js', 'core/SeRunner.js', 'render/SeTint.js'
];
for (const m of modules) {
    try {
        (0, eval)(fs.readFileSync(new URL(m, jsDir), 'utf8'));
    } catch (e) {
        if (!String(e.message).includes('ENOENT')) throw e;
    }
}

const map = {
    id: 0, name: '合成', width: W, height: H, tilesetId: 0,
    layers: [new Int32Array(TOTAL).fill(-1), new Int32Array(TOTAL).fill(-1), new Int32Array(TOTAL).fill(-1)],
    events: [event1, event2]
};

globalThis.EditorBridge = {
    getPlayContext: () => ({ map, x: 2, y: 2, mapName: map.name })
};

/* ---------------- 跑 play.js ---------------- */

const playSrc = fs.readFileSync(new URL('../js/play.js', import.meta.url), 'utf8');
(0, eval)(playSrc);

await globalThis.Playtest.start();
const SeInput = globalThis.SeInput;
SeInput.getDirection = () => null;
let aPressed = false;
SeInput.isPressed = (k) => k === 'A' && aPressed;
SeInput.consume = (k) => { if (k === 'A') aPressed = false; };

let fakeTime = 0;
async function tick(n) {
    for (let i = 0; i < n; i++) {
        const cbs = rafQueue.splice(0, rafQueue.length);
        fakeTime += 34; // 固定步长：每 tick 恰好一个更新帧，避免依赖真实时钟
        for (const cb of cbs) cb(fakeTime);
        await new Promise((r) => setTimeout(r, 0));
    }
}

async function interact() {
    aPressed = true;
    await tick(1);
    for (let i = 0; i < 120 && (aPressed || SeCommand.isRunning()); i++) await tick(1);
    await tick(2);
    aPressed = false;
    await tick(2);
}

/* ---------------- 断言 ---------------- */

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
};

// 初始状态：地图原生事件 2 个，模板数据未动
ok('试玩启动加载原生事件', SeEvent.getAll().length === 2 && SeEvent.getById(1) && SeEvent.getById(2));
const cloneSnapshotTemplate = JSON.stringify(stuffsData);

// 变量：var0=x=1、var1=y=2、var2=地图 0；var3=x=2、var4=y=1（克隆坐标）
SeInterpreter.setVar(0, 1);
SeInterpreter.setVar(1, 2);
SeInterpreter.setVar(2, 0);
SeInterpreter.setVar(3, 2);
SeInterpreter.setVar(4, 1);

// 1. 与正下方的控制台交互，跑完整条 JumpModel 指令链
await interact();
ok('事件 1 已执行（指令跑完）', SeCommand.isRunning() === false);

const moved = SeEvent.getById(2);
ok('跳转对象为事件：事件 2 被移到 (1,2)', moved && moved.x === 1 && moved.y === 2,
    moved ? `(${moved.x},${moved.y})` : '不存在');
ok('被跳转事件仍保留原有页与指令', moved && moved.execute === 0 && moved.commandList.length === 1);

const all = SeEvent.getAll();
const cloneRight = all.find((e) => e.id !== 1 && e.id !== 2 && e.x === 3 && e.y === 2);
const cloneUp = all.find((e) => e.id !== 1 && e.id !== 2 && e.x === 2 && e.y === 1);
ok('直连克隆：在 (3,2) 生成运行期事件', !!cloneRight, JSON.stringify(all.map((e) => [e.id, e.x, e.y])));
ok('变量克隆：在 (2,1) 生成运行期事件', !!cloneUp, JSON.stringify(all.map((e) => [e.id, e.x, e.y])));
ok('克隆事件继承模板页/指令且 id 递增', cloneRight && cloneUp &&
    cloneRight.commandList.length === 1 && cloneUp.commandList.length === 1 &&
    cloneRight.id !== cloneUp.id && cloneRight.id !== 1 && cloneRight.id !== 2 && cloneUp.id !== 1 && cloneUp.id !== 2 &&
    all.length === 4);
ok('克隆不污染模板数据', JSON.stringify(stuffsData) === cloneSnapshotTemplate);

// 2. 面向右侧克隆体交互 → 克隆体自己的指令生效（变量 6 += 1）
SeInput.getDirection = () => 'right';
await tick(4);
const posBefore = SePlayer.getPosition();
ok('克隆体阻挡玩家（原地不动）', posBefore.x === 2 && posBefore.y === 2, JSON.stringify(posBefore));
const v6 = SeInterpreter.getVar(6);
await interact();
ok('克隆体能按原页触发交互并执行指令', SeInterpreter.getVar(6) === v6 + 1, `${v6} → ${SeInterpreter.getVar(6)}`);

// 3. 面向左侧被移走的事件 2 交互 → 它的指令生效（变量 5 += 1）
SeInput.getDirection = () => 'left';
await tick(4);
const v5 = SeInterpreter.getVar(5);
await interact();
ok('被跳转的事件在新位置可交互', SeInterpreter.getVar(5) === v5 + 1, `${v5} → ${SeInterpreter.getVar(5)}`);
ok('玩家全程未被事件跳转移动', SePlayer.getPosition().x === 2 && SePlayer.getPosition().y === 2);

globalThis.Playtest.stop();

console.log(`\njumpaccept: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
