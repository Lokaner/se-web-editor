/**
 * moveblock.mjs — 阻塞事件期间的行走语义
 *
 *   - 阻塞事件（自动 / 接触 / 交互 / 公共事件）执行期间：不接受新的行走输入
 *   - 已经开始的一格必须完整走完，事件中途开始阻塞也不卡半格
 *   - 解除阻塞后，按住方向才继续连走
 *
 * 运行：node editor/test/moveblock.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SE = path.join(ROOT, 'player');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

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
    DIR_VEC: { down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 }, up: { dx: 0, dy: -1 } },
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
vm.runInContext(fs.readFileSync(path.join(SE, 'actor/SePlayer.js'), 'utf8'), sandbox, { filename: 'SePlayer.js' });
const P = sandbox.SePlayer;

await P.init({ role: [0], StartPos: 0 }, [{ id: 0, name: '测试', path: '' }]);
P.setPosition(5, 6, 'down');

/* ---------- 1. 阻塞 + 等待帧：不接收输入 ---------- */
cmd.running = true;
cmd.waiting = true;
for (let i = 0; i < 10; i++) P.update();
ok('等待帧：位置不变', P.getPosition().x === 5 && P.getPosition().y === 6, JSON.stringify(P.getPosition()));
ok('等待帧：不进入移动状态', P.isMoving() === false);
ok('等待帧：走路动画清零', P.isWalking() === false);

/* ---------- 2. 阻塞 + 非等待帧：同样不接收输入 ---------- */
cmd.waiting = false;
for (let i = 0; i < 10; i++) P.update();
ok('非等待帧：位置不变', P.getPosition().x === 5 && P.getPosition().y === 6, JSON.stringify(P.getPosition()));
ok('非等待帧：不起步', P.isMoving() === false);
ok('非等待帧：走路动画清零', P.isWalking() === false);

/* ---------- 3. 已在走的格子：事件中途阻塞也要走完 ---------- */
P.setPosition(5, 6, 'down');
input.dir = 'right';
cmd.running = false;
P.update(); // 空闲起步
ok('起步成功', P.isMoving() === true);

cmd.running = true;
cmd.waiting = true;
P.update();
ok('阻塞后：仍在走这一格', P.isMoving() === true);
ok('阻塞后：动画还在播', P.isWalking() === true);

for (let i = 0; i < 9; i++) P.update();
ok('一整格走完：位置 +1', P.getPosition().x === 6 && P.getPosition().y === 6, JSON.stringify(P.getPosition()));
ok('走完后：不连走', P.isMoving() === false);
ok('走完后：动画回到站立', P.isWalking() === false);
const arrivedCell = P.consumeWalkArrival();
ok('普通行走到达记录走进的格子', arrivedCell && arrivedCell.x === 6 && arrivedCell.y === 6);
ok('到达记录读取一次后清空', P.consumeWalkArrival() === null);

/* ---------- 4. 仍在阻塞：按住方向也不会多走 ---------- */
for (let i = 0; i < 20; i++) P.update();
ok('阻塞中：位置保持不变', P.getPosition().x === 6, JSON.stringify(P.getPosition()));

/* ---------- 5. 解除阻塞：按键恢复连走 ---------- */
cmd.running = false;
cmd.waiting = false;
P.update();
ok('解除阻塞后：同方向开始移动', P.isMoving() === true);
ok('解除阻塞后：走路动画恢复', P.isWalking() === true);

/* ---------- 6. 阻塞 + 无方向键：不起步 ---------- */
P.setPosition(8, 6, 'down');
ok('传送 setPosition 清空行走到达记录', P.consumeWalkArrival() === null);
input.dir = null;
cmd.running = true;
for (let i = 0; i < 5; i++) P.update();
ok('阻塞且无输入：不起步', P.isMoving() === false && P.getPosition().x === 8);

/* ---------- 7. 跳跃落地不算“走进” ---------- */
P.setPosition(5, 6, 'down');
input.dir = null;
ok('startJump 起跳', P.startJump(7, 6) === true);
for (let i = 0; i < 20 && P.isMoving(); i++) P.update();
ok('跳跃落地后不再移动', P.isMoving() === false);
ok('跳跃落地不记录 walkArrival', P.consumeWalkArrival() === null);

console.log(`\nmoveblock: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
