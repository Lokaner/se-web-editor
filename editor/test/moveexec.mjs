/**
 * moveexec.mjs — MoveModel 运行时执行测试（无 DOM）
 * 覆盖：targetID 0/-1/正数、ctx.selfEvent 代理、等待帧、wait 阻塞/非阻塞、loop、must 重试、
 *       转向/前进/后退、跳转、独立开关作用于「本事件」。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
globalThis.window = globalThis;

const results = [];
const ok = (name, cond) => { results.push([name, !!cond]); console.log((cond ? '  ✅ ' : '  ❌ ') + name); };

/* ---------------- 轻量模拟世界 ---------------- */
const WORLD = { w: 10, h: 10 };
const state = {
    player: { x: 1, y: 1, dir: 'down', moving: false, speed: 2, lock: false },
    events: [],
    vars: [0, 0, 0, 0, 0, 0, 0, 0],
    switches: [0, 0, 0, 0],
    blocked: new Set(),
    frame: 0,
    log: [],
};

function blockKey(x, y, dir) {
    const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
    return (x + d[0]) + ',' + (y + d[1]);
}

globalThis.SeMap = {
    getWidth: () => WORLD.w,
    getHeight: () => WORLD.h,
    canMove: (x, y, dir) => {
        const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
        const nx = x + d[0], ny = y + d[1];
        if (nx < 0 || ny < 0 || nx >= WORLD.w || ny >= WORLD.h) return false;
        if (state.events.some((e) => e.x === nx && e.y === ny)) return false;
        return !state.blocked.has(nx + ',' + ny);
    },
};

globalThis.SePlayer = {
    getPosition: () => ({ x: state.player.x, y: state.player.y }),
    getDirection: () => state.player.dir,
    isMoving: () => state.player.moving,
    setDirection: (d) => { state.player.dir = d; state.log.push('player.dir:' + d); },
    setPosition: (x, y, d) => { state.player.x = x; state.player.y = y; state.player.moving = false; if (d) state.player.dir = d; },
    setSpeedLevel: (l) => { state.player.speed = l; },
    setFrequencyLevel: (l) => { state.player.freq = l; },
    setScriptLock: (v) => { state.player.lock = !!v; },
    startJump: (tx, ty) => {
        state.player.pending = { toX: tx, toY: ty };
        state.player.moving = true;
        state.log.push('player.jump:' + tx + ',' + ty);
        return true;
    },
    startStep: (dir, opts) => {
        if (!globalThis.SeMap.canMove(state.player.x, state.player.y, dir)) return false;
        if (!(opts && opts.keepDir)) state.player.dir = dir;
        const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
        state.player.pending = { toX: state.player.x + d[0], toY: state.player.y + d[1] };
        state.player.moving = true;
        return true;
    },
};

globalThis.SeEvent = {
    getById: (id) => state.events.find((e) => e.id === id) || null,
    getDirection: (e) => e.dir || 'down',
    isMoving: (e) => !!e.moving,
    setDirection: (e, d) => { e.dir = d; state.log.push('ev' + e.id + '.dir:' + d); },
    setPosition: (e, x, y, d) => { e.x = x; e.y = y; e.moving = false; if (d) e.dir = d; },
    startStep: (e, dir, opts) => {
        if (!globalThis.SeMap.canMove(e.x, e.y, dir)) return false;
        if (!(opts && opts.keepDir)) e.dir = dir;
        const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
        e.pending = { toX: e.x + d[0], toY: e.y + d[1] };
        e.moving = true;
        return true;
    },
    startJump: (e, tx, ty) => {
        e.pending = { toX: tx, toY: ty };
        e.moving = true;
        state.log.push('ev' + e.id + '.jump:' + tx + ',' + ty);
        return true;
    },
    getISwitch: (e, i) => !!(e && e.isw && e.isw[i]),
    setISwitch: (e, i, v) => { if (!e) return; e.isw = e.isw || []; e.isw[i] = v ? 1 : 0; state.log.push('isw:' + e.id + ':' + i + ':' + (v ? 1 : 0)); },
};

globalThis.SeCommandHandlers = {};
globalThis.requestAnimationFrame = (fn) => setTimeout(() => tick(fn), 0);

function tick(fn) {
    state.frame += 1;
    const p = state.player;
    if (p.moving && p.pending) {
        p.x = p.pending.toX; p.y = p.pending.toY; p.moving = false;
    }
    for (const e of state.events) {
        if (e.moving && e.pending) {
            e.x = e.pending.toX; e.y = e.pending.toY; e.moving = false;
        }
    }
    fn();
}

(0, eval)(fs.readFileSync(path.join(root, 'player/command/SeInterpreter.js'), 'utf8'));

