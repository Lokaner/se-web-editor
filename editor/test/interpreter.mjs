/**
 * interpreter.mjs — SeInterpreter 单元测试（无 DOM）
 *
 * 覆盖：变量赋值/加/减、条件真假、选项分支、循环、对话/图片委托、层级过滤、未知指令容错。
 *
 * 用法：node editor/test/interpreter.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

globalThis.window = globalThis;

/* ---------------- 桩 ---------------- */
let elements = [];
globalThis.SeUI = {
    LOGICAL_WIDTH: 512,
    LOGICAL_HEIGHT: 320,
    addElement(el) { elements.push(el); },
    removeElement(el) {
        const i = elements.indexOf(el);
        if (i >= 0) elements.splice(i, 1);
    }
};

const keys = new Set();
globalThis.SeInput = {
    isPressed: (k) => keys.has(k),
    consume: (k) => keys.delete(k)
};

const calls = [];
globalThis.SeCommandHandlers = {
    DialogModel: { execute: (cmd) => { calls.push('dialog:' + (cmd.content || '')); } },
    PhotoModel: { execute: (cmd) => { calls.push('photo:' + (cmd.path || '')); } }
};

(0, eval)(fs.readFileSync(path.join(root, 'js/command/SeInterpreter.js'), 'utf8'));

/* ---------------- 辅助 ---------------- */
const C = (parm) => ({ type: 'VariableModel', layer: 0, parm });
const results = [];
const ok = (name, cond) => results.push([name, !!cond]);

function fresh() {
    SeInterpreter.init({ Variables: [5, 7, 0, 0, 0, 0, 0, 0, 0], Switches: [0, 0, 0, 0] });
}

/* 菜单：等两帧冷却后按方向键 + A */
async function pickOption(index) {
    const el = elements[elements.length - 1];
    el.update(); // 冷却 1
    el.update(); // 冷却 2
    for (let i = 0; i < index; i++) {
        keys.add('DOWN');
        el.update();
    }
    keys.add('A');
    el.update();
    await new Promise((r) => setTimeout(r, 0));
}

/* ---------------- 1. 变量 ---------------- */
{
    fresh();
    const list = [
        C([0, 0, 0, 0, 10, 0]),      // var0 = 10
        C([0, 1, 0, 0, 5, 0]),       // var0 += 5
        C([0, 2, 0, 0, 3, 0]),       // var0 -= 3
        C([0, 1, 1, 1, 0, 0]),       // var1 += var0
        C([0, 0, 2, 1, 1, 0])        // var2 = var1
    ];
    await SeInterpreter.run(list, {});
    ok('加/减与变量取值 var0=12', SeInterpreter.getVar(0) === 12);
    ok('var1 += var0 = 19', SeInterpreter.getVar(1) === 19);
    ok('var2 = var1', SeInterpreter.getVar(2) === 19);
}

