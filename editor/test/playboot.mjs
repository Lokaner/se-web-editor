/**
 * playboot.mjs — 试玩启动链路的无头冒烟测试
 *
 * 用真实的播放器模块（player/Se*.js）+ 真实工程数据，模拟 DOM/Canvas，
 * 跑完 Playtest.start() 的整条 boot 链，再驱动几帧，最后 stop()。
 *
 * 用法：node editor/test/playboot.mjs "<data 目录>"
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
    'command/PhotoModel.js', 'command/DialogModel.js', 'command/SeCommand.js', 'command/SeInterpreter.js', 'core/SeRunner.js'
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

await globalThis.Playtest.start();
const booted = globalThis.Playtest.isReady();

console.log('--- 启动后 ---');
console.log('就绪:', booted);
console.log('起点:', `(${start.x}, ${start.y})`, '玩家:', SePlayer.getPosition());
console.log('地图:', map.name, `${map.width}×${map.height}`, '事件:', map.events.length);
console.log('画布:', el('playCanvas').width, '×', el('playCanvas').height);
console.log('状态栏:', el('playStatus').textContent);

// 驱动 3 帧
let drawn = 0;
const ctx = el('playCanvas')._ctx;
const origDraw = ctx.drawImage;
ctx.drawImage = (...a) => { drawn++; return origDraw(...a); };

for (let i = 1; i <= 5; i++) {
    const cbs = rafQueue.splice(0, rafQueue.length);
    for (const cb of cbs) cb(i * 34);
}

const playerPos = SePlayer.getPosition();

// 关闭
globalThis.Playtest.stop();

setTimeout(() => {
    console.log('\n--- 关闭后 ---');
    console.log('浮层隐藏:', el('playOverlay').classList.contains('hidden'));
    console.log('输入已关:', !SeInput.isActive());
    console.log('body.playing 已移除:', !document.body.classList.contains('playing'));
    console.log('渲染调用:', drawn);

    const checks = [
        ['启动就绪', booted === true],
        ['启动无报错', errors.length === 0],
        ['玩家在起点附近', Math.abs(playerPos.x - start.x) <= 1 && Math.abs(playerPos.y - start.y) <= 1],
        ['画布为 512×320', el('playCanvas').width === 512 && el('playCanvas').height === 320],
        ['驱动帧后确实绘制了图块/精灵', drawn > 0],
        ['关闭后浮层隐藏', el('playOverlay').classList.contains('hidden')],
        ['关闭后输入停用', !SeInput.isActive()],
        ['SeCommand.reset 存在', typeof SeCommand.reset === 'function']
    ];

    let ok = true;
    for (const [label, pass] of checks) {
        console.log(`${pass ? '✅' : '❌'} ${label}`);
        if (!pass) ok = false;
    }
    if (errors.length) console.log('\n捕获到的错误:\n' + errors.join('\n'));
    process.exit(ok ? 0 : 1);
}, 50);