function fresh() {
    SeInterpreter.init({ Variables: state.vars.slice(), Switches: state.switches.slice() });
    state.player = { x: 1, y: 1, dir: 'down', moving: false, speed: 2, lock: false };
    state.events = [];
    state.blocked = new Set();
    state.frame = 0;
    state.log = [];
}
const VAR = (parm) => ({ type: 'VariableModel', layer: 0, parm });
const MOVE = (parm) => ({ type: 'MoveModel', layer: 0, targetID: parm.targetID ?? 0, loop: parm.loop ? 1 : 0, wait: parm.wait ? 1 : 0, must: parm.must ? 1 : 0, moveList: parm.moveList || [] });
const WALK = (code, parm) => ({ type: 'MoveItemModel', layer: 0, code, ...(parm ? { parm } : {}) });
const JUMP = (code, parm) => ({ type: 'JumpItemModel', layer: 0, code, ...(parm ? { parm } : {}) });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 1. 玩家走一步 + wait 阻塞 ---------------- */
{
    fresh();
    const list = [MOVE({ targetID: 0, wait: true, moveList: [WALK(2)] }), VAR([0, 0, 3, 0, 99, 0])];
    await SeInterpreter.run(list, {});
    ok('玩家向右走一格', state.player.x === 2 && state.player.y === 1);
    ok('wait 为真：后续指令在走完后执行', SeInterpreter.getVar(3) === 99);
    ok('移动结束后解除脚本锁', state.player.lock === false);
}

/* ---------------- 2. wait 非阻塞 ---------------- */
{
    fresh();
    const list = [MOVE({ targetID: 0, wait: false, moveList: [WALK(2)] }), VAR([0, 0, 3, 0, 77, 0])];
    const p = SeInterpreter.run(list, {});
    await Promise.resolve(); await Promise.resolve();
    ok('wait 为假：指令立刻继续', SeInterpreter.getVar(3) === 77);
    await p;
    await sleep(20);
    ok('wait 为假：后台最终走完', state.player.x === 2);
}

/* ---------------- 3. targetID=-1 本事件 + ctx.selfEvent 代理 ---------------- */
{
    fresh();
    const evA = { id: 5, x: 4, y: 4, dir: 'down' };
    const evB = { id: 7, x: 7, y: 7, dir: 'left' };
    state.events = [evA, evB];
    await SeInterpreter.run([MOVE({ targetID: -1, wait: true, moveList: [WALK(3)] })], { event: evA });
    ok('-1 默认指向 ctx.event (5)', evA.y === 3 && evA.x === 4);
    await SeInterpreter.run([MOVE({ targetID: -1, wait: true, moveList: [WALK(0)] })], { event: evA, selfEvent: evB });
    ok('selfEvent 代理后 -1 指向被代理事件 (7)', evB.y === 8 && evB.x === 7);
    ok('原事件保持不动', evA.y === 3 && evA.x === 4);
}

/* ---------------- 4. targetID 正数 = 事件 ID ---------------- */
{
    fresh();
    const evA = { id: 5, x: 4, y: 4, dir: 'down' };
    state.events = [evA];
    await SeInterpreter.run([MOVE({ targetID: 5, wait: true, moveList: [WALK(2)] })], { event: { id: 9 } });
    ok('targetID=5 移动事件 5', evA.x === 5 && evA.y === 4);
}

/* ---------------- 5. 转向 / 前进 / 后退 / 速度 ---------------- */
{
    fresh();
    const ev = { id: 3, x: 5, y: 5, dir: 'down' };
    state.events = [ev];
    await SeInterpreter.run([MOVE({ targetID: 3, wait: true, moveList: [
        WALK(4),            // 面向 down
        WALK(8),            // 左转 → right
        WALK(9),            // 右转 → down
        WALK(10),           // 180 → up
        WALK(17),           // 后退 → 保持 up，向下走一格
    ] })], {});
    ok('转向：down→左转→右转→180 后朝上', ev.dir === 'up');
    ok('后退：向下走一格 (from 5,5 → 5,6)', ev.y === 6);
    ok('前进/后退不改朝向', ev.dir === 'up');
    await SeInterpreter.run([MOVE({ targetID: 3, wait: true, moveList: [
        WALK(16),           // 前进 → 保持 up，向上走一格
        WALK(21),           // 速度 3
        WALK(25),           // 频率 2
    ] })], {});
    ok('前进：向上走一格 (→ 5,5)', ev.y === 5 && ev.x === 5);
    ok('速度档写入 event.moveSpeed', ev.moveSpeed === 3);
    ok('频率档写入 event.moveFrequency', ev.moveFrequency === 2);
}

/* ---------------- 6. 等待帧 code 38 ---------------- */
{
    fresh();
    let waits = [];
    await SeInterpreter.run([MOVE({ targetID: 0, wait: true, moveList: [JUMP(38, [3, 0])] })], { onWait: (v) => waits.push(v) });
    ok('MoveItem 38 等待 3 帧并回调 onWait', state.frame >= 3 && waits.filter(Boolean).length >= 1);
}