/* ---------------- 2. 条件 ---------------- */
{
    fresh();
    const body = [{ type: 'VariableModel', layer: 1, parm: [0, 0, 5, 0, 42, 0] }]; // var5 = 42（块体在 layer 1）
    const whenTrue = [
        C([0, 0, 0, 0, 1, 0]),
        { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 1, 0, 0] },
        body[0],
        { type: 'JudgeEndModel', layer: 0 },
        C([0, 0, 6, 0, 7, 0])
    ];
    await SeInterpreter.run(whenTrue, {});
    ok('条件成立执行块内', SeInterpreter.getVar(5) === 42);
    ok('条件结束后继续', SeInterpreter.getVar(6) === 7);

    fresh();
    const whenFalse = [
        C([0, 0, 0, 0, 0, 0]),
        { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 1, 0, 0] },
        body[0],
        { type: 'JudgeEndModel', layer: 0 },
        C([0, 0, 6, 0, 9, 0])
    ];
    await SeInterpreter.run(whenFalse, {});
    ok('条件不成立跳过块内', SeInterpreter.getVar(5) === 0);
    ok('跳过块后继续执行', SeInterpreter.getVar(6) === 9);

    // 条件带「否则」分支
    fresh();
    const withElseTrue = [
        C([0, 0, 0, 0, 1, 0]),
        { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 1, 0, 1] },
        { type: 'VariableModel', layer: 1, parm: [0, 0, 5, 0, 11, 0] },
        { type: 'ElseModel', layer: 0, content: '不符合条件' },
        { type: 'VariableModel', layer: 1, parm: [0, 0, 6, 0, 22, 0] },
        { type: 'JudgeEndModel', layer: 0 }
    ];
    await SeInterpreter.run(withElseTrue, {});
    ok('条件成立只跑真分支', SeInterpreter.getVar(5) === 11);
    ok('条件成立不跑否则分支', SeInterpreter.getVar(6) === 0);

    fresh();
    const withElseFalse = [
        C([0, 0, 0, 0, 0, 0]),
        { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 1, 0, 1] },
        { type: 'VariableModel', layer: 1, parm: [0, 0, 5, 0, 11, 0] },
        { type: 'ElseModel', layer: 0, content: '不符合条件' },
        { type: 'VariableModel', layer: 1, parm: [0, 0, 6, 0, 22, 0] },
        { type: 'JudgeEndModel', layer: 0 },
        { type: 'VariableModel', layer: 0, parm: [0, 0, 7, 0, 33, 0] }
    ];
    await SeInterpreter.run(withElseFalse, {});
    ok('条件不成立不跑真分支', SeInterpreter.getVar(5) === 0);
    ok('条件不成立跑否则分支', SeInterpreter.getVar(6) === 22);
    ok('否则分支之后继续执行', SeInterpreter.getVar(7) === 33);
}

/* ---------------- 3. 选项 ---------------- */
{
    fresh();
    const list = [
        { type: 'OptionModel', layer: 0, optionlist: ['是', '否'] },
        { type: 'ElseModel', layer: 0, content: '是' },
        { type: 'VariableModel', layer: 1, parm: [0, 0, 7, 0, 1, 0] },
        { type: 'ElseModel', layer: 0, content: '否' },
        { type: 'VariableModel', layer: 1, parm: [0, 0, 7, 0, 2, 0] },
        { type: 'JudgeEndModel', layer: 0 },
        { type: 'VariableModel', layer: 0, parm: [0, 0, 8, 0, 5, 0] }
    ];
    const p = SeInterpreter.run(list, {});
    ok('菜单元素已添加', elements.length === 1);
    await pickOption(1);
    await p;
    ok('选中第二个分支 var7=2', SeInterpreter.getVar(7) === 2);
    ok('未执行另一分支', SeInterpreter.getVar(7) !== 1);
    ok('选项块之后继续', SeInterpreter.getVar(8) === 5);
}

/* ---------------- 4. 循环 ---------------- */
{
    fresh();
    const list = [
        { type: 'LoopModel', layer: 0 },
        { type: 'VariableModel', layer: 1, parm: [0, 1, 9, 0, 1, 0] }, // var9 += 1
        { type: 'JudgeEndModel', layer: 0 }
    ];
    await SeInterpreter.run(list, {});
    ok('循环跑到安全上限（50 次）', SeInterpreter.getVar(9) === 50);
}

/* ---------------- 5. 对话 / 图片委托 ---------------- */
{
    fresh();
    calls.length = 0;
    const list = [
        { type: 'DialogModel', layer: 0, content: '你好' },
        { type: 'PhotoModel', layer: 0, path: 'a.png', parm: [0, 1, 0, 0, 100, 100, 0, 1, 0, 0, 0, 0, 0] }
    ];
    await SeInterpreter.run(list, {});
    ok('对话交给 handler', calls.includes('dialog:你好'));
    ok('图片交给 handler', calls.includes('photo:a.png'));
    ok('按顺序执行', calls[0] === 'dialog:你好' && calls[1] === 'photo:a.png');
}

