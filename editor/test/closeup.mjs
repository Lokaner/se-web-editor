// 画面特写（PictureModel 模式 1）：摄像机缩放、渲染缩放、编辑器字段与摘要
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
globalThis.window = globalThis;

const W = 512, H = 320;
const calls = [];
const imgCalls = [];
const fakeCtx = {
    imageSmoothingEnabled: false,
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    scale(x, y) { calls.push('scale:' + x + ':' + y); },
    clearRect() { calls.push('clear'); },
    fillRect() {}, drawImage(...args) { imgCalls.push(args); }, drawImageHook() {},
    getImageData() { return { data: new Uint8ClampedArray(W * H * 4) }; },
    putImageData() {}
};
const canvas = { width: 0, height: 0, getContext: () => fakeCtx };

globalThis.document = {
    getElementById: () => canvas,
    createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx, style: {} })
};
globalThis.SeConfig = { TILE_SIZE: 32, VIEW_WIDTH: W, VIEW_HEIGHT: H };
globalThis.SeMap = {
    getTilesetId: () => 0, getWidth: () => 50, getHeight: () => 50,
    getLayerData: () => null, getTile: () => -1, getCoverType: () => 0,
    getFarImagePath: () => ''
};
globalThis.SeTileset = { getImagePath: () => '', get: () => null, getTileRect: () => null };
globalThis.SePlayer = { getSprite: () => null };
globalThis.SeEvent = { getSprites: () => [] };

let cameraImpl = {
    getPosition: () => ({ x: 0, y: 0 }),
    getZoom: () => 1
};
globalThis.SeCamera = cameraImpl;

for (const f of [
    'player/render/SeTint.js',
    'player/render/SeCamera.js',
    'player/render/SeRenderer.js',
    'player/command/PictureModel.js'
]) {
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
}

let pass = 0, fail = 0;
function ok(name, cond) {
    if (cond) { pass++; console.log('  ✅ ' + name); }
    else { fail++; console.log('  ❌ ' + name); }
}

/* ---------------- 摄像机缩放 ---------------- */
const cam = globalThis.SeCamera;
cam.setTarget(null);
cam.reset();
ok('初始缩放为 1', cam.getZoom() === 1);

cam.zoomTo(2, 0);
ok('立即缩放到 2×', cam.getZoom() === 2);

// 平滑缩放：保持中心世界点不动
cam.panTo(500, 500, 0);
cam.update();
const beforePos = cam.getPosition();
const centerBeforeX = beforePos.x + W / (2 * cam.getZoom());
const centerBeforeY = beforePos.y + H / (2 * cam.getZoom());
let settled = false;
cam.zoomTo(1.5, 4).then(() => { settled = true; });
for (let i = 0; i < 4; i++) cam.update();
await Promise.resolve();
ok('4 帧后到达 1.5×', Math.abs(cam.getZoom() - 1.5) < 1e-9);
ok('缩放完成触发 Promise', settled);
const afterPos = cam.getPosition();
ok('缩放期间保持画面中心', Math.abs(afterPos.x + W / (2 * cam.getZoom()) - centerBeforeX) < 1e-6
    && Math.abs(afterPos.y + H / (2 * cam.getZoom()) - centerBeforeY) < 1e-6);

cam.zoomTo(2, 0);
ok('立即切回 2×', cam.getZoom() === 2);
cam.reset();
ok('reset 恢复缩放为 1', cam.getZoom() === 1);

/* ---------------- 渲染层缩放 ---------------- */
SeRenderer.init('test');
calls.length = 0;
SeRenderer.draw();
ok('缩放 1× 时不额外缩放画布', !calls.some((c) => c.startsWith('scale:')));

globalThis.SeCamera = {
    getPosition: () => ({ x: 0, y: 0 }),
    getZoom: () => 2
};
calls.length = 0;
SeRenderer.draw();
ok('缩放 2× 时调用 ctx.scale', calls.includes('scale:2:2'));
ok('缩放前 save、缩放后 restore', calls.indexOf('save') >= 0
    && calls.indexOf('restore') > calls.indexOf('scale:2:2'));

globalThis.SeCamera = {
    getPosition: () => ({ x: 0, y: 0 })
};
calls.length = 0;
SeRenderer.draw();
ok('旧版摄像机没有 getZoom 时按 1× 处理', !calls.some((c) => c.startsWith('scale:')));

/* ---------------- 远景：按地图尺寸拉伸铺满、随镜头 ---------------- */
globalThis.SeLoader = {
    async loadImage(p) {
        if (String(p).includes('parallax')) return { width: 64, height: 48, tag: 'far' };
        return { width: 256, height: 512, tag: 'tileset' };
    }
};
globalThis.SeTileset.getImagePath = () => 'image/tileset/test.png';
globalThis.SeMap.getFarImagePath = () => 'image/parallax/bg.png';
globalThis.SeMap.getWidth = () => 10;
globalThis.SeMap.getHeight = () => 8;
await SeRenderer.loadAssets();
globalThis.SeCamera = { getPosition: () => ({ x: 100, y: 50 }), getZoom: () => 1 };
imgCalls.length = 0;
SeRenderer.draw();
const farCall = imgCalls.find((a) => a[0] && a[0].tag === 'far');
ok('远景按地图宽高拉伸（不保持原比例）', !!farCall && farCall[3] === 320 && farCall[4] === 256);
ok('远景随镜头偏移', !!farCall && farCall[1] === -100 && farCall[2] === -50);

globalThis.SeCamera = { getPosition: () => ({ x: 100, y: 50 }), getZoom: () => 2 };
calls.length = 0;
imgCalls.length = 0;
SeRenderer.draw();
const farZoomCall = imgCalls.find((a) => a[0] && a[0].tag === 'far');
ok('远景位于世界层内，随特写缩放',
    calls.includes('scale:2:2') && !!farZoomCall && farZoomCall[1] === -100 && farZoomCall[2] === -50
    && farZoomCall[3] === 320 && farZoomCall[4] === 256);

/* ---------------- PictureModel 模式 1 ---------------- */
let lastZoom = null;
globalThis.SeCamera = {
    zoomTo(z, frames) {
        lastZoom = [z, frames];
        return Promise.resolve();
    }
};
await globalThis.SeCommandHandlers.PictureModel.execute({ parm: [1, 0, 0, 0, 1, 12] }, {});
ok('模式 1 近：2× 且等待', lastZoom && lastZoom[1] === 12 && lastZoom[0] === 2);
await globalThis.SeCommandHandlers.PictureModel.execute({ parm: [1, 1, 0, 0, 0, 8] }, {});
ok('模式 1 中：1.5× 且不等待', lastZoom && lastZoom[1] === 8 && lastZoom[0] === 1.5);
await globalThis.SeCommandHandlers.PictureModel.execute({ parm: [1, 2, 0, 0, 1, 3] }, {});
ok('模式 1 远：1× 且等待', lastZoom && lastZoom[1] === 3 && lastZoom[0] === 1);

/* ---------------- 编辑器字段与摘要 ---------------- */
for (const f of ['editor/js/ui.js', 'editor/js/cmdschema.js']) {
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
}
const schema = globalThis.CmdSchema || globalThis.window.CmdSchema;
ok('摘要：特写近 + 等待', schema && schema.summary({ type: 'PictureModel', parm: [1, 0, 0, 0, 1, 12] }) === '特写 近（等待） 12帧');
ok('摘要：特写远', schema && schema.summary({ type: 'PictureModel', parm: [1, 2, 0, 0, 0, 3] }) === '特写 远 3帧');

console.log(`\n特写测试：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
