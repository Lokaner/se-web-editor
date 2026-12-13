/**
 * core/test/move.mjs —— 移动模型（MoveModel）测试
 *
 * 用法：node core/test/move.mjs [dataDir]
 * 真实工程默认：C:\Users\😊😊😊\Desktop\html1\SE\theFlowor\data
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Move = require('../move.js');

const DATA = process.argv[2] || 'C:/Users/😊😊😊/Desktop/html1/SE/theFlowor/data';
let pass = 0;
const fail = [];
function ok(name, cond) { if (cond) pass++; else fail.push(name); }
function eq(name, a, b) { ok(name + (a === b ? '' : ' => ' + a + ' != ' + b), a === b); }

/* ---------- 1. 调色板 / code 表 ---------- */
const pal = Move.palette();
eq('调色板 25 格', pal.length, 25);
eq('前 19 格是动作 code 0-18', pal.slice(0, 19).map(p => p.code).join(','), Array.from({ length: 19 }, (_, i) => i).join(','));
eq('速度格含 19-23', pal[19].codes.join(','), '19,20,21,22,23');
eq('频率格含 24-28', pal[20].codes.join(','), '24,25,26,27,28');
eq('坐标格 29/32/35/38', pal.slice(21).map(p => p.code).join(','), '29,32,35,38');
ok('29 是相对跳', Move.def(29).kind === 'jump' && Move.def(29).relative === true);
ok('32 是绝对移动', Move.def(32).absolute === true);
ok('35 是绝对跳至', Move.def(35).absolute === true);
ok('38 是等待帧', Move.def(38).kind === 'wait');
ok('0 是向下走', Move.def(0).kind === 'walk' && Move.def(0).dir === 'down');
ok('isCoord 只认 29/32/35/38', Move.isCoord(29) && Move.isCoord(38) && !Move.isCoord(19));

/* ---------- 2. 真实数据：parse → build 逐字节一致 ---------- */
function walkCommands(list, visit) {
  for (let i = 0; i < list.length; i++) {
    visit(list, i);
  }
}
function collect(file) {
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return [];
  let d;
  try { d = JSON.parse(text); } catch { return []; }
  const out = [];
  if (Array.isArray(d.MapEventList)) {
    for (const ev of d.MapEventList) for (const pg of ev.PageList || []) out.push({ list: pg.CommandList || [] });
  }
  if (Array.isArray(d.CommonevList)) {
    for (const ce of d.CommonevList) out.push({ list: ce.commandList || [] });
  }
  if (Array.isArray(d.stuffs)) {
    for (const st of d.stuffs) for (const pg of st.PageList || []) out.push({ list: pg.CommandList || [] });
  }
  return out;
}

let blocks = 0, steps = 0, jumps = 0, mirrors = 0, badRound = [], badMirror = [];
if (fs.existsSync(DATA)) {
  for (const f of fs.readdirSync(DATA)) {
    if (!f.endsWith('.json')) continue;
    for (const { list } of collect(path.join(DATA, f))) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.type !== 'MoveModel') continue;
        blocks++;
        const m = Move.parse(c);
        steps += m.steps.filter(s => s.kind !== 'add').length;
        jumps += m.steps.filter(s => s.kind === 'jump').length;

        // 重建：保持原键序（targetID, loop, wait, must, moveList, layer, type）
        const rebuilt = Move.build(m.steps.map(s => (s.kind === 'add' ? { kind: 'add' } : { code: s.code, parm: s.parm })), {
          targetID: m.targetID, loop: m.loop, wait: m.wait, must: m.must, layer: m.layer, addTail: false
        });
        if (JSON.stringify(rebuilt) !== JSON.stringify(c)) badRound.push(f + ' #' + i);

        // 镜像行：紧随其后、layer = 父层 +1
        const want = Move.mirror(c);
        const got = list.slice(i + 1, i + 1 + want.length);
        mirrors += want.length;
        if (JSON.stringify(got) !== JSON.stringify(want)) badMirror.push(f + ' #' + i);
      }
    }
  }
  ok('真实工程含 MoveModel', blocks > 0);
  ok('MoveModel 全部 parse→build 一致', badRound.length === 0);
  ok('镜像行全部一致', badMirror.length === 0);
  console.log(`  [data] MoveModel ${blocks}，步骤 ${steps}，坐标步骤 ${jumps}，镜像行 ${mirrors}`);
  if (badRound.length) console.log('  badRound:', badRound.slice(0, 5));
  if (badMirror.length) console.log('  badMirror:', badMirror.slice(0, 5));
} else {
  console.log('  [skip] 未找到数据目录：' + DATA);
}

/* ---------- 3. 校验 ---------- */
ok('合法块校验通过', Move.validate({
  type: 'MoveModel', targetID: 0, loop: 0, wait: 0, must: 0, layer: 0,
  moveList: [{ code: 1, layer: 0, type: 'MoveItemModel' }, { parm: [2, 3], code: 32, layer: 0, type: 'JumpItemModel' }]
}).ok);
ok('未知 code 报错', !Move.validate({
  type: 'MoveModel', targetID: 0, loop: 0, wait: 0, must: 0, layer: 0,
  moveList: [{ code: 99, layer: 0, type: 'MoveItemModel' }]
}).ok);
ok('坐标步骤缺 parm 报错', !Move.validate({
  type: 'MoveModel', targetID: 0, loop: 0, wait: 0, must: 0, layer: 0,
  moveList: [{ code: 29, layer: 0, type: 'JumpItemModel' }]
}).ok);
ok('普通步骤写成 JumpItem 报错', !Move.validate({
  type: 'MoveModel', targetID: 0, loop: 0, wait: 0, must: 0, layer: 0,
  moveList: [{ code: 1, layer: 0, type: 'JumpItemModel' }]
}).ok);

/* ---------- 4. build 细节 ---------- */
const b = Move.build([{ code: 1 }, { code: 2 }, { kind: 'add' }], { targetID: 3, wait: 1, layer: 2 });
eq('build 块类型', b.type, 'MoveModel');
eq('build 目标', b.targetID, 3);
eq('build wait', b.wait, 1);
eq('build 块层', b.layer, 2);
eq('build 步骤层恒 0', b.moveList[0].layer, 0);
eq('build 保留显式步骤层', Move.build([{ code: 1, layer: 1 }], {}).moveList[0].layer, 1);
eq('build 空行类型', b.moveList[2].type, 'AddModel');
const jump = Move.build([{ code: 29, parm: [-2, 0] }], { layer: 0 });
ok('build 坐标步骤转 JumpItemModel', jump.moveList[0].type === 'JumpItemModel');
eq('build 坐标 parm', JSON.stringify(jump.moveList[0].parm), '[-2,0]');
ok('build 默认补一个空行', Move.build([], {}).moveList.length === 1);

console.log(`core/move: ${pass} passed, ${fail.length} failed`);
if (fail.length) { console.log(fail.map(f => '  ✗ ' + f).join('\n')); process.exit(1); }
