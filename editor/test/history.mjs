/**
 * history.mjs — 通用撤销/重做栈的单元测试
 * 用法：node editor/test/history.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'editor', 'js', 'history.js'), 'utf8');

const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const History = sandbox.window.History;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('✅ ' + name); }
  else { fail++; console.log('❌ ' + name + (extra ? ' — ' + extra : '')); }
}

/* 1. 基本撤销 / 重做 */
{
  const arr = [0];
  const h = History.create({});
  h.push({ label: '加1', applyUndo: () => { arr[0] = 0; }, applyRedo: () => { arr[0] = 1; } });
  h.push({ label: '加2', applyUndo: () => { arr[0] = 1; }, applyRedo: () => { arr[0] = 2; } });
  arr[0] = 2;
  ok('push 后可撤销', h.canUndo() === true);
  h.undo();
  ok('撤销一步回到 1', arr[0] === 1);
  h.undo();
  ok('再撤销回到 0', arr[0] === 0);
  ok('到底后不能撤销', h.canUndo() === false);
  h.redo();
  h.redo();
  ok('重做两步回到 2', arr[0] === 2);
  ok('重做到底后不能重做', h.canRedo() === false);
}

/* 2. 新操作清空重做栈 */
{
  const h = History.create({});
  let v = 0;
  h.push({ label: 'a', applyUndo: () => { v = 0; }, applyRedo: () => { v = 1; } });
  h.undo();
  h.push({ label: 'b', applyUndo: () => { v = 0; }, applyRedo: () => { v = 2; } });
  ok('push 新操作后不能重做', h.canRedo() === false);
}

/* 3. 合并连续同类操作 */
{
  const h = History.create({ coalesceMs: 800 });
  const arr = [0];
  const mk = (v) => ({
    label: '输入',
    coalesceKey: 'event:1:编辑事件',
    applyUndo: () => { arr[0] = 0; },
    applyRedo: () => { arr[0] = v; }
  });
  h.push(mk(1));
  h.push(mk(2));
  h.push(mk(3));
  ok('合并后只有一条历史', h.depth() === 1, 'depth=' + h.depth());
  h.undo();
  ok('撤销合并项回到初始', arr[0] === 0);
  h.redo();
  ok('重做合并项取最后一值', arr[0] === 3);
}

/* 4. 不同 coalesceKey 不合并 */
{
  const h = History.create({});
  h.push({ label: 'x', coalesceKey: 'a', applyUndo() {}, applyRedo() {} });
  h.push({ label: 'y', coalesceKey: 'b', applyUndo() {}, applyRedo() {} });
  ok('不同 key 不合并', h.depth() === 2);
}

/* 5. 上限裁剪 */
{
  const h = History.create({ limit: 3 });
  for (let i = 0; i < 5; i++) {
    h.push({ label: 'p' + i, applyUndo() {}, applyRedo() {} });
  }
  ok('超过 limit 裁掉最旧', h.depth() === 3, 'depth=' + h.depth());
  ok('栈顶是最后一条', h.peekLabel() === 'p4');
}

/* 6. reset 清空 */
{
  const h = History.create({});
  h.push({ label: 'a', applyUndo() {}, applyRedo() {} });
  h.reset();
  ok('reset 后清空', h.canUndo() === false && h.canRedo() === false);
}

/* 7. 缺少回调时报错 */
{
  const h = History.create({});
  let threw = false;
  try { h.push({ label: 'bad' }); } catch (e) { threw = true; }
  ok('缺少 applyUndo/applyRedo 抛错', threw);
}

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
