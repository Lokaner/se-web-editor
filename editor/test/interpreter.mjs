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
let inputResets = 0;
globalThis.SeInput = {
    isPressed: (k) => keys.has(k),
    consume: (k) => keys.delete(k),
    reset: () => { inputResets++; }
};

const calls = [];
globalThis.SeCommandHandlers = {
    DialogModel: { execute: (cmd) => { calls.push('dialog:' + (cmd.content || '')); } },
    PhotoModel: { execute: (cmd) => { calls.push('photo:' + (cmd.path || '')); } }
};

(0, eval)(fs.readFileSync(path.join(root, 'player/command/SeInterpreter.js'), 'utf8'));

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

    // 比较符编码：3 ≥ / 4 ≤ / 5 <（原版标题地图的点击条件为 [≥N] 套 [≤N+1]）
    const cmpCases = [
        [2, 4, 3, true], [2, 4, 4, false], [2, 4, 5, false],      // >
        [3, 4, 4, true], [3, 4, 5, false], [3, 5, 4, true],  // ≥
        [4, 4, 4, true], [4, 5, 4, false], [4, 4, 5, true],  // ≤
        [5, 4, 5, true], [5, 5, 4, false],      // <
        [0, 4, 4, true], [1, 4, 4, false]
    ];
    for (const [op, left, value, expected] of cmpCases) {
        fresh();
        SeInterpreter.setVar(3, left);
        await SeInterpreter.run([
            C([0, 0, 2, 0, 1, 0]),
            { type: 'DecideModel', layer: 0, parm: [0, 3, op, value, 0, 0] },
            { type: 'VariableModel', layer: 1, parm: [0, 0, 4, 0, 77, 0] },
            { type: 'JudgeEndModel', layer: 0 }
        ], {});
        ok(`比较符 ${op}: ${left} 对 ${value} 应为 ${expected}`, (SeInterpreter.getVar(4) === 77) === expected,
            { op, left, value, got: SeInterpreter.getVar(4) });
    }

    // 原版标题事件模型：点击 63 应命中 [≥62 且 ≤63] 分支并继续执行后续指令
    fresh();
    SeInterpreter.setVar(20, 63);
    await SeInterpreter.run([
        { type: 'DecideModel', layer: 0, parm: [0, 20, 3, 62, 0, 0] },
        { type: 'DecideModel', layer: 1, parm: [0, 20, 4, 63, 0, 0] },
        { type: 'VariableModel', layer: 2, parm: [0, 0, 6, 0, 2, 0] },
        { type: 'AddModel', layer: 2 },
        { type: 'JudgeEndModel', layer: 1 },
        { type: 'JudgeEndModel', layer: 0 },
        C([0, 0, 7, 0, 9, 0])
    ], {});
    ok('标题点击条件 >=62 且 <=63 命中 63', SeInterpreter.getVar(6) === 2);
    ok('标题点击分支后续指令继续执行', SeInterpreter.getVar(7) === 9);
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
        { type: 'NoSuchModel', layer: 0 },
        { type: 'NoSuchModel', layer: 0 }
    ], {});
    console.warn = origWarn;
    ok('未知指令只警告一次', warned.filter((w) => w.includes('NoSuchModel')).length === 1);
}

/* ---------------- 8. MoreModel：等待帧 / 输入点击 ---------------- */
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
    ok('输入点击会卡住等待点击', SeInterpreter.getVar(3) === 0);
    handler({ clientX: 96, clientY: 64 }); // 格子 (3,2) → 2*10+3
    await p;
    ok('点击后写入格子绝对坐标', SeInterpreter.getVar(3) === 23);
}