/* ---------------- 6. 层级过滤 ---------------- */
{
    fresh();
    const list = [
        { type: 'VariableModel', layer: 1, parm: [0, 0, 3, 0, 99, 0] }, // 不应执行
        { type: 'VariableModel', layer: 0, parm: [0, 0, 4, 0, 1, 0] }
    ];
    await SeInterpreter.run(list, {});
    ok('孤立深层指令被忽略', SeInterpreter.getVar(3) === 0);
    ok('顶层指令正常执行', SeInterpreter.getVar(4) === 1);
}

/* ---------------- 7. 未知指令 ---------------- */
{
    fresh();
    const origWarn = console.warn;
    const warned = [];
    console.warn = (...a) => warned.push(a.join(' '));
    await SeInterpreter.run([
        { type: 'JumpModel', layer: 0, parm: [1, 0, 7, 6, 8, 0] },
        { type: 'JumpModel', layer: 0, parm: [1, 0, 7, 6, 8, 0] }
    ], {});
    console.warn = origWarn;
    ok('未知指令只警告一次', warned.filter((w) => w.includes('JumpModel')).length === 1);
}

/* ---------------- 8. MoreModel：等待帧 / 触控输入 ---------------- */
{
    fresh();
    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [0, 2, 0] },
        C([0, 0, 0, 0, 77, 0])
    ], {});
    ok('等待帧后继续执行', SeInterpreter.getVar(0) === 77);
}

{
    fresh();
    globalThis.SeMap = { getWidth: () => 10, getHeight: () => 8 };
    globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }) };
    let handler = null;
    SeInterpreter.bindCanvas({
        addEventListener(t, f) { if (t === 'pointerdown') handler = f; },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 512, height: 320 })
    });
    const p = SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [6, 3, 0] }], {});
    await new Promise((r) => setTimeout(r, 10));
    ok('触控输入会卡住等待点击', SeInterpreter.getVar(3) === 0);
    handler({ clientX: 96, clientY: 64 }); // 格子 (3,2) → 2*10+3
    await p;
    ok('点击后写入格子绝对坐标', SeInterpreter.getVar(3) === 23);
}

{
    fresh();
    const p = SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [6, 1, 0] }], {});
    SeInterpreter.reset();
    await p;
    ok('reset 会取消等待点击', SeInterpreter.getVar(1) === 7);
}

/* ---------------- 独立开关 ---------------- */
{
    fresh();
    const isw = [0, 0, 0, 0];
    const evStub = { iswitch: isw };
    globalThis.SeEvent = {
        setISwitch(ev, i, v) { if (i >= 0 && i <= 3) ev.iswitch[i] = v ? 1 : 0; }
    };
    await SeInterpreter.run([
        { type: 'VariableModel', layer: 0, parm: [2, 1, 0, 0, 0, 0] }, // A 开启
        { type: 'VariableModel', layer: 0, parm: [2, 1, 1, 0, 0, 0] }, // B 开启
        { type: 'VariableModel', layer: 0, parm: [2, 0, 0, 0, 0, 0] }  // A 关闭
    ], { event: evStub });
    ok('独立开关 A 开→关、B 开（只作用于当前事件）',
        isw[0] === 0 && isw[1] === 1 && isw[2] === 0 && isw[3] === 0,
        JSON.stringify(isw));
    delete globalThis.SeEvent;
}

/* ---------------- 普通开关 ---------------- */
{
    fresh();
    await SeInterpreter.run([
        { type: 'VariableModel', layer: 0, parm: [1, 1, 0, 0, 0, 0] }, // s1 开启
        { type: 'VariableModel', layer: 0, parm: [1, 1, 2, 0, 0, 0] }  // s3 开启
    ], {});
    ok('开关 [1, 状态, 编号, 0, 0, 0]',
        SeInterpreter.getSwitch(0) === 1 && SeInterpreter.getSwitch(2) === 1 && SeInterpreter.getSwitch(1) === 0,
        JSON.stringify(SeInterpreter.getSwitches()));
    await SeInterpreter.run([
        { type: 'VariableModel', layer: 0, parm: [1, 0, 0, 0, 0, 0] }
    ], {});
    ok('开关关闭写回', SeInterpreter.getSwitch(0) === 0);
}

