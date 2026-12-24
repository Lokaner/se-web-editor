/**
 * pages.mjs — 事件页条件 / 四种触发（交互 / 接触 / 并行 / 自动）
 * 用桩模拟 SeConfig / SeMap / SePlayer / SeInput / SeCommand / SeInterpreter，
 * 加载真实的 player/actor/SeEvent.js 后直接驱动 update()。
 *
 * 运行：node editor/test/pages.mjs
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

/* ---------- 桩 ---------- */
let mapId = 12;
const DIR_VEC = { down: { dx: 0, dy: 1 }, left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 }, up: { dx: 0, dy: -1 } };
const sandbox = {
    console,
    Math,
    Number,
    Promise,
    Map,
    Set,
    JSON,
    setTimeout,
    window: null,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

sandbox.SeConfig = {
    TILE_SIZE: 32,
    PATH: { character: 'image/character/' },
    FOOT_OFFSET: 4,
    ANIM_FRAME_COUNT: 4,
    ANIM_FRAME_DURATION: [0, 4, 3, 2, 1],
    DIR_VEC,
};
sandbox.SeLoader = {
    loadImage: async () => ({ width: 128, height: 128 }),
};
sandbox.SeMap = {
    getWidth: () => 20,
    getMapId: () => mapId,
};
const vars = [0, 0];
const switches = [0, 0];
sandbox.SeInterpreter = {
    getVar: (i) => vars[i] || 0,
    setVar: (i, v) => { vars[i] = v; if (sandbox.SeEvent) sandbox.SeEvent.onFlagsChanged(); },
    getSwitch: (i) => switches[i] || 0,
    setSwitch: (i, v) => { switches[i] = v ? 1 : 0; if (sandbox.SeEvent) sandbox.SeEvent.onFlagsChanged(); },
};
const player = { x: 0, y: 0, dir: 'down', moving: false, walkArrival: null };
sandbox.SePlayer = {
    getPosition: () => ({ x: player.x, y: player.y }),
    getDirection: () => player.dir,
    isMoving: () => player.moving,
    consumeWalkArrival: () => {
        const a = player.walkArrival;
        player.walkArrival = null;
        return a;
    },
};
const pressed = new Set();
let inputDir = null;
sandbox.SeInput = {
    isPressed: (k) => pressed.has(k),
    consume: (k) => pressed.delete(k),
    getDirection: () => inputDir,
};
const runs = [];
sandbox.SeCommand = {
    isRunning: () => sandbox.__running || false,
    run: (list, ctx, opts) => {
        runs.push({ list, ctx, blocking: !(opts && opts.blocking === false) });
        return Promise.resolve();
    },
};

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(SE, 'actor/SeEvent.js'), 'utf8'), sandbox, { filename: 'SeEvent.js' });
const Ev = sandbox.SeEvent;

/* ---------- 构造事件 ---------- */
function page(extra) {
    return Object.assign({
        Execute: 0, TriggerSwitch: -1, TriggerVarate: -1, Value: 0,
        Pass: 0, FreezeDir: 0, TopLayer: 0, run: 0, idle: 0,
        MoveType: 0, MoveSpeed: 3, MoveFrequency: 0,
        HeadIndex: 0, CommandList: [{ type: 'AddModel', layer: 0, parm: [] }],
    }, extra || {});
}

async function load(events) {
    runs.length = 0;
    vars[0] = 0; vars[1] = 0;
    switches[0] = 0; switches[1] = 0;
    sandbox.__running = false;
    player.x = 0; player.y = 0; player.moving = false;
    pressed.clear();
    inputDir = null;
    await Ev.load(events);
    runs.length = 0;
}

const tick = async (n) => { for (let i = 0; i < (n || 1); i++) { Ev.update(); await Promise.resolve(); await Promise.resolve(); } };

