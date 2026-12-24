/**
 * cmdschema 测试 — 类型表完整性、默认结构、槽位补全、摘要
 * 运行：node editor/test/cmdschema.mjs
 */
import vm from 'node:vm';
import fs from 'node:fs';

const sandbox = { console };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL('../js/cmdschema.js', import.meta.url), 'utf8'), sandbox);
const C = sandbox.window.CmdSchema;

let pass = 0;
const t = (name, ok) => { console.log((ok ? '  \u2705 ' : '  \u274c ') + name); if (ok) pass++; else process.exitCode = 1; };

const all = C.list();
t('类型表覆盖 19 种', all.length === 19);
t('每种都有中文名与分组', all.every((x) => x.cn && x.group));

for (const x of all) {
    const cmd = C.make(x.type);
    t(`make(${x.type}) 带回 type`, cmd.type === x.type);
}
t('parm 不共享引用', (() => {
    const a = C.make('VariableModel');
    const b = C.make('VariableModel');
    a.parm[2] = 9;
    return b.parm[2] === 0;
})());

t('未声明槽位补成参数', (() => {
    const f = C.fields({ type: 'MoreModel', parm: [9, 2, 3] });
    return f.length === 3 && f[2].label === '参数 2' && f[2].p === 2;
})());

t('变量摘要可读', C.summary({ type: 'VariableModel', parm: [0, 1, 3, 0, 5, 0] }) === 'v4 += 5');
t('条件摘要可读', C.summary({ type: 'DecideModel', parm: [0, 2, 0, 10, 0, 0] }) === '变量2 = 10');
t('条件比较符 3/4/5 为 ≥ / ≤ / <', (() => {
    const opts = C.fields({ type: 'DecideModel', parm: [0, 2, 3, 10, 0, 0] }).find((x) => x.p === 2).options;
    return opts[3][1] === '≥' && opts[4][1] === '≤' && opts[5][1] === '<' &&
        C.summary({ type: 'DecideModel', parm: [0, 20, 3, 62, 0, 0] }) === '变量20 ≥ 62' &&
        C.summary({ type: 'DecideModel', parm: [0, 20, 4, 63, 0, 0] }) === '变量20 ≤ 63';
})());
t('跳转摘要可读', C.summary({ type: 'JumpModel', parm: [0, 0, 7, 0, 0, 0] }) === '主角 → #7 · 地图0');
t('变量跳转摘要可读', C.summary({ type: 'JumpModel', parm: [1, 0, 7, 6, 8, 0] }) === '主角 → 变量7,8 · 地图变量6');
t('克隆模板摘要可读', C.summary({ type: 'JumpModel', parm: [2, 2, 23, 0, 0, 0] }) === '克隆模板2 → #23');
t('事件跳转摘要不显示地图', C.summary({ type: 'JumpModel', parm: [0, 4, 23, 0, 0, 0] }) === '事件4 → #23');
t('空行摘要', C.summary({ type: 'AddModel', parm: [0, 0, 0, 0, 0, 0] }) === '');
t('等待帧数摘要', C.summary({ type: 'MoreModel', parm: [0, 12, 0] }) === '等待 12 帧');
t('等待帧数字段按模式给', (() => {
    const f = C.fields({ type: 'MoreModel', parm: [0, 12, 0] });
    return f.length === 3 && f[1].label === '帧数' && f[1].p === 1;
})());
t('未确认模式也给出三个参数槽', (() => {
    const f = C.fields({ type: 'MoreModel', parm: [5, 5, 0] });
    return f.length === 3 && f[0].p === 0;
})());
t('暂态代理字段按取值方式给', (() => {
    const f = C.fields({ type: 'MoreModel', parm: [5, 0, 1] });
    return f.find((x) => x.p === 2).options.length === 3 &&
        f.find((x) => x.p === 1).label === '变量编号';
})());
t('暂态代理摘要可读', C.summary({ type: 'MoreModel', parm: [5, 2, 0] }) === '暂态代理 → 事件 2');
t('暂态代理原事件摘要', C.summary({ type: 'MoreModel', parm: [5, 0, 2] }) === '暂态代理 → 原事件');
t('更多功能选项完整', (() => {
    const f = C.fields({ type: 'MoreModel', parm: [0, 12, 0] });
    return f[0].options.length === 7 &&
        f[0].options.some((o) => o[0] === 6 && o[1] === '输入点击') &&
        f[0].options.some((o) => o[0] === 4 && o[1] === '输入数值');
})());
t('输入点击字段与摘要', (() => {
    const f = C.fields({ type: 'MoreModel', parm: [6, 3, 0] });
    return f.find((x) => x.p === 1).label === '存入变量' && f.find((x) => x.p === 1).kind === 'var' &&
        C.summary({ type: 'MoreModel', parm: [6, 3, 0] }) === '输入点击 → 变量 3';
})());
t('输入数值摘要', C.summary({ type: 'MoreModel', parm: [4, 2, 0] }) === '输入数值 → 变量 2');
t('公共事件摘要', C.summary({ type: 'MoreModel', parm: [1, 8, 0] }) === '公共事件 8');
t('事件中断与跳出循环摘要', C.summary({ type: 'MoreModel', parm: [3, 0, 0] }) === '事件中断' &&
    C.summary({ type: 'MoreModel', parm: [7, 0, 0] }) === '跳出循环');
