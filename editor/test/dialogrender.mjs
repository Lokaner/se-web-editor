/**
 * dialogrender.mjs — 对话/气泡文字绘制回归
 *
 * 覆盖：SeRuntimeUI.getLayout() 返回的对话/气泡布局字段（font / lineH）
 * 被 DialogModel 正确读取，文字坐标与字体不会出现 NaN / undefined。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const sandbox = {
    console,
    innerWidth: 1920,
    innerHeight: 1080,
    document: {}
};
sandbox.window = sandbox;
vm.createContext(sandbox);

let pass = 0, fail = 0;
function ok(label, cond) {
    if (cond) { pass++; console.log('  ✅ ' + label); }
    else { fail++; console.log('  ❌ ' + label); }
}

vm.runInContext(fs.readFileSync(path.join(ROOT, 'player/core/SeConfig.js'), 'utf8'), sandbox);
const CFG = sandbox.SeConfig;

const captured = [];
const drawn = { texts: [], panels: 0 };
sandbox.SeRuntimeUI = {
    getLayout: () => CFG.getLayout(),
    drawPanel() { drawn.panels++; }
};
sandbox.SeUI = {
    LOGICAL_WIDTH: CFG.LOGICAL_WIDTH,
    LOGICAL_HEIGHT: CFG.LOGICAL_HEIGHT,
    addElement(el) { captured.push(el); },
    removeElement() {},
    getSkin() { return null; },
    drawNineSlice() {}
};
sandbox.SeInput = {
    isPressed() { return false; }
};
sandbox.SePlayer = {
    getPixelPosition() { return { px: 96, py: 96 }; },
    getSprite() { return null; }
};
sandbox.SeCamera = {
    getPosition() { return { x: 0, y: 0 }; }
};
sandbox.SeEvent = {
    getById() { return null; }
};

vm.runInContext(fs.readFileSync(path.join(ROOT, 'player/command/DialogModel.js'), 'utf8'), sandbox);

function makeCtx() {
    const ctx = {
        font: '',
        fillStyle: '',
        textBaseline: '',
        save() {},
        restore() {},
        fillRect() {},
        strokeRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        fill() {},
        stroke() {},
        drawImage() {},
        measureText(text) {
            const m = /^([0-9.]+)px/.exec(this.font);
            const size = m ? parseFloat(m[1]) : 10;
            return { width: [...String(text)].length * size * 0.6 };
        },
        fillText(text, x, y) {
            drawn.texts.push({ text, x, y, font: this.font, color: this.fillStyle });
        }
    };
    return ctx;
}

function drawDialog(content, place) {
    captured.length = 0;
    drawn.texts.length = 0;
    sandbox.SeCommandHandlers.DialogModel.execute(
        { content, place, showBg: 0, speed: 1, targetID: 0 }, {}
    );
    const el = captured[captured.length - 1];
    ok('创建对话元素', !!el);
    if (!el) return;
    for (let i = 0; i < content.length + 2; i++) el.update();
    el.draw(makeCtx());
}

for (const [name, w, h] of [['横屏', 1920, 1080], ['竖屏', 1080, 1920]]) {
    sandbox.innerWidth = w;
    sandbox.innerHeight = h;
    const L = CFG.getLayout();

    ok(`${name}：对话布局含 font / lineH`, L.dialog.font > 0 && L.dialog.lineH > 0);
    ok(`${name}：气泡布局含 font / lineH`, L.bubble.font > 0 && L.bubble.lineH > 0);

    drawDialog('短文本', 3);
    const normal = drawn.texts[0];
    ok(`${name}：对话文字已绘制`, !!normal && normal.text === '短文本');
    ok(`${name}：对话字体使用布局字号（不含 undefined）`,
        !!normal && normal.font === `${L.dialog.font}px sans-serif`);
    ok(`${name}：对话文字坐标有限`,
        !!normal && Number.isFinite(normal.x) && Number.isFinite(normal.y));
    ok(`${name}：对话文字起点使用布局内边距`,
        !!normal
        && Math.abs(normal.x - (L.dialog.x + L.dialog.padX)) < 1e-6
        && Math.abs(normal.y - (L.dialog.y + L.dialog.padY)) < 1e-6);

    drawDialog('一二三四五六七八九十'.repeat(6), 3);
    ok(`${name}：长对话自动换行`, drawn.texts.length >= 2);
    ok(`${name}：多行行距使用 lineH`,
        drawn.texts.length >= 2
        && Math.abs((drawn.texts[1].y - drawn.texts[0].y) - L.dialog.lineH) < 1e-6);
    ok(`${name}：多行文字坐标全部有限`,
        drawn.texts.every((t) => Number.isFinite(t.x) && Number.isFinite(t.y)));

    drawDialog('气泡文字', 0);
    const bubble = drawn.texts[0];
    ok(`${name}：气泡文字已绘制`, !!bubble && bubble.text === '气泡文字');
    ok(`${name}：气泡字体使用布局字号（不含 undefined）`,
        !!bubble && bubble.font === `${L.bubble.font}px sans-serif`);
    ok(`${name}：气泡文字坐标有限`,
        !!bubble && Number.isFinite(bubble.x) && Number.isFinite(bubble.y));
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