/* ---------- 1. 页条件 ---------- */
await load([{
    Id: 1, Name: '页测试', Pos: 0,
    PageList: [
        page({}),
        page({ TriggerSwitch: 1 }),
        page({ TriggerVarate: 0, Value: 5 }),
    ],
}]);

ok('初始选第 0 页', Ev.getAll()[0].pageIndex === 0, 'pageIndex=' + Ev.getAll()[0].pageIndex);

vars[0] = 5;
Ev.onFlagsChanged();
ok('变量达到阈值 → 切到第 2 页（从下往上）', Ev.getAll()[0].pageIndex === 2, 'pageIndex=' + Ev.getAll()[0].pageIndex);

vars[0] = 4;
Ev.onFlagsChanged();
ok('变量低于阈值 → 回落到第 0 页', Ev.getAll()[0].pageIndex === 0, 'pageIndex=' + Ev.getAll()[0].pageIndex);

switches[1] = 1;
Ev.onFlagsChanged();
ok('开关打开 → 第 1 页（变量条件仍不满足）', Ev.getAll()[0].pageIndex === 1, 'pageIndex=' + Ev.getAll()[0].pageIndex);

/* ---------- 2. Value=-1 = 变量 >= 0 时出现 ---------- */
await load([{
    Id: 2, Name: '阈值 -1', Pos: 0,
    PageList: [page({}), page({ TriggerVarate: 1, Value: -1 })],
}]);
ok('变量 = 0（>= 0）→ 第 1 页成立', Ev.getAll()[0].pageIndex === 1, 'pageIndex=' + Ev.getAll()[0].pageIndex);

vars[1] = -1;
Ev.onFlagsChanged();
ok('变量 = -1（< 0）→ 回落到第 0 页', Ev.getAll()[0].pageIndex === 0, 'pageIndex=' + Ev.getAll()[0].pageIndex);

vars[1] = 0;
Ev.onFlagsChanged();
ok('变量回到 0 → 再次选第 1 页', Ev.getAll()[0].pageIndex === 1, 'pageIndex=' + Ev.getAll()[0].pageIndex);

/* ---------- 2b. 条件都不成立 → 没有当前页（事件隐藏） ---------- */
await load([{
    Id: 21, Name: '只在高变量时出现', Pos: 0,
    PageList: [page({ TriggerVarate: 0, Value: 3, HeadPath: 'walk.png' })],
}]);
ok('条件不成立 → pageIndex = -1', Ev.getAll()[0].pageIndex === -1, 'pageIndex=' + Ev.getAll()[0].pageIndex);
ok('条件不成立 → 不出现在精灵列表（隐藏）', Ev.getSprites().length === 0, 'sprites=' + Ev.getSprites().length);

vars[0] = 3;
Ev.onFlagsChanged();
ok('变量达到阈值 → 事件出现', Ev.getAll()[0].pageIndex === 0 && Ev.getSprites().length === 1, 'pageIndex=' + Ev.getAll()[0].pageIndex);

vars[0] = 0;
Ev.onFlagsChanged();
ok('变量掉回阈值下 → 事件再次隐藏', Ev.getAll()[0].pageIndex === -1, 'pageIndex=' + Ev.getAll()[0].pageIndex);

/* ---------- 2c. 独立开关页（TriggerInward 0 = A）---------- */
await load([{
    Id: 22, Name: '独立开关页', Pos: 0,
    PageList: [
        page({ Execute: 4, TriggerVarate: 0, Value: 3 }),
        page({ Execute: 3, TriggerInward: 0 }),
        page({ Execute: 0, TriggerVarate: 0, Value: 7 }),
    ],
}]);
const ev22 = Ev.getAll()[0];
ok('A 未开、两个阈值都没到 → 没有当前页', ev22.pageIndex === -1, 'pageIndex=' + ev22.pageIndex);

vars[0] = 3;
Ev.onFlagsChanged();
ok('A 未开、变量到 3 → 自动页（第 0 页）', ev22.pageIndex === 0, 'pageIndex=' + ev22.pageIndex);

