/**
 * runner.mjs — SeRunner 单元测试（无 DOM）
 *
 * 覆盖：固定步长、单帧最多追 5 步、切标签页后不追帧、stop 后不再执行、
 *      update/draw 抛错时停止并回调 onError。
 *
 * 用法：node editor/test/runner.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/* ---------------- RAF 桩 ---------------- */
let queue = [];
let nextId = 1;
globalThis.requestAnimationFrame = (cb) => { queue.push({ id: nextId, cb }); return nextId++; };
globalThis.cancelAnimationFrame = (id) => { queue = queue.filter((q) => q.id !== id); };
globalThis.window = globalThis;

/* ---------------- 加载 ---------------- */
(0, eval)(fs.readFileSync(path.join(root, 'player/core/SeRunner.js'), 'utf8'));

/* ---------------- 模块桩 ---------------- */
let updates = 0;
let draws = 0;
const names = ['SeInput', 'SePlayer', 'SeEvent', 'SeCamera', 'SeUI', 'SeTouch'];
globalThis.SeInput = { update: () => { updates++; } };
for (const n of names.slice(1)) globalThis[n] = { update() {} };
globalThis.SeRenderer = { draw: () => { draws++; } };
globalThis.SeUI.draw = () => { draws++; };
globalThis.SeTouch.draw = () => { draws++; };

const results = [];
const ok = (name, cond) => results.push([name, !!cond]);

/* ---------------- 帧驱动 ---------------- */
// 取出当前排队的回调并逐个执行；执行中可能又注册新帧
function tick(ts) {
    const cbs = queue.splice(0, queue.length);
    for (const q of cbs) q.cb(ts);
}

/* 1. 固定步长 */
SeRunner.start();
ok('start 后进入运行态', SeRunner.isRunning());
tick(0);            // 首帧只记时间
ok('首帧不更新', updates === 0);
tick(20);           // 20ms，不足 33.3ms
ok('不足一帧不更新', updates === 0);
tick(40);           // 再 20ms，累计 40ms → 1 步
ok('累计够一帧走一步', updates === 1);
ok('每帧绘制三层（首帧只对时间，不画）', draws === 6);

/* 2. 单帧最多追 5 步 */
const before = updates;
tick(240);          // 200ms → 6 步的量，上限 5
ok('单帧最多追 5 步', updates - before === 5);
ok('追满后丢弃余量（下一帧不再补）', (() => {
    const b = updates;
    tick(250);      // 只剩 10ms 余量被清空 → 不更新
    return updates === b;
})());

/* 3. 切标签页后不追帧（elapsed > 200 按一帧算） */
const b3 = updates;
tick(5000);         // 4750ms 的跳跃
ok('长时间跳帧只走一步', updates - b3 === 1);

/* 4. stop 后不再执行 */
SeRunner.stop();
ok('stop 后不在运行态', !SeRunner.isRunning());
ok('stop 清空排队帧', queue.length === 0);
const b4 = updates;
tick(5100);
ok('stop 后不再更新', updates === b4);

/* 5. 出错停止 + onError */
const origErr = console.error;
console.error = () => {}; // 这条用例故意抛错，屏蔽预期内的错误日志
let errPhase = null;
globalThis.SeInput.update = () => { throw new Error('boom'); };
SeRunner.start({ onError: (err, phase) => { errPhase = phase + ':' + err.message; } });
tick(6000);
tick(6040);
ok('update 抛错时停止', !SeRunner.isRunning());
ok('onError 收到阶段与错误', errPhase === '更新:boom');
ok('出错后不再绘制', (() => {
    const d = draws;
    tick(6100);
    return draws === d;
})());
console.error = origErr;

/* ---------------- 输出 ---------------- */
let failed = 0;
for (const [name, pass] of results) {
    console.log(`${pass ? '✅' : '❌'} ${name}`);
    if (!pass) failed++;
}
console.log(`\n${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