{
    fresh();
    // UI 画布逻辑尺寸 1152×720，但地图视口仍是 512×320；CSS 又被放大 2 倍
    globalThis.SeUI.LOGICAL_WIDTH = 1152;
    globalThis.SeUI.LOGICAL_HEIGHT = 720;
    globalThis.SeMap = { getWidth: () => 40, getHeight: () => 30 };
    globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }) };
    let handler = null;
    SeInterpreter.bindCanvas({
        width: 512,
        height: 320,
        addEventListener(t, f) { if (t === 'pointerdown') handler = f; },
        getBoundingClientRect: () => ({ left: 100, top: 50, width: 1024, height: 640 })
    });
    const p = SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [6, 4, 0] }], {});
    await new Promise((r) => setTimeout(r, 10));
    handler({ clientX: 100 + 192, clientY: 50 + 128, button: 0 }); // CSS (192,128) → 地图 (96,64) → 格子 (3,2)
    await p;
    ok('点击输入按地图视口与 CSS 缩放换算', SeInterpreter.getVar(4) === 2 * 40 + 3);
    globalThis.SeUI.LOGICAL_WIDTH = 512;
    globalThis.SeUI.LOGICAL_HEIGHT = 320;
    globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }) };
}

{
    fresh();
    globalThis.SeMap = { getWidth: () => 10, getHeight: () => 8 };
    globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }), getZoom: () => 2 };
    let handler = null;
    SeInterpreter.bindCanvas({
        width: 512,
        height: 320,
        addEventListener(t, f) { if (t === 'pointerdown') handler = f; },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 512, height: 320 })
    });
    const p = SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [6, 5, 0] }], {});
    await new Promise((r) => setTimeout(r, 10));
    handler({ clientX: 96, clientY: 64, button: 0 }); // zoom 2 → 世界 (48,32) → 格子 (1,1)
    await p;
    ok('点击输入按特写缩放换算', SeInterpreter.getVar(5) === 1 * 10 + 1);
    globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }) };
}

{
    fresh();
    globalThis.SeRuntimeUI = {
        getInputHidden: () => true,
        isWorldBlocked: () => false,
        getMode: () => 'game'
    };
    globalThis.SeMap = { getWidth: () => 10, getHeight: () => 8 };
    globalThis.SeCamera = { getPosition: () => ({ x: 0, y: 0 }) };
    let handler = null;
    SeInterpreter.bindCanvas({
        width: 512,
        height: 320,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 512, height: 320 }),
        addEventListener(t, f) { if (t === 'pointerdown') handler = f; }
    });
    const p = SeInterpreter.run([{ type: 'MoreModel', layer: 0, parm: [6, 6, 0] }], {});
    await new Promise((r) => setTimeout(r, 10));
    handler({ clientX: 64, clientY: 96, button: 0 }); // 格子 (2,3) → 3*10+2
    await p;
    ok('隐藏输入时点击输入仍可用', SeInterpreter.getVar(6) === 3 * 10 + 2, SeInterpreter.getVar(6));
    delete globalThis.SeRuntimeUI;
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

