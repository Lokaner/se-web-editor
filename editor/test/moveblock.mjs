/**
 * moveblock.mjs — 阻塞事件期间的行走语义
 *
 * 原版行为：
 *   - 事件执行中，只有「等待帧」发出的行走信号才被处理
 *   - 一旦起步，这一格必须完整走完（即使事件在途中恢复执行）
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

const sandbox = { console, Math, Number, Promise, Map, Set, JSON, setTimeout, Date, performance };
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
sandbox.SeMap = { getWidth: () => 20, getHeight: () => 15, canMove: () => true };
const input = { dir: 'right' };
sandbox.SeInput = { getDirection: () => input.dir, isPressed: () => false, consume: () => {} };
const cmd = { running: false, waiting: false };
sandbox.SeCommand = {
    isRunning: () => cmd.running,
    isWaiting: () => cmd.running && cmd.waiting,
};

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(SE, 'SePlayer.js'), 'utf8'), sandbox, { filename: 'SePlayer.js' });
const P = sandbox.SePlayer;

await P.init({ role: [0], StartPos: 0 }, [{ id: 0, name: '测试', path: '' }]);
P.setPosition(5, 6, 'down');

/* ---------- 1. 阻塞的非等待帧：不接收行走信号 ---------- */
cmd.running = true;
cmd.waiting = false;
for (let i = 0; i < 10; i++) P.update();
ok('非等待帧：位置不变', P.getPosition().x === 5 && P.getPosition().y === 6, JSON.stringify(P.getPosition()));
ok('非等待帧：不进入移动状态', P.isMoving() === false);
ok('非等待帧：走路动画清零', P.isWalking() === false);

/* ---------- 2. 等待帧：起步一格，且必须走完整一格 ---------- */
cmd.waiting = true;
P.update();                       // 等待帧 → 起步
ok('等待帧：开始移动', P.isMoving() === true);
ok('等待帧：走路动画开始', P.isWalking() === true);

// 走到一半，事件恢复执行（等待结束）
cmd.waiting = false;
P.update();
P.update();
ok('等待结束后：仍在走这一格', P.isMoving() === true);
ok('等待结束后：走路动画没有清零', P.isWalking() === true);

// 再走几帧直到完成（1/9 每帧，共需 9 帧）
for (let i = 0; i < 9; i++) P.update();
ok('一整格走完：位置 +1', P.getPosition().x === 6 && P.getPosition().y === 6, JSON.stringify(P.getPosition()));
ok('走完后：不再连走', P.isMoving() === false);
ok('走完后：动画回到站立', P.isWalking() === false);

/* ---------- 3. 继续阻塞：不会自动多走 ---------- */
for (let i = 0; i < 10; i++) P.update();
ok('继续阻塞：位置保持不变', P.getPosition().x === 6, JSON.stringify(P.getPosition()));

/* ---------- 4. 解除阻塞：按键恢复连走 ---------- */
cmd.running = false;
P.update();
ok('解除阻塞后：同方向开始移动', P.isMoving() === true);
ok('解除阻塞后：走路动画恢复', P.isWalking() === true);

/* ---------- 5. 等待帧但没有方向键：不起步 ---------- */
P.setPosition(8, 6, 'down');
input.dir = null;
cmd.running = true;
cmd.waiting = true;
for (let i = 0; i < 5; i++) P.update();
ok('等待帧无输入：不起步', P.isMoving() === false && P.getPosition().x === 8);

console.log(`\nmoveblock: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
