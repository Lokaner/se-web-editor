/**
 * playtitle.mjs — 试玩标题页链路的无头测试
 *
 * 用真实的播放器模块（player/Se*.js）+ 真实工程数据，模拟 DOM/Canvas：
 * 启动 → 标题页 → 开始（回到试玩插入点）→ 菜单退出 → 返回标题 → 再次开始，
 * 最后 stop()。
 *
 * 用法：node editor/test/playtitle.mjs "<data 目录>"
 */
import fs from 'node:fs';
import path from 'node:path';

const dataDir = process.argv[2];
if (!dataDir) {
    console.error('用法: node playboot.mjs "<data目录>"');
    process.exit(2);
}

/* ---------------- Canvas / DOM 桩 ---------------- */

function makeCtx(canvas) {
    const noop = () => {};
    const base = {
        canvas,
        imageSmoothingEnabled: false,
        globalAlpha: 1,
        fillStyle: '#000',
        strokeStyle: '#000',
        font: '10px sans-serif',
        textAlign: 'left',
        textBaseline: 'top',
        lineWidth: 1,
        measureText: () => ({ width: 10 }),
        createPattern: () => ({}),
        save: noop,
        restore: noop,
        translate: noop,
        scale: noop,
        rotate: noop,
        setTransform: noop,
        clearRect: noop,
        fillRect: noop,
        strokeRect: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        arc: noop,
        fill: noop,
        stroke: noop,
        clip: noop,
        drawImage: noop,
        fillText: noop,
        strokeText: noop,
        putImageData: noop,
        getImageData: (x, y, w, h) => ({
            width: w, height: h, data: new Uint8ClampedArray(w * h * 4)
        })
    };
    return new Proxy(base, {
        get(t, p) {
            if (p in t) return t[p];
            return noop;
        },
        set(t, p, v) {
            t[p] = v;
            return true;
        }
    });
}

function makeCanvas(id) {
    const cv = {
        id,
        width: 0,
        height: 0,
        style: {},
        _handlers: {},
        classList: {
            _set: new Set(),
            add(c) { this._set.add(c); },
            remove(c) { this._set.delete(c); },
            contains(c) { return this._set.has(c); },
            toggle() {}
        },
        addEventListener(t, f) { this._handlers[t] = f; },
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: cv.width, height: cv.height }),
        getContext() { return (cv._ctx ||= makeCtx(cv)); }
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

const winHandlers = {};
globalThis.addEventListener = (t, f) => { (winHandlers[t] ||= []).push(f); };