/* ---------------- 暂态代理（MoreModel 5） ---------------- */
{
    fresh();
    const iswA = [0, 0, 0, 0];
    const iswB = [0, 0, 0, 0];
    const evA = { id: 1, iswitch: iswA };
    const evB = { id: 2, iswitch: iswB };
    globalThis.SeEvent = {
        setISwitch(ev, i, v) { if (i >= 0 && i <= 3) ev.iswitch[i] = v ? 1 : 0; },
        getById(id) { return [evA, evB].find((e) => e.id === id) || null; }
    };
    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [5, 2, 0] }, // 代理到事件 2
        { type: 'VariableModel', layer: 0, parm: [2, 1, 0, 0, 0, 0] } // 目标事件独立开关 A 开
    ], { event: evA });
    ok('暂态代理：独立开关作用于被代理事件', iswA[0] === 0 && iswB[0] === 1,
        JSON.stringify({ iswA, iswB }));

    fresh();
    SeInterpreter.setVar(0, 2);
    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [5, 0, 1] }, // 变量 0 → 事件 2
        { type: 'VariableModel', layer: 0, parm: [2, 1, 1, 0, 0, 0] } // 目标事件独立开关 B 开
    ], { event: evA });
    ok('暂态代理：按变量取目标事件', iswB[1] === 1);

    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [5, 0, 2] }, // 恢复原事件
        { type: 'VariableModel', layer: 0, parm: [2, 1, 2, 0, 0, 0] } // 原事件独立开关 C 开
    ], { event: evA });
    ok('暂态代理：原事件方式恢复执行者', iswA[2] === 1 && iswB[2] === 0);

    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [5, -1, 0] },
        { type: 'VariableModel', layer: 0, parm: [2, 1, 2, 0, 0, 0] }
    ], { event: evA });
    ok('暂态代理：本事件(-1)指向原执行者', iswA[2] === 1 && iswB[2] === 0);

    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [5, 99, 0] }, // 不存在的目标
        { type: 'VariableModel', layer: 0, parm: [2, 1, 3, 0, 0, 0] }
    ], { event: evA });
    ok('暂态代理：目标不存在时保持原事件', iswA[3] === 1);

    evA.dir = 'up';
    evB.dir = 'up';
    globalThis.SeEvent.getDirection = (ev) => ev.dir || 'down';
    globalThis.SeEvent.setDirection = (ev, d) => { ev.dir = d; };
    globalThis.SeEvent.isMoving = () => false;
    await SeInterpreter.run([
        { type: 'MoreModel', layer: 0, parm: [5, 2, 0] },
        {
            type: 'MoveModel', layer: 0, targetID: -1, loop: 0, wait: 1, must: 0,
            moveList: [{ type: 'MoveItemModel', layer: 0, code: 4 }] // 向下
        }
    ], { event: evA });
    ok('暂态代理：MoveModel targetID=-1 作用于被代理事件',
        evB.dir === 'down' && evA.dir === 'up', JSON.stringify({ a: evA.dir, b: evB.dir }));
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

/* ---------------- 跳转：跳转对象 / 变量坐标 / 克隆模板 ---------------- */
{
    fresh();
    const moved = [];
    const eventMoves = [];
    const clones = [];
    globalThis.SeMap = { getMapId: () => 0, getWidth: () => 10, getHeight: () => 8 };
    globalThis.SePlayer = { setPosition: (x, y, d) => moved.push([x, y, d]) };
    globalThis.SeCamera = { setTarget() {}, setSmoothness() {}, reset() {} };
    globalThis.SeEvent = {
        getById: (id) => (id === 4 ? { id: 4 } : null),
        setPosition: (ev, x, y) => eventMoves.push([ev.id, x, y]),
        addTemplateEvent: async (tpl, x, y) => clones.push([tpl.Id, x, y])
    };
    SeInterpreter.setStuffs([{ Id: 2, Name: '测试模板' }]);

    // 0 直接指定：p2 = Pos
    inputResets = 0;
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [0, 0, 23, 0, 0, 0] }], {});
    ok('跳转：Pos 23 在宽 10 的地图 = (3,2)', moved.length === 1 && moved[0][0] === 3 && moved[0][1] === 2);
    ok('跳转主角：重置移动/输入状态', inputResets === 1);

    // p1 = 事件 id（同图）
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [0, 4, 23, 0, 0, 0] }], {});
    ok('跳转：p1=事件4 移动事件而非主角', eventMoves.length === 1 && eventMoves[0][0] === 4 && eventMoves[0][1] === 3 && moved.length === 1);
    ok('跳转事件：不重置玩家输入状态', inputResets === 1);

    // p1 = 本事件（-1）
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [0, -1, 9, 0, 0, 0] }], { event: { id: 4 } });
    ok('跳转：p1=-1 指向本事件', eventMoves.length === 2 && eventMoves[1][0] === 4 && eventMoves[1][1] === 9 && eventMoves[1][2] === 0);

    // 1 变量指定：p2/p4 为 X/Y 变量，p3 为地图变量
    fresh();
    SeInterpreter.setVar(6, 0);   // 地图变量 -> 地图 0
    SeInterpreter.setVar(7, 3);   // X
    SeInterpreter.setVar(8, 2);   // Y
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [1, 0, 7, 6, 8, 0] }], {});
    ok('跳转：p1模式 变量X/Y+地图变量', moved.length === 2 && moved[1][0] === 3 && moved[1][1] === 2);

    // 1 变量指定且 p4 = -1：p2 为单坐标变量
    fresh();
    SeInterpreter.setVar(6, 0);
    SeInterpreter.setVar(7, 23);
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [1, 0, 7, 6, -1, 0] }], {});
    ok('跳转：p4=-1 单坐标变量', moved.length === 3 && moved[2][0] === 3 && moved[2][1] === 2);

    // 2 克隆模板直接指定：p1 = 模板 id，p2 = Pos
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [2, 2, 23, 0, 0, 0] }], {});
    ok('克隆模板：直接模式读取模板并在目标位置生成', clones.length === 1 && clones[0][0] === 2 && clones[0][1] === 3 && clones[0][2] === 2);

    // 3 克隆模板变量指定
    fresh();
    SeInterpreter.setVar(7, 4);
    SeInterpreter.setVar(8, 1);
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [3, 2, 7, 0, 8, 0] }], {});
    ok('克隆模板：变量模式使用 X/Y 变量', clones.length === 2 && clones[1][1] === 4 && clones[1][2] === 1);

    // 模板不存在：不生成、不崩溃
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [2, 99, 3, 0, 0, 0] }], {});
    ok('克隆模板：模板不存在不生成', clones.length === 2);

    // 事件不能跨图
    await SeInterpreter.run([{ type: 'JumpModel', layer: 0, parm: [0, 4, 23, 1, 0, 0] }], {});
    ok('事件跨图被拒绝', eventMoves.length === 2);

    SeInterpreter.setStuffs([]);
    delete globalThis.SeMap; delete globalThis.SePlayer; delete globalThis.SeCamera; delete globalThis.SeEvent;
}

