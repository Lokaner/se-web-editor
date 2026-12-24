// 画面闪烁（PictureModel 模式 4）：SeTint 衰减 + SeRenderer 状态 + PictureModel 分派
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
globalThis.window = globalThis;

const W = 512, H = 320;
const fakeCtx = {
    imageSmoothingEnabled: false,
    save() {}, restore() {}, clearRect() {}, fillRect() {}, drawImage() {},
    getImageData() {
        return { data: new Uint8ClampedArray(W * H * 4) };
    },
    putImageData() {}
};
const canvas = { width: 0, height: 0, getContext: () => fakeCtx };

globalThis.document = { getElementById: () => canvas };
globalThis.SeConfig = { TILE_SIZE: 32, VIEW_WIDTH: W, VIEW_HEIGHT: H };
globalThis.SeMap = {
    getTilesetId: () => 0, getWidth: () => 0, getHeight: () => 0,
    getLayerData: () => null, getTile: () => -1, getCoverType: () => 0,
    getFarImagePath: () => ''
};
globalThis.SeTileset = { getImagePath: () => '', get: () => null, getTileRect: () => null };
globalThis.SePlayer = { getSprite: () => null };
globalThis.SeEvent = { getSprites: () => [] };
globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }) };

for (const f of ['player/render/SeTint.js', 'player/render/SeRenderer.js', 'player/command/PictureModel.js']) {
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
}

let pass = 0, fail = 0;
function ok(name, cond) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name); }
}

SeRenderer.init('test');
SeRenderer.setFlash({ r: 100, g: 87, b: 68, strength: 100 }, 50);
ok('setFlash 写入状态', SeRenderer.getFlash() && SeRenderer.getFlash().strength === 100 && SeRenderer.getFlash().frames === 50);
SeRenderer.draw();
ok('draw 推进闪烁进度', SeRenderer.getFlash().step === 1);
const before = SeRenderer.getFlash().step;
SeRenderer.setFlash({ r: 100, g: 87, b: 68, strength: 100 }, 50);
ok('重复设置同一闪烁不重置进度', SeRenderer.getFlash().step === before);
SeRenderer.setFlash({ r: 100, g: 87, b: 68, strength: 10 }, 50);
ok('不同强度会重新开始闪烁', SeRenderer.getFlash().strength === 10 && SeRenderer.getFlash().step === 0);
for (let i = 0; i < 50; i++) SeRenderer.draw();
ok('闪烁在帧数结束后清除', SeRenderer.getFlash() === null);

SeCommandHandlers.PictureModel.execute({ parm: [4, 100, 87, 68, 50, 12] }, {});
ok('PictureModel 模式 4 调用 setFlash', SeRenderer.getFlash().r === 100 && SeRenderer.getFlash().strength === 50 && SeRenderer.getFlash().frames === 12);
SeRenderer.resetFlash();
ok('resetFlash 清除状态', SeRenderer.getFlash() === null);

console.log(`\n闪烁测试：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
