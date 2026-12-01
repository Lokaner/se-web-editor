/**
 * moveblock.mjs — 自动事件执行期间玩家必须无法移动
 *
 * 直接加载真实的 js/SePlayer.js，桩掉 SeInput / SeMap / SeCommand：
 *   1. SeCommand.isRunning() === true（自动事件正在跑，包括它在等待）→ update() 不移动、不播走路动画
 *   2. 解除阻塞 → 同样的按键会开始移动
 *
 * 运行：node editor/test/moveblock.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SE = path.join(ROOT, 'js');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

const DIR_VEC = { down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 }, up: { dx: 0, dy: -1 } };

const sandbox = { console, Math, Number, Promise, Map, Set, JSON, setTimeout, Date, performance, requestAnimationFrame: (fn) => setTimeout(fn, 16) };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

sandbox.SeConfig = {
    TILE_SIZE: 32,
    PATH: { character: 'image/character/' },
    FOOT_OFFSET: 4,
    ANIM_FRAME_COUNT: 4,
    ANIM_FRAME_DURATION: [0, 1 / 12, 1 / 9, 1 / 6, 1 / 4, 1 / 2.4],
    DIR_ROW: { down: 0, left: 1, right: 2, up: 3 },
    SPEED_LEVELS: { 1: 1 / 12, 2: 1 / 9, 3: 1 / 6, 4: 1 / 4, 5: 1 / 2.4 },
    DEFAULT_SPEED_LEVEL: 2,
    DIR_VEC,
};
sandbox.SeLoader = { loadImage: async () => ({ width: 128, height: 128 }) };
sandbox.SeMap = {
    getWidth: () => 20,
    getHeight: () => 15,
    canMove: () => true,
};
const input = { dir: 'right' };
sandbox.SeInput = {
    getDirection: () => input.dir,
    isPressed: () => false,
    consume: () => {},
};
const cmd = { running: false };
sandbox.SeCommand = {
    isRunning: () => cmd.running,
};

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(SE, 'SePlayer.js'), 'utf8'), sandbox, { filename: 'SePlayer.js' });
const P = sandbox.SePlayer;

await P.init({ role: [0], StartPos: 0 }, [{ id: 0, name: '测试', path: '' }]);
P.setPosition(5, 6, 'down');

/* ---------- 1. 阻塞中：按键不动 ---------- */
cmd.running = true;
for (let i = 0; i < 10; i++) P.update();

ok('自动事件执行中：位置不变', P.getPosition().x === 5 && P.getPosition().y === 6,
    `(${P.getPosition().x},${P.getPosition().y})`);
ok('自动事件执行中：不进入移动状态', P.isMoving() === false);
ok('自动事件执行中：走路动画被清零', P.isWalking() === false);

/* ---------- 2. 解除阻塞：同样的按键开始移动 ---------- */
cmd.running = false;
P.update();
ok('解除阻塞后：同方向按键开始移动', P.isMoving() === true);

/* ---------- 3. 再来一次阻塞：位移冻结 ---------- */
cmd.running = true;
const pp = P.getPixelPosition();
for (let i = 0; i < 10; i++) P.update();
const pp2 = P.getPixelPosition();
ok('再次阻塞：像素位置冻结不再推进', pp.x === pp2.x && pp.y === pp2.y,
    `(${pp.x},${pp.y}) → (${pp2.x},${pp2.y})`);

console.log(`\nmoveblock: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
