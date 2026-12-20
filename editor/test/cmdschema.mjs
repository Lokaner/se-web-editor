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
t('类型表覆盖 18 种', all.length === 18);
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
    const f = C.fields({ type: 'MoreModel', parm: [1, 2, 3] });
    return f.length === 3 && f[2].label === '参数 2' && f[2].p === 2;
})());

t('变量摘要可读', C.summary({ type: 'VariableModel', parm: [0, 1, 3, 0, 5, 0] }) === 'v4 += 5');
t('条件摘要可读', C.summary({ type: 'DecideModel', parm: [0, 2, 0, 10, 0, 0] }) === '变量2 = 10');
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
t('未知类型给出空摘要', C.summary({ type: 'NopeModel' }) === '');
t('系统操作摘要可读', C.summary({ type: 'SysEveModel', operate: 3 }) === '呼叫存档');
t('系统操作字段带 12 项选项', (() => {
    const f = C.fields({ type: 'SysEveModel', operate: 0 });
    return f.length === 1 && f[0].options.length === 12 && f[0].options[9][1] === '呼叫读档';
})());
t('未知系统操作回退为数字', C.summary({ type: 'SysEveModel', operate: 99 }) === '操作 99');

t('字段带选项', (() => {
    const f = C.fields({ type: 'VariableModel', parm: [0, 0, 0, 0, 0, 0] });
    const op = f.find((x) => x.p === 1);
    return op && op.options.length === 3 && op.options[1][1] === '加';
})());

console.log(`\n${pass} 项通过`);