/* ---------------- 库存（物品 / 武器 / 防具 / 金钱） ---------------- */
{
    fresh();
    const inv0 = SeInterpreter.getInventory();
    ok('库存初始为空', inv0.items.length === 0 && inv0.weapons.length === 0 &&
        inv0.armors.length === 0 && inv0.money === 0);

    await SeInterpreter.run([
        C([4, 0, 2, 3, 0, 0]), // 物品 2 加 3
        C([4, 0, 2, 2, 0, 0]), // 再加 2 → 5
        C([4, 1, 2, 4, 0, 0]), // 减 4 → 1
        C([5, 0, 0, 1, 0, 0]), // 武器 0 加 1
        C([6, 0, 4, 2, 0, 0]), // 防具 4 加 2
        C([4, 0, 1, 3, 0, 0]), // 物品 1 加 3
        C([4, 1, 1, 5, 0, 0]), // 减到负数被夹到 0
        C([4, 1, 0, 2, 0, 0]), // 未持有的物品减：不执行、不产生负库存
        C([4, 0, 2, -1, 0, 0]), // 增加负数 = 减少 → 0
        C([5, 1, 0, 1, 0, 0]), // 武器 0 减到 0
        C([6, 1, 4, 2, 0, 0]), // 防具 4 减到 0
        C([7, 0, 25, 0, 0, 0]) // 金钱 +25
    ], {});

    const inv1 = SeInterpreter.getInventory();
    ok('物品增减：加/减/夹到 0', inv1.items[2] === 0 && inv1.items[1] === 0 && !inv1.items[0], inv1.items);
    ok('武器/防具增减并夹到 0', inv1.weapons[0] === 0 && inv1.armors[4] === 0, inv1);
    ok('金钱增加', inv1.money === 25, inv1.money);

    // 变量开关：[4] = 1 时数量取 parm[3] 指向的变量（var0 = 5），金钱取 parm[2] 指向的变量
    await SeInterpreter.run([
        C([4, 0, 3, 0, 1, 0]), // 物品 3 += var0 = 5
        C([7, 0, 0, 0, 1, 0])  // 金钱 += var0 = 5 → 6? (变量编号仍是 0 以外的按实际)
    ], {});
    const inv2 = SeInterpreter.getInventory();
    ok('变量数量：物品 3 = var0(5)', inv2.items[3] === 5, { items: inv2.items, var0: SeInterpreter.getVar(0) });

    // 直接接口
    ok('addInventory 返回值', SeInterpreter.addInventory('weapons', 1, 4) === 4);
    ok('setInventory 整体覆盖', SeInterpreter.setInventory({ items: [1, 2], weapons: [], armors: [3], money: 9 }).money === 9);

    // 状态快照含库存，setState 可恢复
    const snap = SeInterpreter.getState();
    ok('getState 提供库存快照', snap.inventory && snap.inventory.items[0] === 1 &&
        snap.inventory.armors[0] === 3 && snap.inventory.money === 9, snap.inventory);
    SeInterpreter.setInventory({ items: [], weapons: [], armors: [], money: 0 });
    SeInterpreter.setState({ vars: [0], switches: [0], inventory: snap.inventory });
    const inv3 = SeInterpreter.getInventory();
    ok('setState 恢复库存', inv3.items[0] === 1 && inv3.items[1] === 2 && inv3.armors[0] === 3 && inv3.money === 9, inv3);
}

