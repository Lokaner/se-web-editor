/**
 * touch.mjs — SeTouch 隐藏输入 / 释放触摸键回归测试
 * 覆盖：setHidden 后不绘制、不响应鼠标/触摸；隐藏与失活时释放已按键位；恢复后重新响应
 * 用法：node editor/test/touch.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
globalThis.window = globalThis;

const results = [];
const ok = (name, cond, extra) => results.push([name, !!cond, extra]);

const listeners = {};
window.addEventListener = (type, fn) => { listeners[type] = fn; };

let clears = 0, images = 0;
const ctx = {
    imageSmoothingEnabled: false,
    clearRect() { clears++; },
    save() {}, restore() {}, translate() {}, scale() {},
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {},
    drawImage() { images++; }
};
const canvas = {
    width: 0, height: 0, style: {},
    getContext() { return ctx; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 512, height: 320 }; }
};
globalThis.document = { getElementById: (id) => (id === 'touchCanvas' ? canvas : null) };
globalThis.SeLoader = { loadImage: async () => ({ width: 512, height: 512 }) };

const inputCalls = [];
const inputState = {};
globalThis.SeInput = {
    setTouchButton(name, down) {
        inputCalls.push([name, down]);
        inputState[name] = down;
    }
};

const layout = {
    dpad: { x: 30, y: 200, size: 140 },
    buttons: [
        { key: 'A', x: 400, y: 300, w: 56, h: 56, skin: 'btnA' },
        { key: 'B', x: 330, y: 270, w: 56, h: 56, skin: 'btnB' },
        { key: 'X', x: 400, y: 230, w: 56, h: 56, skin: 'btnX' },
        { key: 'Y', x: 470, y: 270, w: 56, h: 56, skin: 'btnY' }
    ]
};
globalThis.SeConfig = {
    VIEW_WIDTH: 512,
    VIEW_HEIGHT: 320,
    TOUCH: {
        dpad: layout.dpad,
        buttons: layout.buttons,
        rippleDuration: 10,
        rippleScale: 1.5,
        rippleAlpha: 0.5,
        pressScale: 0.9,
        pressLerp: 0.3
    },
    UI_TILES: {
        skin: 'skin',
        dpadSkin: [0, 0, 222, 222],
        btnA: [112, 224, 110, 110],
        btnB: [112, 336, 110, 110],
        btnX: [0, 224, 110, 110],
        btnY: [0, 336, 110, 110]
    },
    getTouchLayout: () => layout
};

(0, eval)(fs.readFileSync(path.join(root, 'player/input/SeTouch.js'), 'utf8'));

SeTouch.init('touchCanvas');
await SeTouch.loadSkin();
ok('初始化画布尺寸', canvas.width === 512 && canvas.height === 320);
ok('初始化绑定鼠标/触摸监听', typeof listeners.mousedown === 'function' &&
    typeof listeners.mouseup === 'function' &&
    typeof listeners.touchstart === 'function' &&
    typeof listeners.touchend === 'function');

// 普通状态绘制会画出贴图
images = 0;
clears = 0;
SeTouch.draw();
ok('普通状态绘制贴图', clears === 1 && images > 0, { clears, images });

// 普通状态点击 A 键（鼠标）
const ax = 400 + 28, ay = 300 + 28;
listeners.mousedown({ clientX: ax, clientY: ay });
ok('普通状态鼠标按下 A 键', inputCalls.some((c) => c[0] === 'A' && c[1] === true));

// 隐藏：立即释放按住的键，且不再绘制/响应
SeTouch.setHidden(true);
ok('隐藏标记生效', SeTouch.isHidden() === true);
ok('隐藏时释放已按住的 A 键', inputCalls.some((c) => c[0] === 'A' && c[1] === false));
inputCalls.length = 0;
images = 0;
clears = 0;
SeTouch.draw();
ok('隐藏时只清屏不绘制', clears === 1 && images === 0, { clears, images });
listeners.mousedown({ clientX: ax, clientY: ay });
listeners.mouseup({ clientX: ax, clientY: ay });
listeners.touchstart({
    preventDefault() {},
    changedTouches: [{ identifier: 1, clientX: ax, clientY: ay }]
});
ok('隐藏时鼠标/触摸不再触发按键', inputCalls.length === 0, inputCalls);

// 恢复显示后重新可用
SeTouch.setHidden(false);
inputCalls.length = 0;
listeners.mousedown({ clientX: ax, clientY: ay });
ok('恢复后鼠标按下 A 键', inputCalls.some((c) => c[0] === 'A' && c[1] === true));
images = 0;
SeTouch.draw();
ok('恢复后重新绘制贴图', images > 0, { images });
listeners.mouseup({ clientX: ax, clientY: ay });
ok('鼠标松开释放 A 键', inputCalls.some((c) => c[0] === 'A' && c[1] === false) === true);

// 触摸：多点按下 → 隐藏释放 → touchend 不再重复触发
inputCalls.length = 0;
const cx = 30 + 70, cy = 200 + 70; // dpad 中心偏下 → down
listeners.touchstart({
    preventDefault() {},
    changedTouches: [{ identifier: 2, clientX: cx, clientY: cy + 40 }]
});
ok('触摸按下方向键 down', inputCalls.some((c) => c[0] === 'down' && c[1] === true));
SeTouch.setHidden(true);
inputCalls.length = 0;
listeners.touchend({
    preventDefault() {},
    changedTouches: [{ identifier: 2, clientX: cx, clientY: cy + 40 }]
});
ok('隐藏后 touchend 不再重复释放', inputCalls.length === 0, inputCalls);
SeTouch.setHidden(false);

// setActive(false) 释放按键并阻止输入
inputCalls.length = 0;
listeners.mousedown({ clientX: ax, clientY: ay });
SeTouch.setActive(false);
ok('失活时释放 A 键', inputCalls.some((c) => c[0] === 'A' && c[1] === false));
inputCalls.length = 0;
listeners.mousedown({ clientX: ax, clientY: ay });
ok('失活后不再响应输入', inputCalls.length === 0, inputCalls);
SeTouch.setActive(true);

// reset 清掉按住状态
inputCalls.length = 0;
listeners.mousedown({ clientX: ax, clientY: ay });
SeTouch.reset();
ok('reset 释放按住键', inputCalls.some((c) => c[0] === 'A' && c[1] === false));

// alpha 0 同样不绘制
SeTouch.setVisualAlpha(0);
images = 0;
clears = 0;
SeTouch.draw();
ok('alpha 为 0 时只清屏', clears === 1 && images === 0, { clears, images });
SeTouch.setVisualAlpha(0.5);

let failed = 0;
for (const [name, pass] of results) {
    console.log(`${pass ? '✅' : '❌'} ${name}`);
    if (!pass) failed++;
}
console.log(`\n${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
