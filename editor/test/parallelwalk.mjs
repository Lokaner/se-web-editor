/**
 * parallelwalk.mjs — 并行事件执行期间玩家必须能正常走路、动画不冻结
 *
 * 覆盖两件事：
 *   1. 并行事件（Execute=3）带「等待」时，玩家仍然移动、走路动画持续
 *   2. 很长的并行指令会分帧执行（不会整段挤在一帧里把画面卡住）
 *
 * 用真实 player/actor/SeEvent.js + SePlayer.js 与 player/command/SeCommand.js + SeInterpreter.js，桩掉渲染/资源/输入。
 * 运行：node editor/test/parallelwalk.mjs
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

function makeSandbox() {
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
    sandbox.__input = input;
    return sandbox;
}

const page = (execute, list) => ({
    Execute: execute, Pass: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0, TriggerInward: -1,
    FreezeDir: 0, TopLayer: 0, run: 0, idle: 0, MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
    HeadIndex: 0, HeadPath: '', CommandList: list,
});

async function tick(S, n = 1) {
    for (let i = 0; i < n; i++) {
        S.SePlayer.update();
        S.SeEvent.update();
        await new Promise((r) => setTimeout(r, 0));
    }
}

/* ---------- 1. 并行事件带等待：玩家照常走 ---------- */
{
    const S = makeSandbox();
    S.SeInterpreter.init({ Variables: [0, 0], Switches: [0] });
    await S.SePlayer.init({ role: [0], StartPos: 0 }, [{ id: 0, name: 't', path: '' }]);
    S.SePlayer.setPosition(2, 2, 'down');

    await S.SeEvent.load([{ Id: 1, Name: '并行', Pos: 1 * 20 + 5, PageList: [page(3, [
        { type: 'MoreModel', layer: 0, parm: [0, 3, 0] },
        { type: 'VariableModel', layer: 0, parm: [0, 1, 0, 0, 1, 0] },
    ])] }]);

    const startX = S.SePlayer.getPosition().x;
    let walking = 0;
    let blocking = 0;
    for (let i = 0; i < 40; i++) {
        S.SePlayer.update();
        S.SeEvent.update();
        if (S.SePlayer.isWalking()) walking++;
        if (S.SeCommand.isRunning()) blocking++;
        await new Promise((r) => setTimeout(r, 0));
    }

    ok('并行事件带等待时，玩家仍在移动', S.SePlayer.getPosition().x > startX,
        `${startX} → ${S.SePlayer.getPosition().x}`);
    ok('并行等待期间走路动画不被清零', walking === 40, `walking=${walking}`);
    ok('并行事件不会把 SeCommand 标记成阻塞', blocking === 0, `blocking=${blocking}`);
    ok('并行事件确实在循环（变量在涨）', S.SeInterpreter.getVar(0) >= 5, 'var0=' + S.SeInterpreter.getVar(0));
}

/* ---------- 2. 超长并行页会分帧执行 ---------- */
{
    const S = makeSandbox();
    S.SeInterpreter.init({ Variables: [0, 0], Switches: [0] });
    await S.SePlayer.init({ role: [0], StartPos: 0 }, [{ id: 0, name: 't', path: '' }]);
    S.SePlayer.setPosition(2, 2, 'down');

    const long = [];
    for (let i = 0; i < 200; i++) {
        long.push({ type: 'VariableModel', layer: 0, parm: [0, 1, 1, 0, 1, 0] }); // var1 += 1
    }
    await S.SeEvent.load([{ Id: 2, Name: '长并行', Pos: 1 * 20 + 5, PageList: [page(3, long)] }]);

    const frames = [];
    for (let i = 0; i < 30; i++) {
        S.SePlayer.update();
        S.SeEvent.update();
        frames.push(S.SeInterpreter.getVar(1));
        await new Promise((r) => setTimeout(r, 0));
    }
    const done = frames.findIndex((v) => v >= 200);
    ok('200 条并行指令没有在第一帧全部跑完', frames[0] < 200, '第一帧 var1=' + frames[0]);
    ok('分帧后仍能在若干帧内跑完（< 20 帧）', done >= 0 && done < 20, '完成于第 ' + done + ' 帧');
}

console.log(`\nparallelwalk: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