/* ---------------- 公共事件触发入口 ---------------- */
{
    fresh();
    let ran = null, running = false;
    globalThis.SeCommand = {
        isRunning: () => running,
        run(list, ctx) {
            ran = { list, ctx };
            running = true;
            return Promise.resolve(1).then(() => { running = false; });
        }
    };
    SeInterpreter.setCommonEvents([
        { id: 4, name: '设置', commandList: [C([0, 0, 3, 0, 77, 0])] },
        { id: 9, name: '空', commandList: [] }
    ]);
    const started = SeInterpreter.triggerCommonEvent(4);
    await new Promise((r) => setTimeout(r, 0));
    ok('triggerCommonEvent 执行公共事件命令列表', started === true && ran !== null &&
        ran.ctx.commonId === 4 && Array.isArray(ran.list) && ran.list.length === 1,
        { started, ran });
    ok('triggerCommonEvent 不可用 id 返回 false', SeInterpreter.triggerCommonEvent(99) === false);
    ok('空命令公共事件不启动', SeInterpreter.triggerCommonEvent(9) === false);
    running = true;
    ok('有命令执行中时不重复触发', SeInterpreter.triggerCommonEvent(4) === false);
    running = false;
    SeInterpreter.setCommonEvents([]);
    delete globalThis.SeCommand;
}

/* ---------------- 系统操作 SysEveModel ---------------- */
{
    fresh();
    const seen = [];
    globalThis.SeRuntimeUI = {
        async systemOperate(op) { seen.push(op); return true; }
    };
    await SeInterpreter.run([
        { type: 'SysEveModel', layer: 0, operate: 4 },
        { type: 'SysEveModel', layer: 0, operate: 5 },
        { type: 'SysEveModel', layer: 0, operate: 6 }
    ], {});
    ok('SysEveModel 按顺序委托 SeRuntimeUI.systemOperate', seen.join(',') === '4,5,6', seen);

    let resolvePanel = null;
    const order = [];
    globalThis.SeRuntimeUI = {
        systemOperate(op) {
            order.push('op:' + op);
            return new Promise((r) => { resolvePanel = r; });
        }
    };
    fresh();
    const running = SeInterpreter.run([
        { type: 'SysEveModel', layer: 0, operate: 2 },
        C([0, 0, 0, 0, 42, 0])
    ], {});
    await new Promise((r) => setTimeout(r, 0));
    ok('SysEveModel 面板操作阻塞后续指令', order.join(',') === 'op:2' && SeInterpreter.getVar(0) === 5,
        { order, v: SeInterpreter.getVar(0) });
    resolvePanel(true);
    await running;
    ok('SysEveModel 面板关闭后继续后续指令', SeInterpreter.getVar(0) === 42, SeInterpreter.getVar(0));

    let resolveLoad = null;
    globalThis.SeRuntimeUI = {
        systemOperate() {
            return new Promise((r) => { resolveLoad = r; });
        }
    };
    fresh();
    const oldRun = SeInterpreter.run([
        { type: 'SysEveModel', layer: 0, operate: 9 },
        C([0, 0, 0, 0, 99, 0])
    ], {});
    await new Promise((r) => setTimeout(r, 0));
    SeInterpreter.reset();
    resolveLoad(true);
    await oldRun;
    ok('SysEveModel 期间 reset 后旧事件中止', SeInterpreter.getVar(0) === 5, SeInterpreter.getVar(0));

    delete globalThis.SeRuntimeUI;
    let threw = false;
    try {
        await SeInterpreter.run([{ type: 'SysEveModel', layer: 0, operate: 4 }], {});
    } catch (e) { threw = true; }
    ok('缺少 SeRuntimeUI 时 SysEveModel 安全跳过', !threw);

    globalThis.SeRuntimeUI = { async systemOperate() { return false; } };
    threw = false;
    try {
        await SeInterpreter.run([{ type: 'SysEveModel', layer: 0, operate: 99 }], {});
    } catch (e) { threw = true; }
    ok('未知系统操作安全跳过', !threw);
    delete globalThis.SeRuntimeUI;
    SeInterpreter.setCommonEvents([]);
}

