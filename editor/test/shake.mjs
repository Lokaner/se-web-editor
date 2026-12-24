// 画面震动（PictureModel 模式 5）：仅世界层横向位移，参数、时长与波形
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
    translate(x, y) { calls.push('translate:' + x + ':' + y); },
    scale(x, y) { calls.push('scale:' + x + ':' + y); },
    clearRect() { calls.push('clear'); },
    fillRect() {},
    drawImage(...args) { imgCalls.push(args); },
    getImageData() { return { data: new Uint8ClampedArray(W * H * 4) }; },
    putImageData() {}
};
const canvas = { width: 0, height: 0, getContext: () => fakeCtx };

globalThis.document = { getElementById: () => canvas };
globalThis.SeConfig = { TILE_SIZE: 32, VIEW_WIDTH: W, VIEW_HEIGHT: H };
globalThis.SeMap = {
    getTilesetId: () => 0, getWidth: () => 50, getHeight: () => 50,
    getLayerData: () => null, getTile: () => -1, getCoverType: () => 0,
    getFarImagePath: () => 'image/parallax/bg.png'
};
globalThis.SeTileset = { getImagePath: () => 'image/tileset/t.png', get: () => null, getTileRect: () => null };
globalThis.SePlayer = { getSprite: () => null };
globalThis.SeEvent = { getSprites: () => [] };
globalThis.SeLoader = {
    async loadImage(p) {
        if (String(p).includes('parallax')) return { width: 64, height: 48, tag: 'far' };
        return { width: 256, height: 512, tag: 'tileset' };
    }
};

const cameraPos = { x: 100, y: 50 };
globalThis.SeCamera = {
    getPosition: () => ({ x: cameraPos.x, y: cameraPos.y }),
    getZoom: () => 1
};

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

SeRenderer.init('test');
await SeRenderer.loadAssets();

/* ---------------- 状态与参数 ---------------- */
SeRenderer.setShake({ speed: 9, strength: 4, smooth: 3 }, 27);
let sh = SeRenderer.getShake();
ok('setShake 写入状态', !!sh && sh.speed === 9 && sh.strength === 4 && sh.smooth === 3 && sh.frames === 27);

SeRenderer.setShake({ speed: 99, strength: 99, smooth: 99 }, 9999);
sh = SeRenderer.getShake();
ok('参数与时长被钳制到合法范围', !!sh && sh.speed === 9 && sh.strength === 9 && sh.smooth === 3 && sh.frames === 600);

SeRenderer.setShake({ speed: 5, strength: 4, smooth: 2 }, 10);
SeRenderer.draw();
const stepBefore = SeRenderer.getShake().step;
SeRenderer.setShake({ speed: 5, strength: 4, smooth: 2 }, 10);
ok('重复触发同一震动不重置进度', SeRenderer.getShake().step === stepBefore);
SeRenderer.setShake({ speed: 5, strength: 2, smooth: 2 }, 10);
ok('参数不同的震动重新开始', SeRenderer.getShake().step === 0 && SeRenderer.getShake().strength === 2);

SeRenderer.setShake({ speed: 5, strength: 4, smooth: 2 }, 10);
SeRenderer.setShake({ speed: 5, strength: 4, smooth: 2 }, 0);
ok('时长为 0 取消震动', SeRenderer.getShake() === null);
SeRenderer.setShake({ speed: 5, strength: 0, smooth: 2 }, 10);
ok('强度为 0 不震动', SeRenderer.getShake() === null);

/* ---------------- 仅世界层横向位移 ---------------- */
SeRenderer.setShake({ speed: 9, strength: 4, smooth: 3 }, 30);
imgCalls.length = 0;
calls.length = 0;
const camBefore = { ...SeCamera.getPosition() };
SeRenderer.draw(); // step 0，位移为 0
const far0 = imgCalls.find((a) => a[0] && a[0].tag === 'far');
ok('世界层首帧不突然跳动', !!far0 && far0[1] === -camBefore.x && far0[2] === -camBefore.y);

