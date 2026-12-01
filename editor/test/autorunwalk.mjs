/**
 * autorunwalk.mjs — 自动事件等待期间玩家可以走，而且必须走完整格
 *
 * 真实 SeEvent + SeCommand + SeInterpreter + SePlayer：
 *   自动事件（Execute=4）里放「等待 30 帧」，玩家按住右。
 *   预期：等待帧里起步；一格走完才停；非等待帧不起步。
 *
 * 运行：node editor/test/autorunwalk.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const SE = path.join(ROOT, 'js');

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
for (const f of ['SeCommand.js', 'SeInterpreter.js', 'SeEvent.js', 'SePlayer.js']) {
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
    { type: 'MoreModel', layer: 0, parm: [0, 30, 0] },
    { type: 'VariableModel', layer: 0, parm: [0, 1, 0, 0, 1, 0] },
])] }]);

const startX = sandbox.SePlayer.getPosition().x;
let movedAtSomePoint = false;
let fractionStops = 0;

for (let i = 0; i < 45; i++) {
    sandbox.SePlayer.update();
    sandbox.SeEvent.update();
    if (sandbox.SePlayer.isMoving()) movedAtSomePoint = true;
    else {
        const pp = sandbox.SePlayer.getPixelPosition();
        if (pp.px % 32 !== 0 || pp.py % 32 !== 0) fractionStops++;
    }
    await new Promise((r) => setTimeout(r, 0));
}

const endX = sandbox.SePlayer.getPosition().x;
ok('自动事件等待期间玩家确实移动了', endX > startX, `${startX} → ${endX}`);
ok('至少在等待帧起步过一次', movedAtSomePoint);
ok('没有停在地图格中间（每格走完）', fractionStops === 0, 'fractionStops=' + fractionStops);
ok('45 帧内不会一直连走（非等待帧被拦住）', endX - startX <= 4, `走了 ${endX - startX} 格`);
ok('自动事件仍在循环（变量在涨）', sandbox.SeInterpreter.getVar(0) >= 1, 'var0=' + sandbox.SeInterpreter.getVar(0));

console.log(`\nautorunwalk: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