t('未知类型给出空摘要', C.summary({ type: 'NopeModel' }) === '');
t('系统操作摘要可读', C.summary({ type: 'SysEveModel', operate: 3 }) === '呼叫存档');
t('系统操作字段带 12 项选项', (() => {
    const f = C.fields({ type: 'SysEveModel', operate: 0 });
    return f.length === 1 && f[0].options.length === 12 && f[0].options[9][1] === '呼叫读档';
})());
t('未知系统操作回退为数字', C.summary({ type: 'SysEveModel', operate: 99 }) === '操作 99');

t('商店指令模式字段与摘要', (() => {
    const f = C.fields({ type: 'ShopModel', sele: 0, stuffs: [] });
    const mode = f.find((x) => x.key === 'sele');
    const made = C.make('ShopModel');
    return mode && mode.options.length === 3 && mode.options[2][1] === '只卖' &&
        made.type === 'ShopModel' && made.sele === 0 && Array.isArray(made.stuffs) && made.stuffs.length === 0 &&
        C.summary({ type: 'ShopModel', sele: 2, stuffs: [{ para: [0, 0, -1] }, { para: [1, 0, 5] }] }) === '只卖 · 2 件商品';
})());

t('字段带选项', (() => {
    const f = C.fields({ type: 'VariableModel', parm: [0, 0, 0, 0, 0, 0] });
    const op = f.find((x) => x.p === 1);
    return op && op.options.length === 3 && op.options[1][1] === '加';
})());

/* ---------------- 变量操作：增减物品/武器/防具/金钱 ---------------- */
t('增减物品字段与摘要', (() => {
    const f = C.fields({ type: 'VariableModel', parm: [4, 0, 1, 3, 0, 0] });
    const op = f.find((x) => x.p === 1);
    const target = f.find((x) => x.p === 2);
    const qty = f.find((x) => x.p === 3);
    const src = f.find((x) => x.p === 4);
    return op && op.options.length === 2 && op.options[1][1] === '减少' &&
        target && target.label === '物品编号' && target.kind === 'num' && target.min === 0 &&
        qty && qty.label === '数量 / 变量' &&
        src && src.options[0][1] === '常量' && src.options[1][1] === '变量' &&
        C.summary({ type: 'VariableModel', parm: [4, 0, 1, 3, 0, 0] }) === '增加物品#1 ×3';
})());
t('增减武器（名字随类型与变量数量）', (() => {
    const f = C.fields({ type: 'VariableModel', parm: [5, 1, 2, 0, 1, 0] });
    const target = f.find((x) => x.p === 2);
    return target && target.label === '武器编号' &&
        C.summary({ type: 'VariableModel', parm: [5, 1, 2, 0, 1, 0] }) === '减少武器#2 ×v1';
})());
t('增减防具摘要', C.summary({ type: 'VariableModel', parm: [6, 0, 3, 2, 0, 0] }) === '增加防具#3 ×2');
t('增减金钱字段与摘要', (() => {
    const f = C.fields({ type: 'VariableModel', parm: [7, 1, 50, 0, 0, 0] });
    const op = f.find((x) => x.p === 1);
    const qty = f.find((x) => x.p === 2);
    const src = f.find((x) => x.p === 4);
    return op && op.options[0][1] === '增加' &&
        qty && qty.label === '数量 / 变量' &&
        src && src.kind === 'select' &&
        C.summary({ type: 'VariableModel', parm: [7, 1, 50, 0, 0, 0] }) === '减少金钱 ×50' &&
        C.summary({ type: 'VariableModel', parm: [7, 0, 0, 0, 1, 0] }) === '增加金钱 ×v1';
})());

console.log(`\n${pass} 项通过`);