imgCalls.length = 0;
calls.length = 0;
SeRenderer.draw(); // step 1，出现横向偏移
const far1 = imgCalls.find((a) => a[0] && a[0].tag === 'far');
const off1 = SeRenderer.getShake().offset;
ok('世界层横向偏移', off1 !== 0 && !!far1 && far1[1] === -(camBefore.x + off1));
ok('纵向不偏移', !!far1 && far1[2] === -camBefore.y);
ok('偏移为整数像素', Number.isInteger(off1));
ok('不使用画布 translate/scale（UI 画布不会被带动）', !calls.some((c) => c.startsWith('translate:')) && !calls.some((c) => c.startsWith('scale:')));
ok('不修改 SeCamera 本体', SeCamera.getPosition().x === camBefore.x && SeCamera.getPosition().y === camBefore.y);
ok('振幅上限为强度×2 像素', Math.abs(off1) <= 4 * 2);

/* ---------------- 波形与衰减 ---------------- */
SeRenderer.init('test');
await SeRenderer.loadAssets();
SeRenderer.setShake({ speed: 1, strength: 9, smooth: 0 }, 60);
for (let i = 0; i < 6; i++) SeRenderer.draw();
const offTri = SeRenderer.getShake().offset;
SeRenderer.setShake({ speed: 1, strength: 9, smooth: 3 }, 60);
for (let i = 0; i < 6; i++) SeRenderer.draw();
const offSine = SeRenderer.getShake().offset;
ok('平滑 0 偏三角波、平滑 3 偏圆波', offTri === 12 && offSine === 16 && offSine > offTri);

let maxAbs = 0;
SeRenderer.setShake({ speed: 9, strength: 9, smooth: 3 }, 30);
for (let i = 0; i < 30; i++) {
    SeRenderer.draw();
    const cur = SeRenderer.getShake();
    if (cur) maxAbs = Math.max(maxAbs, Math.abs(cur.offset));
}
ok('整个过程中振幅不超过 强度×2', maxAbs <= 18);
ok('到时后震动清除', SeRenderer.getShake() === null);

SeRenderer.setShake({ speed: 9, strength: 9, smooth: 3 }, 60);
let lateMax = 0;
let lateOK = true;
for (let i = 0; i < 60; i++) {
    SeRenderer.draw();
    const cur = SeRenderer.getShake();
    // offset 是这一步（step = cur.step-1）应用的位移；最后 10% 振幅应不超过一半
    if (cur && cur.step - 1 >= 54) {
        lateMax = Math.max(lateMax, Math.abs(cur.offset));
        if (Math.abs(cur.offset) > 9) lateOK = false;
    }
}
ok('最后 10% 时间振幅渐收', lateOK && lateMax <= 9);
ok('长震动结束后清除', SeRenderer.getShake() === null);

SeRenderer.setShake({ speed: 6, strength: 4, smooth: 2 }, 7);
SeRenderer.resetShake();
ok('resetShake 清除状态', SeRenderer.getShake() === null);

/* ---------------- PictureModel 分派 ---------------- */
await SeCommandHandlers.PictureModel.execute({ type: 'PictureModel', parm: [5, 0, 9, 4, 3, 27] }, {});
sh = SeRenderer.getShake();
ok('模式 5 调用 setShake', !!sh && sh.speed === 9 && sh.strength === 4 && sh.smooth === 3 && sh.frames === 27);
SeRenderer.resetShake();

/* ---------------- 编辑器摘要 ---------------- */
for (const f of ['editor/js/ui.js', 'editor/js/cmdschema.js']) {
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
}
const schema = globalThis.CmdSchema || globalThis.window.CmdSchema;
ok('摘要：震动参数', schema
    && schema.summary({ type: 'PictureModel', parm: [5, 0, 9, 4, 3, 27] }) === '震动 速度9 强度4 平滑3 27帧');

console.log(`\n震动测试：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