/* ---------------- 更多：跳出循环 / 事件中断 / 公共事件 / 输入数值 ---------------- */
{
    fresh();
    await SeInterpreter.run([
        C([0, 0, 0, 0, 0, 0]),                       // var0 = 0
        { type: 'LoopModel', layer: 0 },
        { type: 'VariableModel', layer: 1, parm: [0, 1, 0, 0, 1, 0] },   // var0 += 1
        { type: 'MoreModel', layer: 1, parm: [7, 0, 0] },                // 跳出循环
        { type: 'VariableModel', layer: 1, parm: [0, 1, 0, 0, 100, 0] }, // 不应执行
        { type: 'JudgeEndModel', layer: 0 }
    ], {});
    ok('更多 7 跳出循环（只累加一次）', SeInterpreter.getVar(0) === 1);
}

{
    fresh();
    const before = SeInterpreter.getVar(1);
    await SeInterpreter.run([
        C([0, 0, 1, 0, 99, 0]),                      // var1 = 99
        { type: 'MoreModel', layer: 0, parm: [3, 0, 0] },  // 事件中断
        C([0, 0, 1, 0, 1, 0])                        // 不应执行
    ], {});
    ok('更多 3 事件中断（后续指令不执行）', SeInterpreter.getVar(1) === 99 && before === 7);
}

{
    fresh();
    SeInterpreter.setCommonEvents([
        { id: 3, name: '设置', commandList: [C([0, 0, 4, 0, 55, 0])] },
        { id: 9, name: '空', commandList: [] }
    ]);
    await SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [1, 3, 0] }], {});
    ok('更多 1 执行公共事件', SeInterpreter.getVar(4) === 55);
    await SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [1, 77, 0] }], {});
    ok('公共事件不存在不崩溃', SeInterpreter.getVar(4) === 55);
    SeInterpreter.setCommonEvents([]);
}

{
    fresh();
    globalThis.SePromptNumber = async () => '123456789012';  // 12 位 → 截到 9 位
    await SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [4, 2, 0] }], {});
    ok('更多 4 输入数值并截到 9 位上限', SeInterpreter.getVar(2) === 999999999);
    globalThis.SePromptNumber = async () => '-42';
    await SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [4, 2, 0] }], {});
    ok('更多 4 支持负数', SeInterpreter.getVar(2) === -42);
    delete globalThis.SePromptNumber;
}

/* ---------------- 跳转（同图） ---------------- */
{
    fresh();
    const moved = [];
    globalThis.SeMap = { getMapId: () => 0, getWidth: () => 10, getHeight: () => 8 };
    globalThis.SePlayer = { setPosition: (x, y, d) => moved.push([x, y, d]) };
    globalThis.SeCamera = { setTarget() {}, setSmoothness() {}, reset() {} };
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [0, 0, 23, 0, 0, 0] }], {});
    ok('跳转：Pos 23 在宽 10 的地图 = (3,2)', moved.length === 1 && moved[0][0] === 3 && moved[0][1] === 2);
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [1, 0, 0, 0, 0, 0] }], {});
    ok('跳转：克隆模板未实现时不移动', moved.length === 1);
    delete globalThis.SeMap; delete globalThis.SePlayer; delete globalThis.SeCamera;
}

/* ---------------- 输出 ---------------- */
let failed = 0;
for (const [name, pass] of results) {
    console.log(`${pass ? '✅' : '❌'} ${name}`);
    if (!pass) failed++;
}
console.log(`\n${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