globalThis.document = {
    readyState: 'complete',
    getElementById: (id) => el(id),
    createElement(tag) {
        if (tag === 'canvas') return makeCanvas('tmp');
        return {
            tagName: String(tag).toUpperCase(),
            style: {}, complete: true, width: 256, height: 320,
            src: '', onload: null, onerror: null,
            setAttribute() {}, addEventListener() {},
            classList: { add() {}, remove() {}, toggle() {} }
        };
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    body: {
        classList: {
            _set: new Set(),
            add(c) { this._set.add(c); },
            remove(c) { this._set.delete(c); },
            contains(c) { return this._set.has(c); }
        },
        appendChild() {}
    },
    addEventListener() {}
};

/* ---------------- SeLoader 桩：读真实工程文件 ---------------- */

const fileMap = new Map();
for (const f of fs.readdirSync(dataDir)) {
    if (!f.endsWith('.json') || f.endsWith('.bak')) continue;
    const raw = fs.readFileSync(path.join(dataDir, f), 'utf8');
    if (raw.trim()) fileMap.set('data/' + f, raw);
}

globalThis.SeLoader = {
    fileCount: fileMap.size,
    exists: (p) => fileMap.has(p),
    async pickFolder() {},
    async loadJSON(p) {
        if (!fileMap.has(p)) throw new Error('找不到文件: ' + p);
        return JSON.parse(fileMap.get(p));
    },
    async loadImage(p) {
        return { src: p, width: 256, height: 320, complete: true };
    }
};

/* ---------------- 加载播放器模块 ---------------- */

const jsDir = new URL('../../player/', import.meta.url);
const modules = [
    'core/SeConfig.js', 'map/SeTileset.js', 'map/SeMap.js', 'render/SeCamera.js', 'actor/SeEvent.js',
    'render/SeRenderer.js', 'input/SeInput.js', 'actor/SePlayer.js', 'ui/SeUI.js', 'input/SeTouch.js',
    'ui/SeRuntimeUI.js', 'command/PhotoModel.js', 'command/DialogModel.js', 'command/SeCommand.js',
    'command/SeInterpreter.js', 'core/SeRunner.js'
];
for (const m of modules) {
    const src = fs.readFileSync(new URL(m, jsDir), 'utf8');
    (0, eval)(src);
}

/* ---------------- 内存里的地图（模拟编辑器 state.current） ---------------- */

function decodeRLE(rle, total) {
    const out = new Int32Array(total);
    let i = 0;
    for (let k = 0; k + 1 < rle.length; k += 2) {
        const val = rle[k];
        const cnt = rle[k + 1];
        for (let j = 0; j < cnt && i < total; j++) out[i++] = val;
    }
    while (i < total) out[i++] = -1;
    return out;
}

const infos = JSON.parse(fileMap.get('data/mapinfos.json')).MapList;
const info = infos.find((m) => m.MapID === 12) || infos[0];
const raw = JSON.parse(fileMap.get('data/' + (info.MapPath || `map${info.MapID}.json`)));
const total = raw.Width * raw.Height;
const layers = (raw.md || []).map((r) => decodeRLE(r, total));
while (layers.length < 3) layers.push(new Int32Array(total).fill(-1));

const map = {
    id: raw.MapID,
    name: info.MapName,
    width: raw.Width,
    height: raw.Height,
    tilesetId: raw.TileID,
    layers,
    events: (raw.MapEventList || []).map((ev) => ({
        id: ev.Id,
        name: ev.Name || `Ev${ev.Id}`,
        x: ev.Pos % raw.Width,
        y: Math.floor(ev.Pos / raw.Width),
        pages: ev.PageList || []
    })),
    tileset: null // play 链路走 SeTileset，不需要编辑器里的 ts
};

// 图块组要先加载，通行判断才有数据（play.js 启动时会再加载一次，幂等）
await SeTileset.load('data/tilesets.json');

// 找一个可站立点（顶层图块任一方向可通行）
function walkable(x, y) {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false;
    const idx = y * map.width + x;
    let tile = -1;
    for (let l = layers.length - 1; l >= 0; l--) {
        const v = layers[l][idx];
        if (v >= 0) { tile = v; break; }
    }
    if (tile < 0) return true;
    for (const d of ['up', 'right', 'down', 'left']) {
        if (SeTileset.isPassable(map.tilesetId, tile, d)) return true;
    }
    return false;
}

let start = { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
outer:
for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
        if (walkable(x, y)) { start = { x, y }; break outer; }
    }
}

globalThis.EditorBridge = {
    getPlayContext: () => ({ map, x: start.x, y: start.y, mapName: map.name })
};

/* ---------------- 加载 play.js ---------------- */

const playSrc = fs.readFileSync(new URL('../js/play.js', import.meta.url), 'utf8');
(0, eval)(playSrc);

/* ---------------- 开跑 ---------------- */

const errors = [];
const origError = console.error;
console.error = (...a) => { errors.push(a.join(' ')); origError(...a); };

// 用一组「按下的键」替换真实键盘状态，方便脚本化操作
const held = new Set();
SeInput.isPressed = (k) => held.has(String(k).toUpperCase());
SeInput.consume = (k) => { const u = String(k).toUpperCase(); if (held.has(u)) { held.delete(u); return true; } return false; };
SeInput.getDirection = () => null;
function press(k) { held.add(String(k).toUpperCase()); }

let frameNo = 0;
function tick(n) {
    for (let i = 0; i < n; i++) {
        frameNo++;
        const cbs = rafQueue.splice(0, rafQueue.length);
        for (const cb of cbs) cb(frameNo * 34);
    }
}
const settle = () => new Promise((r) => setTimeout(r, 30));

await globalThis.Playtest.start();
const booted = globalThis.Playtest.isReady();