/* ---------------- 7. must：受阻时每帧重试，解除后继续 ---------------- */
{
    fresh();
    state.player = { x: 1, y: 1, dir: 'down', moving: false, speed: 2, lock: false };
    state.blocked = new Set(['2,1']);
    const list = [MOVE({ targetID: 0, wait: true, must: true, moveList: [WALK(2)] }), VAR([0, 0, 4, 0, 55, 0])];
    const p = SeInterpreter.run(list, {});
    await sleep(30);
    ok('must 受阻：卡住未继续', SeInterpreter.getVar(4) === 0);
    state.blocked = new Set();
    await p;
    ok('must 解除障碍后走完', state.player.x === 2);
    ok('must 走完后后续指令执行', SeInterpreter.getVar(4) === 55);
}

/* ---------------- 8. loop + reset 取消 ---------------- */
{
    fresh();
    state.player = { x: 1, y: 1, dir: 'down', moving: false, speed: 2, lock: false };
    state.blocked = new Set(['2,1']);   // 让它不动，观察循环在重试
    let count = 0;
    const origStart = SePlayer.startStep;
    SePlayer.startStep = (dir, opts) => { count++; return origStart(dir, opts); };
    const p = SeInterpreter.run([MOVE({ targetID: 0, wait: true, must: true, loop: true, moveList: [WALK(2)] })], {});
    await sleep(40);
    SeInterpreter.reset();
    await sleep(30);
    ok('loop 持续重试 (count >= 2)', count >= 2, 'count=' + count);
    const c1 = count;
    await sleep(40);
    ok('reset 后 loop 停止', count === c1);
    SePlayer.startStep = origStart;
    await p.catch(() => {});
}

/* ---------------- 9. 独立开关作用于 selfEvent ---------------- */
{
    fresh();
    const evA = { id: 5, x: 4, y: 4 };
    const evB = { id: 7, x: 7, y: 7 };
    state.events = [evA, evB];
    await SeInterpreter.run([VAR([2, 1, 0, 0, 0, 0])], { event: evA, selfEvent: evB });
    ok('独立开关写入 selfEvent 而非 event', evB.isw && evB.isw[0] === 1 && !(evA.isw && evA.isw[0]));
}

/* ---------------- 10. 45° 方向 / 上下优先 ---------------- */
{
    fresh();
    const ev = { id: 3, x: 5, y: 5, dir: 'right' };
    state.events = [ev];
    state.player = { x: 3, y: 3, dir: 'down', moving: false, speed: 2, lock: false };
    // 玩家在左上 45°：当前朝右不在候选（上/左）里 → 优先上下 → 朝上
    await SeInterpreter.run([MOVE({ targetID: 3, wait: true, moveList: [WALK(14)] })], {});
    ok('45° 当前朝向不在候选中 → 朝上优先', ev.dir === 'up');
    // 当前朝下不在候选（上/左）→ 仍优先上下 → 朝上
    await SeInterpreter.run([MOVE({ targetID: 3, wait: true, moveList: [WALK(4), WALK(14)] })], {});
    ok('45° 当前朝向不在候选中 → 朝上', ev.dir === 'up');
    // 当前朝上在候选里 → 保持
    await SeInterpreter.run([MOVE({ targetID: 3, wait: true, moveList: [WALK(7), WALK(14)] })], {});
    ok('45° 当前朝向在候选中 → 保持朝上', ev.dir === 'up');
    // 背向主角（右下 45°，玩家 3,3 → 事件 5,5）：背向候选 上/左... 实际 away 候选中含 up
    await SeInterpreter.run([MOVE({ targetID: 3, wait: true, moveList: [WALK(14)] })], {});
    ok('面向主角（玩家在右下 45°）→ 朝上或朝左', ev.dir === 'up' || ev.dir === 'left');
}

/* ---------------- 11. 32 跳转（抛物线接口） + 频率独立 ---------------- */
{
    fresh();
    const ev = { id: 4, x: 2, y: 2, dir: 'down' };
    state.events = [ev];
    await SeInterpreter.run([MOVE({ targetID: 4, wait: true, moveList: [JUMP(32, [6, 4])] })], {});
    ok('32 跳转调用 startJump 并移动到目标', state.log.includes('ev4.jump:6,4') && ev.x === 6 && ev.y === 4);
    // 玩家速度 4 / 频率 2 独立
    state.player = { x: 1, y: 1, dir: 'down', moving: false, speed: 2, lock: false };
    await SeInterpreter.run([MOVE({ targetID: 0, wait: true, moveList: [WALK(22), WALK(25)] })], {});
    ok('速度档 4 与频率档 2 分别写入', state.player.speed === 4 && state.player.freq === 2);
}

/* ---------------- 汇总 ---------------- */
const failed = results.filter((r) => !r[1]);
console.log(`\n${failed.length ? 'FAIL' : 'PASS'}: ${results.length - failed.length}/${results.length}`);
process.exit(failed.length ? 1 : 0);