/* ---------------- 商店 ShopModel ---------------- */
{
    const seen = [];
    globalThis.SeRuntimeUI = {
        async openShop(cmd) { seen.push(cmd && cmd.sele); return true; }
    };
    fresh();
    await SeInterpreter.run([
        { type: 'ShopModel', layer: 0, sele: 0, stuffs: [] },
        C([0, 0, 0, 0, 88, 0])
    ], {});
    ok('ShopModel 委托 SeRuntimeUI.openShop 并继续执行',
        seen.join(',') === '0' && SeInterpreter.getVar(0) === 88,
        { seen, v: SeInterpreter.getVar(0) });

    let resolveShop = null;
    const order = [];
    globalThis.SeRuntimeUI = {
        openShop(cmd) {
            order.push('shop:' + (cmd && cmd.sele));
            return new Promise((r) => { resolveShop = r; });
        }
    };
    fresh();
    const running = SeInterpreter.run([
        { type: 'ShopModel', layer: 0, sele: 1, stuffs: [] },
        C([0, 0, 0, 0, 42, 0])
    ], {});
    await new Promise((r) => setTimeout(r, 0));
    ok('ShopModel 阻塞后续指令', order.join(',') === 'shop:1' && SeInterpreter.getVar(0) === 5,
        { order, v: SeInterpreter.getVar(0) });
    resolveShop(true);
    await running;
    ok('商店关闭后继续后续指令', SeInterpreter.getVar(0) === 42, SeInterpreter.getVar(0));

    let resolveShopReset = null;
    globalThis.SeRuntimeUI = {
        openShop() { return new Promise((r) => { resolveShopReset = r; }); }
    };
    fresh();
    const oldShopRun = SeInterpreter.run([
        { type: 'ShopModel', layer: 0, sele: 0, stuffs: [] },
        C([0, 0, 0, 0, 99, 0])
    ], {});
    await new Promise((r) => setTimeout(r, 0));
    SeInterpreter.reset();
    resolveShopReset(true);
    await oldShopRun;
    ok('ShopModel 期间 reset 后旧事件中止', SeInterpreter.getVar(0) === 5, SeInterpreter.getVar(0));

    delete globalThis.SeRuntimeUI;
    let threw = false;
    try {
        await SeInterpreter.run([{ type: 'ShopModel', layer: 0, sele: 0, stuffs: [] }], {});
    } catch (e) { threw = true; }
    ok('缺少 SeRuntimeUI 时 ShopModel 安全跳过', !threw);

    globalThis.SeRuntimeUI = { async openShop() { return false; } };
    threw = false;
    try {
        await SeInterpreter.run([{ type: 'ShopModel', layer: 0, sele: 0, stuffs: [] }], {});
    } catch (e) { threw = true; }
    ok('openShop 返回 false 时 ShopModel 安全跳过', !threw);
    delete globalThis.SeRuntimeUI;
    SeInterpreter.setCommonEvents([]);
}

/* ---------------- 输出 ---------------- */
let failed = 0;
for (const [name, pass] of results) {
    console.log(`${pass ? '✅' : '❌'} ${name}`);
    if (!pass) failed++;
}
console.log(`\n${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