const checks = [];
checks.push(['启动就绪', booted === true]);
checks.push(['试玩启动进入标题页', SeRuntimeUI.getMode() === 'title']);
checks.push(['标题页选项为 开始/读取/退出', SeRuntimeUI.getTitleItems().map((x) => x.label).join('/') === '开始/读取/退出']);
checks.push(['标题页阻塞世界', SeRuntimeUI.isWorldBlocked() === true]);

// 标题 → 开始：应回到试玩插入点
tick(3);
press('A');
tick(4);
await settle();
const posAfterStart = SePlayer.getPosition();
checks.push(['开始后进入游戏', SeRuntimeUI.getMode() === 'game']);
checks.push(['开始后回到试玩起点', Math.abs(posAfterStart.x - start.x) <= 1 && Math.abs(posAfterStart.y - start.y) <= 1]);
checks.push(['开始后地图仍是试玩地图', SeMap.getMapId() === map.id]);

// 游戏 → X 开菜单 → 选中退出 → 返回标题
tick(3);
// 地图上可能自动触发事件/对话：先按 A 把命令走完
for (let i = 0; i < 30 && (SeCommand.isRunning() || SeUI.hasElements()); i++) {
    press('A');
    tick(4);
    await settle();
}
held.clear();
press('X');
tick(3);
checks.push(['X 打开菜单', SeRuntimeUI.getMode() === 'menu']);
checks.push(['菜单第一项为背包', SeRuntimeUI.getMenuItems()[0].label === '背包']);
for (let i = 0; i < 4; i++) {
    press('down');
    tick(2);
}
press('A');
tick(3);
checks.push(['进入退出面板', SeRuntimeUI.getMode() === 'quit']);
checks.push(['退出面板含返回标题与退出应用', SeRuntimeUI.getQuitItems().map((x) => x.label).join('/') === '返回标题/退出应用']);
press('A');
tick(4);
await settle();
checks.push(['返回标题', SeRuntimeUI.getMode() === 'title']);
checks.push(['返回标题后重置到试玩起点', Math.abs(SePlayer.getPosition().x - start.x) <= 1 && Math.abs(SePlayer.getPosition().y - start.y) <= 1]);

// 标题 → 再次开始
tick(3);
press('A');
tick(4);
await settle();
checks.push(['再次开始进入游戏', SeRuntimeUI.getMode() === 'game']);

// 驱动几帧确认画面仍在绘制
const ctx = el('playCanvas')._ctx;
const origDraw = ctx.drawImage;
let drawn = 0;
ctx.drawImage = (...a) => { drawn++; return origDraw(...a); };
tick(5);
checks.push(['驱动帧后仍在绘制', drawn > 0]);
checks.push(['过程无报错', errors.length === 0]);

console.log('--- 最终状态 ---');
console.log('模式:', SeRuntimeUI.getMode(), '玩家:', SePlayer.getPosition(), '起点:', `(${start.x}, ${start.y})`);
console.log('地图:', map.name, `${map.width}×${map.height}`);
console.log('渲染调用:', drawn);

// 关闭
globalThis.Playtest.stop();

setTimeout(() => {
    console.log('\n--- 关闭后 ---');
    console.log('浮层隐藏:', el('playOverlay').classList.contains('hidden'));
    console.log('输入已关:', !SeInput.isActive());
    console.log('body.playing 已移除:', !document.body.classList.contains('playing'));
    checks.push(['关闭后浮层隐藏', el('playOverlay').classList.contains('hidden')]);
    checks.push(['关闭后输入停用', !SeInput.isActive()]);
    checks.push(['画布为 512×320', el('playCanvas').width === 512 && el('playCanvas').height === 320]);
    checks.push(['关闭后标题页不再显示', SeRuntimeUI.getMode() === 'none']);
    if (errors.length) console.log('\n捕获到的错误:\n' + errors.join('\n'));

    let ok = true;
    for (const [label, pass] of checks) {
        console.log(`${pass ? '✅' : '❌'} ${label}`);
        if (!pass) ok = false;
    }
    process.exit(ok ? 0 : 1);
}, 50);