Ev.setISwitch(ev22, 0, 1);
ok('A 打开 → 独立开关页（第 1 页）', ev22.pageIndex === 1, 'pageIndex=' + ev22.pageIndex);

vars[0] = 7;
Ev.onFlagsChanged();
ok('A 打开、变量到 7 → 交互页（第 2 页）', ev22.pageIndex === 2, 'pageIndex=' + ev22.pageIndex);

Ev.setISwitch(ev22, 0, 0);
vars[0] = 0;
Ev.onFlagsChanged();
ok('A 关、阈值回落 → 没有当前页', ev22.pageIndex === -1, 'pageIndex=' + ev22.pageIndex);

/* ---------- 2d. 独立开关 A 关时的并行页（便利店「色调大使」形态）---------- */
await load([{
    Id: 23, Name: '色调大使', Pos: 0,
    PageList: [
        page({ Execute: 3, TriggerVarate: 1, Value: -1 }),
        page({ Execute: 4, TriggerInward: 0 }),
    ],
}]);
ok('A 关 → 并行页（第 0 页），不会被当成自动循环', Ev.getAll()[0].pageIndex === 0, 'pageIndex=' + Ev.getAll()[0].pageIndex);

/* ---------- 2e. 独立开关跨地图/重新进图保留 ---------- */
const iswPages = () => ([
    { Id: 30, Name: '开关', Pos: 0, PageList: [
        page({ Execute: 0 }),
        page({ Execute: 1, TriggerInward: 0 }),
    ] },
]);
await load(iswPages());
const ev30 = Ev.getAll()[0];
ok('新事件独立开关默认全关（第 0 页）', ev30.pageIndex === 0, 'pageIndex=' + ev30.pageIndex);

Ev.setISwitch(ev30, 0, 1);
ok('A 打开 → 独立开关页（第 1 页）', ev30.pageIndex === 1, 'pageIndex=' + ev30.pageIndex);

await load(iswPages());   // 重新进同一张地图
ok('重新进图：独立开关仍为开', Ev.getISwitch(Ev.getAll()[0], 0) === 1 && Ev.getAll()[0].pageIndex === 1);

mapId = 99;
await load(iswPages());   // 换地图：同 id 的事件是另一个存储键
ok('换地图后新事件从全关开始', Ev.getISwitch(Ev.getAll()[0], 0) === 0 && Ev.getAll()[0].pageIndex === 0);
mapId = 12;

/* ---------- 3. 切页重置动画 ---------- */
await load([{
    Id: 3, Name: '动画', Pos: 0,
    PageList: [page({ idle: 1 }), page({ TriggerSwitch: 0 })],
}]);
const ev3 = Ev.getAll()[0];
ev3.animFrame = 3;
ev3.animTimer = 2;
switches[0] = 1;
Ev.onFlagsChanged();
ok('切页后动画帧归零', ev3.animFrame === 0, 'animFrame=' + ev3.animFrame);
ok('切页后动画计时归零', ev3.animTimer === 0, 'animTimer=' + ev3.animTimer);

/* ---------- 4. 交互触发（Execute=0） ---------- */
await load([{
    Id: 4, Name: '交互', Pos: 0,
    PageList: [page({ Execute: 0, Pass: 1 })],
}]);
player.x = 0; player.y = 0;
pressed.add('A');
await tick(1);
ok('踩在事件上按 A → 执行一次', runs.length === 1, 'runs=' + runs.length);
ok('交互为阻塞式', runs[0] && runs[0].blocking === true);

runs.length = 0;
await tick(1);
ok('A 被 consume 后不会重复触发（不重新按键）', runs.length === 0, 'runs=' + runs.length);

