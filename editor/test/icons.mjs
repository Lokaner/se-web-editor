/**
 * icons.mjs — UI 规则：编辑器所有 SVG 统一 viewBox="0 0 24 24"
 * 用法：node editor/test/icons.mjs
 *
 * 规则：
 *   1. 所有图标集中定义在 editor/js/icons.js 的 ICONS 表里；
 *   2. 任何 SVG（内联 / CSS data URI / 图标表生成）的 viewBox 必须是 0 0 24 24；
 *   3. index.html 里用 <span data-icon="..."> 引用，不再自己内联 SVG；
 *   4. CSS 里不再写死 SVG data URI，统一用 var(--icon-chevron)（icons.js 生成）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');        // editor/
const checks = [];
const ok = (name, cond) => checks.push([name, !!cond]);

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (p === path.join(root, 'test')) continue;
      walk(p, out);
    } else if (/\.(html|css|js)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(root);
const VB = '0 0 24 24';
const bad = [];
let viewBoxCount = 0;
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const rel = path.relative(root, file).replace(/\\/g, '/');
  for (const m of src.matchAll(/viewBox\s*=\s*["']([^"']+)["']/gi)) {
    viewBoxCount++;
    if (m[1].trim() !== VB) bad.push(`${rel}: viewBox="${m[1]}"`);
  }
  // CSS 里如果还有 data:image/svg+xml 的 data URI，解码后同样检查
  if (/\.css$/i.test(file)) for (const m of src.matchAll(/data:image\/svg\+xml[^"')\s]*/gi)) {
    let txt = m[0];
    const idx = txt.indexOf(',');
    if (idx >= 0) {
      try { txt = decodeURIComponent(txt.slice(idx + 1)); } catch (e) { /* 保留原文 */ }
    }
    const vb = txt.match(/viewBox\s*=\s*["']([^"']+)["']/i);
    if (!vb) bad.push(`${rel}: data URI 里缺少 viewBox`);
    else if (vb[1].trim() !== VB) bad.push(`${rel}: data URI viewBox="${vb[1]}"`);
  }
}

ok('扫描到 SVG 定义', viewBoxCount > 0);
ok('所有 viewBox 都是 0 0 24 24', bad.length === 0);
if (bad.length) console.log('❌ 不符合的 viewBox:\n' + bad.join('\n'));

const iconsSrc = fs.readFileSync(path.join(root, 'js', 'icons.js'), 'utf8');
ok('icons.js 生成 svg 使用 24×24', iconsSrc.includes('viewBox="0 0 24 24"'));
ok('icons.js 下拉箭头 data URI 使用 24×24', /width="24" height="24" viewBox="0 0 24 24"/.test(iconsSrc));

const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
ok('index.html 不再内联 <svg>', !/<svg[\s>]/i.test(indexHtml));
ok('index.html 用 data-icon 引用图标', /data-icon="[a-z0-9-]+"/.test(indexHtml));
ok('index.html 加载 icons.js', /<script src="js\/icons\.js"><\/script>/.test(indexHtml));
ok('index.html 里 icons.js 在 movepalette.js 之前', indexHtml.indexOf('js/icons.js') < indexHtml.indexOf('js/movepalette.js'));

const css = fs.readFileSync(path.join(root, 'css', 'editor.css'), 'utf8');
ok('CSS 不再写死 SVG data URI', !/data:image\/svg\+xml/i.test(css));
ok('CSS 下拉箭头用 var(--icon-chevron)', /background-image:\s*var\(--icon-chevron\)/.test(css));

// movepalette.js 不再内嵌图标 path，只调 SeIcons
const mp = fs.readFileSync(path.join(root, 'js', 'movepalette.js'), 'utf8');
ok('movepalette.js 不再自带图标表', !/const TABLER\s*=/.test(mp) && !/<path d=/.test(mp));
ok('movepalette.js 调用 SeIcons.svg', /window\.SeIcons\.svg/.test(mp));

// 运行时：加载 icons.js，确认每个图标都能生成 24×24 SVG
globalThis.window = globalThis;
(0, eval)(iconsSrc);
const I = globalThis.SeIcons;
ok('icons.js 暴露 SeIcons', !!I && typeof I.svg === 'function');
const names = I ? I.names() : [];
ok('图标表非空', names.length > 0);
const badSvg = names.filter((n) => {
  const svg = I.svg(n);
  return !svg || !svg.includes('viewBox="0 0 24 24"');
});
ok('每个图标生成的 SVG 都是 24×24', badSvg.length === 0);
if (badSvg.length) console.log('❌ 生成失败/非 24×24: ' + badSvg.join(', '));

// index.html 里每个 data-icon 都要在图标表里存在
const used = [...indexHtml.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]);
const missing = used.filter((n) => !I || !I.get(n));
ok('index.html 的 data-icon 都存在于 icons.js', used.length > 0 && missing.length === 0);
if (missing.length) console.log('❌ 缺少图标: ' + missing.join(', '));

let failed = 0;
for (const [name, cond] of checks) {
  if (!cond) failed++;
  console.log((cond ? '✅ ' : '❌ ') + name);
}
console.log(`\n${checks.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
