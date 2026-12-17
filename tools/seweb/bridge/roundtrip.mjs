/**
 * roundtrip.mjs — 往返测试：Se → SeWeb → Se'
 *
 * 用法：node tools/seweb/bridge/roundtrip.mjs "<data 目录>"
 * 判定：除键序外深度相等。任何差异打印首个不同路径。
 */

import fs from 'node:fs';
import path from 'node:path';
import { importProject, exportProject } from './index.mjs';

const dir = process.argv[2];
if (!dir) {
  console.error('用法: node roundtrip.mjs "<data 目录>"');
  process.exit(2);
}

/* ---------- 读取 ---------- */
const files = {};
const skipped = [];
for (const name of fs.readdirSync(dir)) {
  if (!name.endsWith('.json') || name.endsWith('.bak')) continue;
  const raw = fs.readFileSync(path.join(dir, name), 'utf8');
  if (!raw.trim()) { skipped.push(name); continue; }
  try {
    files[name] = JSON.parse(raw);
  } catch (e) {
    skipped.push(`${name} (parse: ${e.message})`);
  }
}
console.log(`读入 ${Object.keys(files).length} 个文件，跳过 ${skipped.length} 个${skipped.length ? '：' + skipped.join(', ') : ''}`);

/* ---------- 往返 ---------- */
const doc = importProject(files);
const out = exportProject(doc);

/* ---------- 比对 ---------- */
function diff(a, b, p = '', out = []) {
  if (out.length >= 5) return out;
  if (a === b) return out;
  const ta = Object.prototype.toString.call(a);
  const tb = Object.prototype.toString.call(b);
  if (ta !== tb) { out.push(`${p}: 类型不同 ${ta} vs ${tb}`); return out; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) out.push(`${p}: 长度不同 ${a.length} vs ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${p}[${i}]`, out);
    return out;
  }
  if (a && typeof a === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    for (const k of new Set([...ka, ...kb])) {
      if (!(k in a)) { out.push(`${p}.${k}: 导出多出该键 = ${JSON.stringify(b[k]).slice(0, 60)}`); continue; }
      if (!(k in b)) { out.push(`${p}.${k}: 导出缺少该键 = ${JSON.stringify(a[k]).slice(0, 60)}`); continue; }
      diff(a[k], b[k], `${p}.${k}`, out);
      if (out.length >= 5) return out;
    }
    return out;
  }
  out.push(`${p}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  return out;
}

let pass = 0, fail = 0;
for (const [name, orig] of Object.entries(files)) {
  if (!(name in out)) { console.log(`✗ ${name}: 未导出`); fail++; continue; }
  const d = diff(orig, out[name], name);
  if (d.length === 0) pass++;
  else {
    fail++;
    console.log(`✗ ${name}`);
    for (const line of d) console.log(`    ${line}`);
  }
}
console.log(`\n结果：${pass} 通过 / ${fail} 失败 / 共 ${Object.keys(files).length} 个文件`);

/* ---------- 统计 ---------- */
const stat = { total: 0, opaque: 0, byOp: {} };
const walk = (nodes, depth) => {
  for (const n of nodes) {
    stat.total++;
    stat.byOp[n.op] = (stat.byOp[n.op] || 0) + 1;
    if (n.op.startsWith('se:')) stat.opaque++;
    if (n.children) walk(n.children, depth + 1);
    if (n.alts) for (const a of n.alts) walk(a.children, depth + 1);
  }
};
for (const m of doc.maps) for (const ev of m.events) for (const pg of ev.pages) walk(pg.commands, 0);

console.log(`\n指令节点共 ${stat.total} 个，其中透传(opaque) ${stat.opaque} 个`);
console.log('按 op 分布：');
for (const [k, v] of Object.entries(stat.byOp).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k.padEnd(16)} ${v}`);
}
process.exit(fail ? 1 : 0);
