/**
 * check-dom.mjs —— 手机端静态自检
 * 1) mobile/js 里引用的 id 是否都存在于 index.html
 * 2) index.html 引用的脚本/样式文件是否存在
 * 3) index.html 里没有重复 id
 * 用法：node mobile/test/check-dom.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

/* ---------- id 集合 ---------- */
const ids = [];
const idRe = /id="([^"]+)"/g;
let m;
while ((m = idRe.exec(html))) ids.push(m[1]);
const idSet = new Set(ids);
const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
ok('HTML 没有重复 id', dup.length === 0, dup.join(', '));

/* ---------- JS 引用的 id ---------- */
const jsDir = path.join(ROOT, 'js');
const missing = [];
const used = new Set();
for (const file of fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(jsDir, file), 'utf8');
    const re = /\$\('([A-Za-z0-9_-]+)'\)|getElementById\('([A-Za-z0-9_-]+)'\)|showScreen\('([A-Za-z0-9_-]+)'\)/g;
    let hit;
    while ((hit = re.exec(src))) {
        const id = hit[1] || hit[2] || hit[3];
        used.add(id);
        if (!idSet.has(id)) missing.push(file + ': ' + id);
    }
}
ok('JS 引用的 id 都存在于 HTML', missing.length === 0, missing.join('; '));
ok('引用的 id 数量合理', used.size >= 20, String(used.size));

/* ---------- 资源引用 ---------- */
const srcs = [];
const srcRe = /(?:src|href)="([^"]+)"/g;
while ((m = srcRe.exec(html))) srcs.push(m[1]);
const badSrc = [];
for (const src of srcs) {
    if (/^https?:/.test(src)) continue;
    const abs = path.resolve(ROOT, src);
    if (!fs.existsSync(abs)) badSrc.push(src);
}
ok('HTML 引用的脚本/样式都存在', badSrc.length === 0, badSrc.join(', '));

/* ---------- 必须存在的关键块 ---------- */
ok('底部只有两个页签（图块 / 数据）', (html.match(/data-tab="/g) || []).length === 2);
ok('只有图块板块放地图', (html.match(/id="mapCanvas"/g) || []).length === 1);
ok('图层方块是 0/1/2 + 事件层 E', ['0', '1', '2', 'events'].every((l) => new RegExp('data-layer="' + l + '"').test(html)));
ok('工具栏有五个图标工具', ['brush', 'erase', 'rect', 'fill', 'pan'].every((t) => new RegExp('data-tool="' + t + '"').test(html)));
ok('有图块调色板', /id="paletteCanvas"/.test(html) && /id="paletteWrap"/.test(html));
ok('有撤销/重做', /id="btnUndo"/.test(html) && /id="btnRedo"/.test(html));
ok('事件面板有 sticky 小头', /id="evHead"/.test(html) && /id="evBody"/.test(html));
ok('事件列表是从右侧滑出的抽屉', /id="eventDrawer"/.test(html) && /id="drawerScrim"/.test(html));
ok('有更多菜单（新建/信息/导出/试玩）', ['btnNewMap', 'btnMapInfo', 'btnExport', 'btnPlay'].every((i) => new RegExp('id="' + i + '"').test(html)));
ok('试玩跑在 512×320 画布上', /id="playScreen"/.test(html) && /id="playCanvas" width="512" height="320"/.test(html));
ok('没有浮窗/弹窗容器', !/class="(win-|window|dialog|modal)[^"]*"/i.test(html));
ok('viewport 已设置', /name="viewport"/.test(html) && /width=device-width/.test(html));

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败');
if (fail) process.exitCode = 1;
