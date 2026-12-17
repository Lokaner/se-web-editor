/**
 * tiledraw.mjs — 图块绘制规则：-9 恒为空 / 调色板选区平铺
 * 用法：node editor/test/tiledraw.mjs
 */
import fs from 'node:fs';

let pass = 0, fail = 0;
function ok(name, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

globalThis.window = globalThis;
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary');
const loadedImages = [];
globalThis.SeLoader = {
    async loadImage(p) { loadedImages.push(p); return { width: 32, height: 32, src: p }; }
};

const load = (p) => (0, eval)(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
load('../js/tileset.js');

const auto = Array.from({ length: 9 }, (_, i) => `auto${i}.png`);
const ac1 = Array.from({ length: 9 }, () => 15); // 全方向阻挡
const ac2 = Array.from({ length: 9 }, () => 2);  // 人物上
const ts = await Tileset.load({
    id: 1, name: 't', path: 'tileset.png', width: 8, height: 10,
    c1: '', c2: '', auto, ac1, ac2
});

/* ---------------- -9 恒为空 ---------------- */
ok('加载：忽略 auto[8]（不请求 auto8.png）', !loadedImages.some((p) => p.includes('auto8.png')) && !ts.autos[8]);
ok('autoSlot：-2..-8 → 1..7', Tileset.autoSlot(-2) === 1 && Tileset.autoSlot(-8) === 7);
ok('autoSlot：-1 / -9 / 非法值 → -1', Tileset.autoSlot(-1) === -1 && Tileset.autoSlot(-9) === -1 && Tileset.autoSlot(-20) === -1);
ok('-9 通行同 -1（即使 ac1 被配成全挡）', Tileset.passable(ts, -9, 0) === true && Tileset.passable(ts, -1, 0) === true);
ok('-9 四向文字为 —', Tileset.passageText(ts, -9) === '—');
ok('-9 覆盖为 0（即使 ac2 被配成 2）', Tileset.cover(ts, -9) === 0);
ok('-8 仍按 auto 属性（不可通行 / 覆盖 2）', Tileset.passable(ts, -8, 0) === false && Tileset.cover(ts, -8) === 2);
ok('isEmptyTile：仅 -1 与 -9', Tileset.isEmptyTile(-1) && Tileset.isEmptyTile(-9) && !Tileset.isEmptyTile(-2));

/* ---------------- 选区图样平铺 ---------------- */
const cols = 8;
const sel = { c0: 1, r0: 2, c1: 3, r1: 3 }; // 3×2：id 17 18 19 / 25 26 27
ok('patternTileId：选区左上角起按行取', Tileset.patternTileId(sel, cols, 0, 0) === 17);
ok('patternTileId：右下角', Tileset.patternTileId(sel, cols, 2, 1) === 27);

const at = (x, y) => Tileset.patternIdAt(sel, cols, x, y, 5, 5);
ok('落笔点(5,5)：首笔左上角为选区左上图块', at(5, 5) === 17);
ok('落笔点：首笔整块 3×2', at(6, 5) === 18 && at(7, 5) === 19 && at(5, 6) === 25 && at(7, 6) === 27);
ok('平铺：向右越过首块无缝回绕', at(8, 5) === 17 && at(9, 5) === 18);
ok('平铺：向下越过首块无缝回绕', at(5, 7) === 17 && at(6, 7) === 18);
ok('平铺：向左/上取模不越界', at(4, 5) === 19 && at(5, 4) === 25 && at(4, 4) === 27);
ok('单格选区：始终取自己', Tileset.patternIdAt({ c0: 4, r0: 4, c1: 4, r1: 4 }, cols, 99, 3, 0, 0) === 36);

console.log(`\n${pass} 项通过，${fail} 项失败`);
process.exit(fail ? 1 : 0);
