/**
 * autotile.mjs — SeAutoTile 单元测试（vm 沙箱，不需要 DOM）
 * 运行：node editor/test/autotile.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let pass = 0, fail = 0;
function ok(name, cond) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name); }
}

const sandbox = { console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'player/map/SeAutoTile.js'), 'utf8'), sandbox);
const AT = sandbox.SeAutoTile;

/** 把 pieces 结果压成 "sx,sy,dx,dy" 便于比较 */
const flat = (m) => AT.pieces(m).map(p => `${p.sx},${p.sy},${p.dx},${p.dy}`);

console.log('四象限组合');
ok('孤立格 → 四个外角', flat(0).join('|') === '0,32,0,0|80,32,16,0|0,112,0,16|80,112,16,16');
ok('四边全连 → 四个中心', flat(255).join('|') === '32,64,0,0|48,64,16,0|32,80,0,16|48,80,16,16');
ok('只有上 → 上边+两下角', flat(AT.N).join('|') === '0,64,0,0|80,64,16,0|0,112,0,16|80,112,16,16');
ok('只有左 → 左边+两右角', flat(AT.W).join('|') === '32,32,0,0|80,32,16,0|32,112,0,16|80,112,16,16');

console.log('内凹角（逐象限替换）');
{
    const noNW = AT.N | AT.W;
    const withNW = noNW | AT.NW;
    ok('上、左相连但左上对角空 → 左上象限换成内凹(64,0)', flat(noNW)[0] === '64,0,0,0');
    ok('补上左上对角 → 左上象限回到中心(32,64)', flat(withNW)[0] === '32,64,0,0');
    ok('上、右相连但右上对角空 → 右上象限换成内凹(80,0)', flat(AT.N | AT.E)[1] === '80,0,16,0');
    ok('下、左相连但左下对角空 → 左下象限换成内凹(64,16)', flat(AT.S | AT.W)[2] === '64,16,0,16');
    ok('下、右相连但右下对角空 → 右下象限换成内凹(80,16)', flat(AT.S | AT.E)[3] === '80,16,16,16');
    ok('四边连、四对角全空 → 四处内凹', (() => {
        const f = flat(255 & ~(AT.NW | AT.NE | AT.SW | AT.SE));
        return f[0] === '64,0,0,0' && f[1] === '80,0,16,0' && f[2] === '64,16,0,16' && f[3] === '80,16,16,16';
    })());
}

console.log('maskAt');
{
    const data = new Int32Array(9).fill(-5);
    ok('3×3 中心全连掩码 = 255', AT.maskAt(data, 3, 3, 1, 1, -5) === 255);
    data[0] = -1;
    const m = AT.maskAt(data, 3, 3, 1, 1, -5);
    ok('左上变空 → 去掉 NW、保留 N/W', (m & AT.NW) === 0 && (m & AT.N) !== 0 && (m & AT.W) !== 0);
    const d2 = new Int32Array(9).fill(-5);
    d2[5] = -6; d2[2] = -6;
    const m2 = AT.maskAt(d2, 3, 3, 1, 1, -5);
    ok('东、东北是别的自动图块 → 不算相连', (m2 & AT.E) === 0 && (m2 & AT.NE) === 0);
    const d3 = new Int32Array([-5, -5, -5, -5]);
    const m3 = AT.maskAt(d3, 2, 2, 0, 0, -5);
    ok('边界外不算相连', (m3 & AT.N) === 0 && (m3 & AT.W) === 0 && (m3 & AT.E) !== 0 && (m3 & AT.S) !== 0);
}

console.log('slot / draw');
ok('-1 → 无槽位（空图块）', AT.slotOf(-1) === -1);
ok('-2 → 槽 1', AT.slotOf(-2) === 1);
ok('-8 → 槽 7', AT.slotOf(-8) === 7);
ok('-9 / -10 → 无槽位（无 -9 自动图块）', AT.slotOf(-9) === -1 && AT.slotOf(-10) === -1);

{
    const calls = [];
    const ctx = { imageSmoothingEnabled: true, drawImage: (...a) => calls.push(a) };
    const img = { width: 96, height: 128 };
    AT.draw(ctx, img, 100, 200, 32, 0);
    ok('任何格子都画 4 个象限', calls.length === 4);
    ok('象限铺满 32×32', calls[0][5] === 100 && calls[0][6] === 200 && calls[1][5] === 116 && calls[2][6] === 216);
    calls.length = 0;
    AT.draw(ctx, img, 0, 0, 64, 0);
    ok('放大到 64 时象限变成 32×32', calls[0][7] === 32 && calls[0][8] === 32);
    calls.length = 0;
    AT.drawCover(ctx, img, 5, 6, 32);
    ok('封面画左上 32×32', calls.length === 1 && calls[0][1] === 0 && calls[0][2] === 0 && calls[0][3] === 32);
}

console.log('');
console.log(`${pass} 通过 / ${fail} 失败`);
if (fail) process.exitCode = 1;
