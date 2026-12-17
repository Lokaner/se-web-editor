/**
 * skin.mjs — Skin.png 切片表回归
 * 对照 playtown-k 文档里的 20 个槽位，确保 js/core/SeConfig.js 的 UI_TILES 没有漂移。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sandbox = { console, window: {}, document: {} };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/SeConfig.js'), 'utf8'), sandbox);
const T = sandbox.SeConfig.UI_TILES;

let pass = 0, fail = 0;
function ok(label, cond) {
    if (cond) { pass++; console.log('  ✅ ' + label); }
    else { fail++; console.log('  ❌ ' + label); }
}

const DOC = {
    dir: [0, 0, 222, 222], x: [0, 224, 110, 110], c: [112, 224, 110, 110],
    s: [0, 336, 110, 110], q: [112, 336, 110, 110],
    select: [224, 0, 100, 100], bg: [326, 0, 100, 100], main: [224, 102, 100, 100],
    box: [326, 102, 100, 100], bg2: [224, 204, 100, 100], mini: [326, 204, 100, 100],
    check: [428, 0, 72, 72], cross: [428, 74, 72, 72], triangle: [428, 148, 16, 12],
    hpbg1: [0, 448, 50, 50], hp1: [52, 448, 50, 50], hp3: [104, 448, 50, 50],
    hp2: [156, 448, 50, 50], hpbg2: [212, 448, 50, 50], hpbg3: [264, 448, 50, 50]
};

console.log('skin slots');
for (const [k, v] of Object.entries(DOC)) {
    const t = T[k];
    ok(k + ' = ' + v.join(','), Array.isArray(t) && v.every((n, i) => t[i] === n));
}
ok('全部落在 512×512 内', Object.values(DOC).every(([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= 512 && y + h <= 512));

console.log('aliases');
ok('dialogBox 用 bg（不是旧的 0,0,96,96）', T.dialogBox[0] === 326 && T.dialogBox[1] === 0 && T.dialogBox[2] === 100);
ok('bubbleBox 用 box', T.bubbleBox[0] === 326 && T.bubbleBox[1] === 102);
ok('bubbleTail 用 triangle', T.bubbleTail[2] === 16 && T.bubbleTail[3] === 12);
ok('dpadSkin 用 dir 222×222', T.dpadSkin[2] === 222 && T.dpadSkin[3] === 222);
ok('A=○ / B=□ / X=× / Y=△',
    T.btnA[0] === 112 && T.btnA[1] === 224 &&
    T.btnB[0] === 112 && T.btnB[1] === 336 &&
    T.btnX[0] === 0 && T.btnX[1] === 224 &&
    T.btnY[0] === 0 && T.btnY[1] === 336);
ok('九宫格面板带 25px 边', T.bg[4] === 25 && T.box[4] === 25 && T.main[4] === 25);
ok('血条带 10/15 边', T.hp1[4] === 10 && T.hpbg1[4] === 15);

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
