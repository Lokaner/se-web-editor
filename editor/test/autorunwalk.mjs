/**
 * autorunwalk.mjs — 自动事件（Execute=4）期间的行走窗口
 *
 * 原版语义：
 *   - 事件停在「等待 N 帧」时，行走信号不被处理（人不动、动画清零）；
 *   - 等待之外（事件正在执行指令的帧）接受行走信号，并且必须走完整一格。
 *
 * 真实 SeEvent + SeCommand + SeInterpreter + SePlayer：
 *   自动事件 = [等待 40 帧, 变量 +1]，循环执行；玩家按住右。
 *
 * 运行：node editor/test/autorunwalk.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SE = path.join(ROOT, 'player');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

const sandbox = { console, Math, Number, Promise, Map, Set, JSON, setTimeout, Date, performance };
sandbox.requestAnimationFrame = (fn) => setTimeout(fn, 0);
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
sandbox.SeMap = { getWidth: () => 20, getHeight: () => 15, getMapId: () => 0, canMove: () => true };
const input = { dir: 'right' };
sandbox.SeInput = { getDirection: () => input.dir, isPressed: () => false, consume: () => {} };
sandbox.SeUI = { LOGICAL_WIDTH: 512, LOGICAL_HEIGHT: 320, addElement() {}, removeElement() {} };
sandbox.SeCamera = { setTarget() {}, setSmoothness() {}, reset() {}, getPosition: () => ({ x: 0, y: 0 }) };

vm.createContext(sandbox);
for (const f of ['command/SeCommand.js', 'command/SeInterpreter.js', 'actor/SeEvent.js', 'actor/SePlayer.js']) {
    vm.runInContext(fs.readFileSync(path.join(SE, f), 'utf8'), sandbox, { filename: f });
}

sandbox.SeInterpreter.init({ Variables: [0], Switches: [0] });
await sandbox.SePlayer.init({ role: [0], StartPos: 0 }, [{ id: 0, name: 't', path: '' }]);
sandbox.SePlayer.setPosition(2, 2, 'down');

const page = (execute, list) => ({
    Execute: execute, Pass: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
    FreezeDir: 0, TopLayer: 0, run: 0, idle: 0, MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
    HeadIndex: 0, HeadPath: '', CommandList: list,
});

await sandbox.SeEvent.load([{ Id: 1, Name: '自动', Pos: 0, PageList: [page(4, [
    { type: 'MoreModel', layer: 0, parm: [0, 40, 0] },
    { type: 'VariableModel', layer: 0, parm: [0, 1, 0, 0, 1, 0] },
])] }]);

const frame = async () => {
    sandbox.SePlayer.update();
    sandbox.SeEvent.update();
    await new Promise((r) => setTimeout(r, 0));
};

// 先让自动事件真正跑起来（进入第一段等待）
for (let i = 0; i < 6; i++) await frame();
ok('自动事件已在运行', sandbox.SeCommand.isRunning() === true);
ok('自动事件处在等待帧', sandbox.SeCommand.isWaiting() === true);

// 等待窗口内：不动、不播走路动画
// （等待开始前可能已经起步了一格，先让它走完，再观察）
for (let i = 0; i < 20 && (sandbox.SePlayer.isMoving() || !sandbox.SeCommand.isWaiting()); i++) await frame();
const waitStartX = sandbox.SePlayer.getPosition().x;
for (let i = 0; i < 10; i++) await frame();
ok('等待帧：位置不变', sandbox.SePlayer.getPosition().x === waitStartX, JSON.stringify(sandbox.SePlayer.getPosition()));
ok('等待帧：走路动画不播', sandbox.SePlayer.isWalking() === false);
ok('等待帧：没有停在半格', sandbox.SePlayer.isMoving() === false);

// 自动事件循环执行期间：玩家完全不能起步
const startX = sandbox.SePlayer.getPosition().x;
let everMoving = false;
let everWalking = false;
let fractionStops = 0;
for (let i = 0; i < 150; i++) {
    await frame();
    if (sandbox.SePlayer.isMoving()) everMoving = true;
    if (sandbox.SePlayer.isWalking()) everWalking = true;
    if (!sandbox.SePlayer.isMoving()) {
        const pp = sandbox.SePlayer.getPixelPosition();
        if (pp.px % 32 !== 0 || pp.py % 32 !== 0) fractionStops++;
    }
}
const endX = sandbox.SePlayer.getPosition().x;
ok('自动事件持续循环（变量在涨）', sandbox.SeInterpreter.getVar(0) >= 2, 'var0=' + sandbox.SeInterpreter.getVar(0));
ok('自动事件期间：位置不变', endX === startX, `${startX} → ${endX}`);
ok('自动事件期间：从未起步', everMoving === false);
ok('自动事件期间：走路动画不播', everWalking === false);
ok('没有停在地图格中间', fractionStops === 0, 'fractionStops=' + fractionStops);

console.log(`\nautorunwalk: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
