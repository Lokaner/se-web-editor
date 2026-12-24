/**
 * commonautorun.mjs — 公共事件 execute=1 自动执行 / execute=2 并行处理
 *
 * 走真实试玩链路（play.js + SeRunner + SeEvent.update + SeInterpreter）：
 *   1. execute=1 且 triggerSwitch 开：自动执行、阻塞玩家、循环跑
 *   2. 开关关掉后自动执行停下，玩家恢复可走
 *   3. execute=2：不阻塞玩家、循环并行执行；triggerSwitch=-1 恒执行
 *   4. execute=2 开关关掉后停止
 *
 * 不依赖真实工程目录。
 * 运行：node editor/test/commonautorun.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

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

/* ---------------- SeLoader 桩：只喂必要 JSON ---------------- */

// 开关 0 = 开（自动公共事件条件），开关 1 = 关（并行公共事件条件）
const system = {
    GameName: '合成', StartMapID: 0, StartPos: 0,
    Variables: [0, 0, 0], Switches: [1, 0, 0], role: [0]
};
const rolelist = { roleList: [{ id: 0, name: '测试', path: '', careerid: 0, slevel: 1, elevel: 1, equips: [] }] };
const tilesets = { tilesetList: [{ id: 0, name: '空', path: '', width: 8, height: 8, c1: '', c2: '' }] };
const inc = (idx) => ({ type: 'VariableModel', layer: 0, parm: [0, 1, idx, 0, 1, 0] }); // 变量[idx] += 1
const wait = (n) => ({ type: 'MoreModel', layer: 0, parm: [0, n, 0] });
const commonevent = {
    CommonevList: [
        { id: 10, name: '自动', execute: 1, triggerSwitch: 0, commandList: [inc(0), wait(4)] },
        { id: 11, name: '并行', execute: 2, triggerSwitch: 1, commandList: [inc(1), wait(2)] },
        { id: 12, name: '并行无条件', execute: 2, triggerSwitch: -1, commandList: [inc(2), wait(1)] }
    ]
};

globalThis.SeLoader = {
    fileCount: 4,
    exists: () => true,
    async pickFolder() {},
    async loadJSON(p) {
        if (p.includes('system')) return system;
        if (p.includes('rolelist')) return rolelist;
        if (p.includes('tilesets')) return tilesets;
        if (p.includes('commonevent')) return commonevent;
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

/* ---------------- 合成地图：没有地图事件，公共事件全靠 commonevent.json ---------------- */

const W = 10, H = 10, TOTAL = W * H;
const map = {
    id: 0, name: '合成', width: W, height: H, tilesetId: 0,
    layers: [new Int32Array(TOTAL).fill(-1), new Int32Array(TOTAL).fill(-1), new Int32Array(TOTAL).fill(-1)],
    events: []
};

globalThis.EditorBridge = {
    getPlayContext: () => ({ map, x: 1, y: 1, mapName: map.name })
};

/* ---------------- 跑 play.js ---------------- */

const playSrc = fs.readFileSync(new URL('../js/play.js', import.meta.url), 'utf8');
(0, eval)(playSrc);

await globalThis.Playtest.start();
globalThis.SeInput.getDirection = () => 'right';

let fakeTime = 0;
async function tick(n) {
    for (let i = 0; i < n; i++) {
        const cbs = rafQueue.splice(0, rafQueue.length);
        fakeTime += 34; // 固定步长：每 tick 恰好一个更新帧，避免依赖真实时钟
        for (const cb of cbs) cb(fakeTime);
        await new Promise((r) => setTimeout(r, 0));
    }
}

/* ---------------- 断言 ---------------- */

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
};

// 1. 自动公共事件（execute=1）起来了
await tick(8);
ok('自动公共事件处于激活状态', SeInterpreter.hasAutorunBusy() === true);
ok('自动公共事件已改动变量', SeInterpreter.getVar(0) >= 1, 'var0=' + SeInterpreter.getVar(0));
ok('SeInterpreter 报告自动公共事件 busy', SeInterpreter.hasAutorunBusy() === true);
ok('SeEvent.hasAutorunBusy 含公共事件', SeEvent.hasAutorunBusy() === true);
ok('条件未满足的并行公共事件不执行', SeInterpreter.getVar(1) === 0, 'var1=' + SeInterpreter.getVar(1));
ok('triggerSwitch=-1 的并行公共事件在跑', SeInterpreter.getVar(2) >= 1, 'var2=' + SeInterpreter.getVar(2));

// 等当前这一格走完
for (let i = 0; i < 20 && SePlayer.isMoving(); i++) await tick(1);
const x0 = SePlayer.getPosition().x;
const v0 = SeInterpreter.getVar(0);
let everMoving = false;
let everWalking = false;
for (let i = 0; i < 40; i++) {
    await tick(1);
    if (SePlayer.isMoving()) everMoving = true;
    if (SePlayer.isWalking()) everWalking = true;
}
ok('自动公共事件期间：人物一步都没走', SePlayer.getPosition().x === x0, `${x0} → ${SePlayer.getPosition().x}`);
ok('自动公共事件期间：从未起步/播放走路动画', everMoving === false && everWalking === false);
ok('自动公共事件循环执行', SeInterpreter.getVar(0) >= v0 + 2, `${v0} → ${SeInterpreter.getVar(0)}`);

// 2. 关掉触发开关：当前这一遍跑完后停下，玩家恢复可走
SeInterpreter.setSwitch(0, 0);
for (let i = 0; i < 40 && (SeCommand.isRunning() || SeInterpreter.hasAutorunBusy()); i++) await tick(1);
ok('开关关掉后自动公共事件停止', SeCommand.isRunning() === false && SeInterpreter.hasAutorunBusy() === false);
const vStop = SeInterpreter.getVar(0);
await tick(8);
ok('自动公共事件停止后不再执行', SeInterpreter.getVar(0) === vStop, `${vStop} → ${SeInterpreter.getVar(0)}`);

const x1 = SePlayer.getPosition().x;
let walkingFrames = 0;
for (let i = 0; i < 20; i++) {
    await tick(1);
    if (SePlayer.isWalking()) walkingFrames++;
}
ok('自动公共事件停止后玩家能走路', SePlayer.getPosition().x > x1, `${x1} → ${SePlayer.getPosition().x}`);
ok('并行公共事件不阻塞玩家（走路动画没有清零）', walkingFrames > 0, 'walkingFrames=' + walkingFrames);
ok('并行公共事件不占阻塞槽', SeCommand.isRunning() === false);

// 3. 打开并行公共事件的开关
const v1 = SeInterpreter.getVar(1);
SeInterpreter.setSwitch(1, 1);
await tick(10);
ok('并行公共事件条件满足后开始执行', SeInterpreter.getVar(1) >= v1 + 1, `${v1} → ${SeInterpreter.getVar(1)}`);
ok('并行公共事件运行时不阻塞', SeCommand.isRunning() === false);

// 4. 关掉并行开关后停止
await tick(8); // 让在跑的那一遍结束
SeInterpreter.setSwitch(1, 0);
await tick(10);
const vp = SeInterpreter.getVar(1);
await tick(10);
ok('并行公共事件条件关掉后停止', SeInterpreter.getVar(1) === vp, `${vp} → ${SeInterpreter.getVar(1)}`);

globalThis.Playtest.stop();

console.log(`\ncommonautorun: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
