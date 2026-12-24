// 画面色调：按 wiki（scripteditor.miraheze.org/wiki/画面#色调）的公式验证
// 顺序：偏移（不裁剪）→ Rec.601 亮度混灰 → 四舍五入 + 裁剪
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'player', 'render', 'SeTint.js'), 'utf8'), { filename: 'SeTint.js' });

const T = globalThis.SeTint;
let pass = 0, fail = 0;
function eq(name, actual, expected) {
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a === b) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name + '\n     实际 ' + a + '\n     期望 ' + b); }
}

// wiki 样例：原色 #EFC9A1 = (239,201,161)
const ORIGIN = [239, 201, 161];

eq('原样（全 0）不变', T.tintPixel(...ORIGIN, {}), ORIGIN);
eq('灰度 50 → #DFCCB8', T.tintPixel(...ORIGIN, { gray: 50 }), [0xDF, 0xCC, 0xB8]);
eq('灰度 100 → #D0D0D0', T.tintPixel(...ORIGIN, { gray: 100 }), [0xD0, 0xD0, 0xD0]);
eq('红 100 + 灰度 100 → #FFFFFF', T.tintPixel(...ORIGIN, { r: 100, gray: 100 }), [255, 255, 255]);
eq('红 -100 + 灰度 100 → #848484（先反色再算亮度）', T.tintPixel(...ORIGIN, { r: -100, gray: 100 }), [0x84, 0x84, 0x84]);

// 顺序校验：先灰度后偏移会得到别的结果（旧实现），这里必须与 wiki 一致
const order = T.tintPixel(...ORIGIN, { r: -100, gray: 100 });
eq('顺序不可交换（否则不是 132）', order[0] !== 132, false);

// ImageData 快路径必须与逐像素一致（线性展开的代数正确性）
let mismatch = 0;
for (let i = 0; i < 40; i++) {
    const r = (i * 37) % 256, g = (i * 91) % 256, b = (i * 53) % 256;
    const t = { r: (i % 3 - 1) * 55, g: (i % 5 - 2) * 30, b: -((i % 4) * 25), gray: (i * 7) % 101 };
    const img = { data: new Uint8ClampedArray([r, g, b, 255]) };
    T.applyToImageData(img, t);
    const p = T.tintPixel(r, g, b, t);
    if (img.data[0] !== p[0] || img.data[1] !== p[1] || img.data[2] !== p[2]) {
        mismatch++;
        if (mismatch <= 3) console.log('     差异 #' + i, [r, g, b], t, [...img.data.slice(0, 3)], p);
    }
}
eq('ImageData 快路径与逐像素一致', mismatch, 0);

// 输出范围
let outOfRange = 0;
for (let i = 0; i < 60; i++) {
    const c = T.tintPixel(i * 4, 255 - i * 3, (i * 11) % 256, { r: i - 30, g: 30 - i, b: i * 2 - 60, gray: i });
    if (c.some((v) => v < 0 || v > 255)) outOfRange++;
}
eq('输出永远在 0..255', outOfRange, 0);

// 画面闪烁：强度 1..100，越弱衰减越快
eq('闪烁进度 0、强度 100 为正色偏移', T.flashPixel(...ORIGIN, { r: 100, g: 0, b: 0, strength: 100 }, 0), [255, 201, 161]);
eq('闪烁强度 100 半程为线性衰减', Math.round(T.flashFactor(100, 0.5) * 1e6) / 1e6, 0.5);
eq('闪烁进度 1 归零', T.flashFactor(50, 1), 0);
eq('强度越弱衰减越快', T.flashFactor(10, 0.2) < T.flashFactor(50, 0.2), true);
eq('强度 1 在 0.2 进度时已几乎衰减', T.flashFactor(1, 0.2) < 0.01, true);
let flashMismatch = 0;
for (let i = 0; i < 20; i++) {
    const r = (i * 17) % 256, g = (i * 43) % 256, b = (i * 71) % 256;
    const f = { r: 50 - i * 5, g: -30 + i * 3, b: i * 4, strength: 1 + i * 5 };
    const img = { data: new Uint8ClampedArray([r, g, b, 255]) };
    T.applyFlashToImageData(img, f, 0.25);
    const p = T.flashPixel(r, g, b, f, 0.25);
    if (img.data[0] !== p[0] || img.data[1] !== p[1] || img.data[2] !== p[2]) flashMismatch++;
}
eq('闪烁 ImageData 快路径与逐像素一致', flashMismatch, 0);

console.log(`\n色调测试：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
