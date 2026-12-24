/**
 * inputreset.mjs — 传送后的输入状态重置
 *   reset() 清掉瞬态标记但保留仍然按住的键；松开后不会因系统连发复活。
 *
 * 运行：node editor/test/inputreset.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

const listeners = {};
const sandbox = { console: { log() {}, warn() {}, error() {} }, Set, Math, Object };
sandbox.window = sandbox;
sandbox.SeConfig = {
    GAME_KEYS: ['up', 'down', 'left', 'right', 'A', 'B', 'X', 'Y'],
    KEY_MAPPING: {
        up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
        left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
        A: ['KeyZ', 'Enter', 'Space'], B: ['KeyX', 'Escape'], X: ['KeyC'], Y: ['KeyV'],
    },
};
sandbox.addEventListener = (name, fn) => {
    (listeners[name] = listeners[name] || []).push(fn);
};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'player', 'input', 'SeInput.js'), 'utf8'), sandbox);
const SeInput = sandbox.SeInput;
SeInput.init();

const fire = (name, event) => { (listeners[name] || []).forEach((fn) => fn(event)); };
const key = (code, repeat) => ({ code, repeat: !!repeat, preventDefault() {} });

fire('keydown', key('KeyD'));
SeInput.update();
ok('按下右方向后 held = right', SeInput.getDirection() === 'right');

SeInput.reset();
ok('reset 仍保留按住的方向（不松手传送后继续走）', SeInput.getDirection() === 'right' && SeInput.isHeld('right'));

fire('keyup', key('KeyD'));
SeInput.update();
ok('松开后方向消失', SeInput.getDirection() === null && !SeInput.isHeld('right'));

fire('keydown', key('KeyD', true));
SeInput.update();
ok('系统连发（repeat）不会重新激活按键', SeInput.getDirection() === null);

// 松开后重新按下（非 repeat）应当正常恢复
fire('keydown', key('KeyD', false));
SeInput.update();
ok('松开后重新按下可恢复行走输入', SeInput.getDirection() === 'right');

console.log(`\ninputreset: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