/* ---------- 5. 接触触发（Execute=1） ---------- */
await load([{
    Id: 5, Name: '接触', Pos: 6,   // 20 宽 → (6,0)
    PageList: [page({ Execute: 1, Pass: 1 })],
}]);
player.x = 6; player.y = 0;
player.walkArrival = { x: 6, y: 0 };
await tick(1);
ok('走到接触事件格 → 触发', runs.length === 1, 'runs=' + runs.length);
ok('接触为阻塞式', runs[0] && runs[0].blocking === true);

runs.length = 0;
await tick(2);
ok('停留不重复触发', runs.length === 0, 'runs=' + runs.length);

player.x = 0;
await tick(1);
player.x = 6;
player.walkArrival = { x: 6, y: 0 };
await tick(1);
ok('离开后再踩 → 重新触发', runs.length === 1, 'runs=' + runs.length);

/* 传送 / 跳跃落到接触事件格上，不算“走进”，不触发 */
await load([{
    Id: 52, Name: '落点接触', Pos: 6,
    PageList: [page({ Execute: 1, Pass: 1 })],
}]);
player.x = 6; player.y = 0; player.walkArrival = null;
await tick(2);
ok('被传送到接触事件格上不触发', runs.length === 0, 'runs=' + runs.length);

// 从里面往外走：离开该格不触发
player.x = 5; player.y = 0; player.walkArrival = { x: 5, y: 0 };
await tick(1);
ok('从接触事件格走出去不触发', runs.length === 0, 'runs=' + runs.length);

/* ---------- 5b. 接触事件在面前但没有行走输入 → 不触发 ---------- */
await load([{
    Id: 51, Name: '传送门', Pos: 2,   // 20 宽 → (2,0)
    PageList: [page({ Execute: 1, Pass: 0 })],
}]);
player.x = 1; player.y = 0; player.dir = 'right';
await tick(2);
ok('单纯面朝接触事件（没有行走输入）不触发', runs.length === 0, 'runs=' + runs.length);

inputDir = 'right';
await tick(1);
ok('按住方向顶着接触事件 → 触发', runs.length === 1, 'runs=' + runs.length);
ok('接触为阻塞式', runs[0] && runs[0].blocking === true);

/* ---------- 6. 自动（Execute=4）---------- */
await load([{
    Id: 6, Name: '自动', Pos: 3,
    PageList: [page({ Execute: 4 })],
}]);
await tick(1);
ok('自动事件每帧循环执行', runs.length === 1, 'runs=' + runs.length);
ok('自动为阻塞式', runs[0] && runs[0].blocking === true);

sandbox.__running = true;          // 模拟阻塞事件正在跑
runs.length = 0;
await tick(3);
ok('阻塞执行期间不再叠加自动事件', runs.length === 0, 'runs=' + runs.length);
sandbox.__running = false;

/* ---------- 7. 并行（Execute=3）---------- */
await load([{
    Id: 7, Name: '并行', Pos: 5,
    PageList: [page({ Execute: 3 })],
}]);
sandbox.__running = true;          // 玩家被别的阻塞事件占住
await tick(1);
ok('并行事件在阻塞期间仍然执行', runs.length === 1, 'runs=' + runs.length);
ok('并行不阻塞（blocking=false）', runs[0] && runs[0].blocking === false);
sandbox.__running = false;

/* ---------- 8. 克隆模板 ---------- */
await load([{
    Id: 10, Name: '原事件', Pos: 0,
    PageList: [page({})],
}]);
const tpl = { Id: 0, Name: '模板', Pos: 99, PageList: [page({ Name: '模板页' })] };
const cloned = await Ev.addTemplateEvent(tpl, 4, 3);
ok('克隆模板生成运行期事件', cloned && cloned.id === 11 && cloned.x === 4 && cloned.y === 3);
ok('克隆模板事件加入列表且不污染模板', Ev.getAll().length === 2 && tpl.Id === 0 && tpl.Pos === 99);

console.log('');
console.log(`pages: ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
