/**
 * check-dom.mjs — 静态自检：HTML 的 id 是否覆盖 JS 引用的全部 id；脚本路径是否存在
 * 用法：node editor/test/check-dom.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');        // editor/
const htmlPath = path.join(root, 'index.html');

const html = fs.readFileSync(htmlPath, 'utf8');
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

const jsFiles = ['js/app.js', 'js/mapview.js', 'js/tileset.js', 'js/eventpanel.js', 'js/cmdpanel.js', 'js/ui.js',
    'js/picker.js',
    'js/filepicker.js', 'js/dirhandle.js', 'js/play.js', 'js/playdebug.js', 'js/save.js', 'js/serialize.js', 'js/dbmodel.js', 'js/dbpanel.js', 'js/windows.js', 'js/tiledit.js', 'js/cmdschema.js', 'js/history.js',
        '../core/serialize.js', '../core/command-tree.js', '../core/separse.js'].map((p) => path.join(root, p));

const refs = new Set();
for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/\$\('([^']+)'\)/g)) refs.add(m[1]);
  for (const m of src.matchAll(/getElementById\('([^']+)'\)/g)) refs.add(m[1]);
  for (const m of src.matchAll(/MapView\.init\('([^']+)',\s*'([^']+)'\)/g)) { refs.add(m[1]); refs.add(m[2]); }
}

let ok = true;
const missing = [...refs].filter((r) => !ids.has(r));
if (missing.length) { ok = false; console.log(`❌ HTML 缺少 id: ${missing.join(', ')}`); }
else console.log('✅ 所有 JS 引用的 id 都存在于 HTML');

const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
for (const s of scripts) {
  const p = path.resolve(root, s);
  const exists = fs.existsSync(p);
  if (!exists) ok = false;
  console.log(`${exists ? '✓' : '✗'} ${s}`);
}

process.exit(ok ? 0 : 1);
