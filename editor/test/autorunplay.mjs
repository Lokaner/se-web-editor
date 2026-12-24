/**
 * autorunplay.mjs — 走真实试玩链路（play.js + SeRunner）验证自动事件的行走窗口
 *
 * 场景：合成地图 10×10，一个自动事件只放一条「等待 60 帧」。
 * 键盘按住右：
 *   - 等待帧：人物不动
 *   - 自动事件执行期间：玩家一步都不能走（含两个循环之间的空档）
 *
 * 不依赖真实工程目录。
 * 运行：node editor/test/autorunplay.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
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

const system = {
    GameName: '合成', StartMapID: 0, StartPos: 0,
    Variables: [0, 0], Switches: [0, 0], role: [0]
};
const rolelist = { roleList: [{ id: 0, name: '测试', path: '', careerid: 0, slevel: 1, elevel: 1, equips: [] }] };
const tilesets = { tilesetList: [{ id: 0, name: '空', path: '', width: 8, height: 8, c1: '', c2: '' }] };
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

/* ---------------- 合成地图：一个只含「等待 60 帧」的自动事件 ---------------- */

const W = 10, H = 10, TOTAL = W * H;
const page = (execute, list) => ({
    Execute: execute, Pass: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
    FreezeDir: 0, TopLayer: 0, run: 0, idle: 0, MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
    HeadIndex: 0, HeadPath: '', CommandList: list
});

const map = {
    id: 0, name: '合成', width: W, height: H, tilesetId: 0,
    layers: [new Int32Array(TOTAL).fill(-1), new Int32Array(TOTAL).fill(-1), new Int32Array(TOTAL).fill(-1)],
    events: [{
        id: 1, name: '自动', x: 8, y: 8,
        pages: [page(4, [{ type: 'MoreModel', layer: 0, parm: [0, 60, 0] }])]
    }]
};

globalThis.EditorBridge = {
    getPlayContext: () => ({ map, x: 1, y: 1, mapName: map.name })
};

/* ---------------- 跑 play.js ---------------- */

const playSrc = fs.readFileSync(new URL('../js/play.js', import.meta.url), 'utf8');
(0, eval)(playSrc);

await globalThis.Playtest.start();

// 按住右（直接改方向读取，绕开键盘事件）
globalThis.SeInput.getDirection = () => 'right';

const framesPerTick = 3;
async function tick(n) {
    for (let i = 0; i < n; i++) {
        const cbs = rafQueue.splice(0, rafQueue.length);
        for (const cb of cbs) cb((performance.now() || 0) + 40);
        await new Promise((r) => setTimeout(r, 0));
    }
}

/* ---------------- 断言 ---------------- */

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
};

// 跑几帧，让自动事件起来
for (let i = 0; i < 5; i++) {
    const cbs = rafQueue.splice(0, rafQueue.length);
    for (const cb of cbs) cb(performance.now() + 40 * (i + 1));
    await new Promise((r) => setTimeout(r, 0));
}

ok('自动事件开始执行', SeCommand.isRunning() === true);

// 等当前这一格走完，并确认进入等待
for (let i = 0; i < 30 && (SePlayer.isMoving() || !SeCommand.isWaiting()); i++) {
    const cbs = rafQueue.splice(0, rafQueue.length);
    for (const cb of cbs) cb(performance.now() + 40 * (i + 10));
    await new Promise((r) => setTimeout(r, 0));
}
ok('事件处在等待帧', SeCommand.isWaiting() === true);

const x0 = SePlayer.getPosition().x;
for (let i = 0; i < 8; i++) {
    const cbs = rafQueue.splice(0, rafQueue.length);
    for (const cb of cbs) cb(performance.now() + 500 + i * 40);
    await new Promise((r) => setTimeout(r, 0));
}
ok('等待帧：人物不动', SePlayer.getPosition().x === x0, `${x0} → ${SePlayer.getPosition().x}`);
ok('等待帧：没有走半格', SePlayer.isMoving() === false);
ok('等待帧：动画不播', SePlayer.isWalking() === false);

// 跑满多个循环：自动事件期间玩家一步都不该动
let everMoving = false;
for (let i = 0; i < 120; i++) {
    const cbs = rafQueue.splice(0, rafQueue.length);
    for (const cb of cbs) cb(performance.now() + 1000 + i * 40);
    await new Promise((r) => setTimeout(r, 0));
    if (SePlayer.isMoving()) everMoving = true;
}
ok('自动事件期间：人物始终没动', SePlayer.getPosition().x === x0, `${x0} → ${SePlayer.getPosition().x}`);
ok('自动事件期间：从未起步', everMoving === false);

globalThis.Playtest.stop();

console.log(`\nautorunplay: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
