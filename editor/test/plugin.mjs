/**
 * plugin.mjs — SePlugin 插件预留接口测试（无 DOM / 无插件加载器）
 *
 * 覆盖：受控 api、命令注册表与 CmdSchema/SeInterpreter 集成、事件总线、命名空间存储、
 * schema 字段扩展与导出策略（fallbackField/sidecar/serialize）、Save 导出目标、UI 插槽/组件/
 * override/wrap/hide、widget/订阅/UI 包、主题 link、manifest、UI.json 与命令撤销恢复。
 *
 * 用法：node editor/test/plugin.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let pass = 0;
function check(name, cond, extra) {
    console.log((cond ? '  ✅ ' : '  ❌ ') + name + (cond || extra === undefined ? '' : ' → ' + extra));
    if (cond) pass++;
    else process.exitCode = 1;
}
function makeWarnings() {
    const list = [];
    return { list, console: { log() {}, error() {}, warn() { list.push(Array.from(arguments).join(' ')); } } };
}

/* ---------------- 假 DOM（仅供 SePlugin 主题与插槽使用） ---------------- */
function makeEl(tag) {
    const el = {
        tagName: String(tag).toUpperCase(),
        style: { display: '' },
        attrs: {},
        children: [],
        parentNode: null,
        appendChild(child) {
            if (child.parentNode) child.parentNode.removeChild(child);
            child.parentNode = el;
            el.children.push(child);
            return child;
        },
        removeChild(child) {
            const i = el.children.indexOf(child);
            if (i >= 0) el.children.splice(i, 1);
            child.parentNode = null;
            return child;
        },
        setAttribute(k, v) { el.attrs[k] = String(v); },
        removeAttribute(k) { delete el.attrs[k]; },
        getAttribute(k) { return el.attrs[k] === undefined ? null : el.attrs[k]; }
    };
    return el;
}
const head = makeEl('head');
const documentElement = makeEl('html');
const fakeDoc = { head, documentElement, createElement: makeEl };

/* ================= 沙箱一：SePlugin 本体 ================= */
const warn1 = makeWarnings();
const sandbox = { console: warn1.console, document: fakeDoc };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'player/core/SePlugin.js'), 'utf8'), sandbox, { filename: 'SePlugin.js' });
const P = sandbox.SePlugin;

check('SePlugin 暴露版本与命名空间', !!P && P.version === '1.0.0' && Object.isFrozen(P));

const api = P.createApi('demo');
check('受控 api 五模块且冻结', Object.isFrozen(api) &&
    ['commands', 'schema', 'ui', 'events', 'storage'].every((k) => api[k] && Object.isFrozen(api[k])));
check('受控 api 不暴露 editor / emit / clear', !('editor' in api) &&
    api.events.emit === undefined && api.commands.clear === undefined);
check('api.ui 提供插槽/组件/widget/包/主题方法',
    ['defineSlot', 'mount', 'registerComponent', 'override', 'wrap', 'hide', 'renderComponent',
        'registerWidget', 'subscribe', 'getState', 'registerPackage', 'usePackage', 'registerTheme', 'useTheme']
        .every((k) => typeof api.ui[k] === 'function'));

/* ---------------- 1. 命令注册表 ---------------- */
const ran = [];
const cmdH1 = P.commands.registerCommand({
    id: 'TestModel', cn: '测试', group: '测试组',
    schema: { fields: [{ p: 0, k: 'x', label: 'X' }], make: () => ({ type: 'TestModel', parm: [1] }) },
    summary: (c) => 'x=' + c.parm[0],
    execute: (cmd) => ran.push(cmd)
});
let ce = P.commands.get('TestModel');
check('命令注册后可按 id 读取元数据', !!ce && ce.name === '测试' && ce.group === '测试组' &&
    Array.isArray(ce.fields) && ce.fields[0].label === 'X' && typeof ce.execute === 'function');
check('命令列表包含已注册命令', P.commands.list().some((x) => x.id === 'TestModel') && P.commands.has('TestModel'));
const cmdH2 = P.commands.registerCommand({ id: 'TestModel', name: '覆盖', execute: () => ran.push('base') });
check('后注册命令补丁覆盖同 id 字段', P.commands.get('TestModel').name === '覆盖');
cmdH2();
check('撤销后恢复前一份命令补丁', P.commands.get('TestModel').name === '测试');
cmdH1();
check('撤销最后一层后命令移除', !P.commands.has('TestModel') && P.commands.get('TestModel') === null);
const apiCmdH = api.commands.registerCommand({ id: 'ApiCmd', execute: () => {} });
check('api.commands 注册生效', api.commands.has('ApiCmd'));
apiCmdH();
check('api.commands 句柄可注销', !api.commands.has('ApiCmd'));

/* ---------------- 2. 事件总线 ---------------- */
const order = [];
const offLow = P.events.on('demo:ev', () => { order.push('low'); return 'L'; }, 0);
const offHigh = P.events.on('demo:ev', () => { order.push('high'); return 'H'; }, { priority: 10 });
const rets = await P.events.emit('demo:ev', { x: 1 });
check('事件按优先级倒序执行并收集结果', order.join(',') === 'high,low' && rets.join(',') === 'H,L');
offLow();
offHigh();
let onceCount = 0;
const offOnce = P.events.once('demo:once', () => { onceCount++; });
await P.events.emit('demo:once');
await P.events.emit('demo:once');
check('once 只触发一次', onceCount === 1 && offOnce() === false);
let errAfter = 0;
const badOff = P.events.on('demo:err', () => { throw new Error('boom'); });
P.events.on('demo:err', () => { errAfter++; });
await P.events.emit('demo:err');
badOff();
check('事件处理器抛错不影响后续', errAfter === 1);
let manual = 0;
const manualFn = () => { manual++; };
P.events.on('demo:manual', manualFn);
P.events.on('demo:manual', () => {});
const offRet = P.events.off('demo:manual', manualFn);
await P.events.emit('demo:manual');
check('events.off(event, handler) 精确移除', offRet === true && manual === 0);

/* ---------------- 3. 受控存储 ---------------- */
const sa = P.createApi('alpha').storage;
const sb = P.createApi('beta').storage;
sa.set('k', { v: 1 });
sb.set('k', { v: 2 });
check('storage 按插件 id 隔离', sa.get('k').v === 1 && sb.get('k').v === 2 && sa.keys().join(',') === 'k');
sa.remove('k');
check('storage remove / fallback', sa.get('k', 'fallback') === 'fallback' && sb.get('k').v === 2);

/* ---------------- 4. manifest ---------------- */
const m = P.manifest.validate({
    id: 'm1', type: 'theme', entry: 'm1.js', assets: ['a.css'], priority: 2,
    requires: ['core'], conflicts: ['m2'], name: '主题一'
});
check('manifest 校验并补默认值', m.id === 'm1' && m.type === 'theme' && m.priority === 2 &&
    m.assets[0] === 'a.css' && Object.isFrozen(m));
let threw = false;
try { P.manifest.validate({ id: 'bad', type: 'unknown' }); } catch (e) { threw = true; }
check('manifest 拒绝未知类型', threw);
const mh = P.manifest.register({ id: 'm2', type: 'ui' });
check('manifest 注册可列出', !!P.manifest.get('m2') && P.manifest.get('m2').type === 'ui' &&
    P.manifest.list().some((x) => x.id === 'm2'));
mh();
check('manifest 撤销后移除', P.manifest.get('m2') === null);

/* ---------------- 5. UI 插槽 / 组件 / override / wrap / hide ---------------- */
const slot = makeEl('div');
const btn = makeEl('button');
btn.style.display = 'inline-block';
const slotH = P.ui.defineSlot('toolbar-right', slot);
const mountH = api.ui.mount('toolbar-right', btn);
check('插槽 mount 把节点挂到对应 DOM', btn.parentNode === slot && slot.children.length === 1);
mountH();
check('mount 句柄移除节点', btn.parentNode === null && slot.children.length === 0);
const mountH2 = api.ui.mount('toolbar-right', btn);
check('重复 mount 再次挂载', btn.parentNode === slot);
mountH2();
slotH();

const btn2 = makeEl('button');
btn2.style.display = 'inline-block';
const compH = api.ui.registerComponent('toolbar.save', { element: btn2 });
const hideH = api.ui.hide('toolbar.save');
check('hide 隐藏已注册组件', btn2.style.display === 'none');
hideH();
check('hide 撤销后恢复原 display', btn2.style.display === 'inline-block');
compH();

api.ui.registerComponent('demo.thing', { render: () => 'base' });
const ovH = api.ui.override('demo.thing', (base) => 'ov(' + base + ')');
check('override 覆盖基础渲染', api.ui.renderComponent('demo.thing') === 'ov(base)');
const wrap1 = api.ui.wrap('demo.thing', (next) => '[' + next() + ']');
const wrap2 = api.ui.wrap('demo.thing', (next) => '{' + next() + '}');
check('wrap 按注册顺序包住渲染', api.ui.renderComponent('demo.thing') === '{[ov(base)]}');
wrap2();
check('内层 wrap 撤销', api.ui.renderComponent('demo.thing') === '[ov(base)]');
wrap1();
check('外层 wrap 撤销', api.ui.renderComponent('demo.thing') === 'ov(base)');
ovH();
check('override 撤销恢复基础', api.ui.renderComponent('demo.thing') === 'base');

/* ---------------- 6. widget / 状态订阅 / UI 包 ---------------- */
const wlog = [];
const wB = api.ui.registerWidget({
    id: 'w-b', layer: 'over', order: 2,
    render: (ctx, st) => wlog.push('B:' + st.mode),
    subscribe: (st) => wlog.push('subB:' + st.mode)
});
const wA = api.ui.registerWidget({ id: 'w-a', layer: 'over', order: 1, render: (ctx, st) => wlog.push('A:' + st.mode) });
const wU = api.ui.registerWidget({ id: 'w-u', layer: 'under', order: 0, render: () => wlog.push('U') });
const subH = api.ui.subscribe((st) => wlog.push('sub:' + st.mode));
P.ui.publishState({ mode: 'title' });
check('publishState 通知 widget.subscribe', wlog.includes('subB:title'));
check('getState 返回最近快照', api.ui.getState().mode === 'title');
wlog.length = 0;
P.ui.drawWidgets({}, 'over', api.ui.getState());
check('drawWidgets 按 layer/order 渲染', wlog.join(',') === 'A:title,B:title');
wlog.length = 0;
P.ui.drawWidgets({}, 'under');
check('drawWidgets under 只渲染 under 层', wlog.join(',') === 'U');
const doc1 = P.ui.createUIDocument();
check('createUIDocument 汇总 UI 配置', doc1.version === 1 && doc1.widgets.length === 3 &&
    doc1.widgets.some((w) => w.id === 'w-b' && w.slot === 'stage-overlay'));
wB(); wA(); wU(); subH();
check('widget 撤销后列表清空', P.ui.listWidgets().length === 0);

let pkgCalls = [];
const pkgH = api.ui.registerPackage({
    id: 'demo-pkg', title: '演示包',
    render: (ctx, state, env) => pkgCalls.push(env.phase + ':' + (state && state.mode))
});
const usePkg = api.ui.usePackage('demo-pkg');
check('usePackage 切换活动包并接管默认渲染', P.ui.activePackage() === 'demo-pkg' && P.ui.shouldSkipDefaultRender() === true);
check('UI 文档记录活动包', P.ui.createUIDocument().package === 'demo-pkg');
P.ui.renderPackage({}, 'under', { mode: 'game' });
check('自定义 UI 包收到 under 渲染回调', pkgCalls[0] === 'under:game');
usePkg();
check('usePackage 句柄恢复原包', P.ui.activePackage() === 'default' && P.ui.shouldSkipDefaultRender() === false);
pkgH();

/* ---------------- 7. 主题 ---------------- */
const thH = P.ui.registerTheme({ id: 'night', href: 'themes/night.css' });
const useTh = api.ui.useTheme('night');
const link = head.children.find((el) => el.tagName === 'LINK');
check('主题动态注入 stylesheet link', !!link && link.href === 'themes/night.css' &&
    link.rel === 'stylesheet' && link.getAttribute('data-theme') === 'night');
check('主题在 html 根节点设置 data-theme 作用域', documentElement.getAttribute('data-theme') === 'night');
useTh();
check('主题撤销移除 link 与作用域', head.children.length === 0 && documentElement.getAttribute('data-theme') === null);
thH();

/* ---------------- 8. schema 扩展与导出策略 ---------------- */
const itemsDef = {
    key: 'items', title: '物品', path: 'data/items.json', root: 'goodslist', kind: 'list',
    fields: [{ k: 'name', type: 'text', label: '名称' }]
};
const model = { LIST: [itemsDef], REFS: [] };
P.schema.attach(model);
const schemaH = api.schema.extendSchema('items',
    [{ k: 'rarity', type: 'num', label: '稀有度', default: 3 }, { k: 'note', type: 'text' }],
    { exportStrategy: { type: 'fallbackField', fallbackField: 'pluginData' } });
check('extendSchema 向 DBModel 注入字段', itemsDef.fields.some((f) => f.k === 'rarity' && f.label === '稀有度') &&
    P.schema.getPluginFieldKeys('items').join(',') === 'rarity,note');
const raw = { name: '药水', rarity: 3, note: 'x' };
const compat = api.schema.applyExportStrategy('items', raw, 'compatible');
check('fallbackField 兼容导出收进后备字段', !!compat.raw.pluginData && compat.raw.pluginData.rarity === 3 &&
    compat.raw.rarity === undefined);
const full = api.schema.applyExportStrategy('items', raw, 'full');
check('full 导出保留字段', full.raw.rarity === 3 && full.sidecar === null);
const back = api.schema.importEntity('items', compat.raw, 'compatible');
check('importEntity 从后备字段还原', back.rarity === 3 && back.note === 'x' && back.pluginData === undefined);
check('原对象不被导出策略修改', raw.rarity === 3 && raw.pluginData === undefined);

const npcH = api.schema.extendSchema('npcs', [{ k: 'mood', type: 'text' }], { title: '角色扩展', path: 'data/npcs.json' });
const npcDef = api.schema.getEntity('npcs');
check('extendSchema 可声明新实体', !!npcDef && npcDef.title === '角色扩展' && npcDef.fields[0].k === 'mood' &&
    model.LIST.includes(npcDef));
npcH();
check('新实体撤销后移除', !model.LIST.includes(npcDef));

model.LIST.push({ key: 'weapons', title: '武器', path: 'data/weapons.json', root: 'list', kind: 'list', fields: [] });
const sideH = api.schema.extendSchema('weapons', [{ k: 'reach', type: 'num' }],
    { exportStrategy: { type: 'sidecarFile', sidecarFile: 'data/weapons.plugin.json' } });
const sr = api.schema.applyExportStrategy('weapons', { name: '长枪', reach: 4 }, 'full');
check('sidecarFile 完整导出生成旁路数据', !!sr.sidecar && sr.sidecar.path === 'data/weapons.plugin.json' &&
    sr.sidecar.data.reach === 4);
const sc = api.schema.applyExportStrategy('weapons', { name: '长枪', reach: 4 }, 'compatible');
check('sidecarFile 兼容导出不生成旁路', sc.sidecar === null);
sideH();

model.LIST.push({ key: 'custom', fields: [] });
const serH = api.schema.extendSchema('custom', [{ k: 'level', type: 'num' }], {
    exportStrategy: {
        type: 'serialize',
        serialize: (d) => ({ raw: { v: 1, wrapped: d }, sidecar: null }),
        deserialize: (d) => ({ level: d.wrapped.level })
    }
});
const ss = api.schema.applyExportStrategy('custom', { level: 5 }, 'full');
check('serialize 策略自定义导出', ss.raw.v === 1 && ss.raw.wrapped.level === 5);
const sb2 = api.schema.importEntity('custom', ss.raw, 'full');
check('serialize 策略自定义导入', sb2.level === 5);
serH();

schemaH();
check('schema 扩展撤销恢复字段与策略', !itemsDef.fields.some((f) => f.k === 'rarity') &&
    P.schema.getExportStrategy('items') === null);

/* ================= 沙箱二：CmdSchema + SeInterpreter 集成 ================= */
const warn2 = makeWarnings();
const cmdCtx = { console: warn2.console, setTimeout, clearTimeout };
cmdCtx.window = cmdCtx;
cmdCtx.globalThis = cmdCtx;
cmdCtx.SeUI = { LOGICAL_WIDTH: 512, LOGICAL_HEIGHT: 320, addElement() {}, removeElement() {} };
cmdCtx.SeInput = { isPressed: () => false, consume: () => false, reset() {} };
cmdCtx.SeCommandHandlers = {};
vm.createContext(cmdCtx);
const loadCmd = (rel) => vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), cmdCtx, { filename: rel });
loadCmd('player/core/SePlugin.js');
loadCmd('editor/js/cmdschema.js');
loadCmd('player/command/SeInterpreter.js');
const CP = cmdCtx.SePlugin;
const C = cmdCtx.CmdSchema;
const I = cmdCtx.SeInterpreter;

check('宿主编译器加载后内建命令进入注册表', CP.commands.list().length === 19 &&
    !!CP.commands.get('VariableModel') && typeof CP.commands.get('VariableModel').execute === 'function');

const seenInterp = [];
const pluginCmdH = CP.commands.registerCommand({
    id: 'PluginTestModel', cn: '插件测试', group: '扩展',
    schema: { fields: [{ p: 0, k: 'label', label: '标签', type: 'text' }], make: () => ({ type: 'PluginTestModel', parm: ['默认'] }) },
    summary: (c) => '插件:' + c.parm[0],
    execute: (cmd, ctx, flow) => { seenInterp.push({ cmd, flow }); }
});
check('CmdSchema.list 读取插件命令', C.list().some((x) => x.type === 'PluginTestModel' && x.cn === '插件测试'));
check('CmdSchema.make/summary/fields 使用插件 schema',
    C.make('PluginTestModel').parm[0] === '默认' &&
    C.summary({ type: 'PluginTestModel', parm: ['甲'] }) === '插件:甲' &&
    C.fields({ type: 'PluginTestModel', parm: ['a'] })[0].p === 0);

I.init({ Variables: [0, 0, 0, 0, 0, 0, 0, 0], Switches: [0, 0, 0, 0] });
await I.run([
    { type: 'PluginTestModel', layer: 0, parm: ['甲'] },
    { type: 'VariableModel', layer: 0, parm: [0, 0, 0, 0, 5, 0] }
], {});
check('SeInterpreter 执行插件命令并继续后续指令', seenInterp.length === 1 &&
    seenInterp[0].cmd.parm[0] === '甲' && I.getVar(0) === 5);

let retCount = 0;
const retH = CP.commands.registerCommand({
    id: 'PluginReturnModel',
    execute: () => { retCount++; return 'return'; }
});
await I.run([
    { type: 'PluginReturnModel', layer: 0, parm: [] },
    { type: 'VariableModel', layer: 0, parm: [0, 0, 0, 0, 99, 0] }
], {});
check('插件命令返回 return 可提前结束事件', retCount === 1 && I.getVar(0) === 5);
retH();

pluginCmdH();
seenInterp.length = 0;
await I.run([
    { type: 'PluginTestModel', layer: 0, parm: ['乙'] },
    { type: 'VariableModel', layer: 0, parm: [0, 0, 0, 0, 11, 0] }
], {});
check('命令注销后解释器不再执行插件实现且后续继续', seenInterp.length === 0 && I.getVar(0) === 11);

let customVar = 0;
const overH = CP.commands.registerCommand({ id: 'VariableModel', execute: () => { customVar++; } });
await I.run([{ type: 'VariableModel', layer: 0, parm: [0, 0, 0, 0, 20, 0] }], {});
check('插件可覆盖内建命令执行器', customVar === 1 && I.getVar(0) === 11);
overH();
await I.run([{ type: 'VariableModel', layer: 0, parm: [0, 0, 0, 0, 20, 0] }], {});
check('覆盖撤销后恢复内建执行器', I.getVar(0) === 20);

/* ================= 沙箱三：DBModel + Save 集成 ================= */
const warn3 = makeWarnings();
const saveCtx = { console: warn3.console };
saveCtx.window = saveCtx;
saveCtx.globalThis = saveCtx;
vm.createContext(saveCtx);
const loadSave = (rel) => vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), saveCtx, { filename: rel });
loadSave('player/core/SePlugin.js');
loadSave('core/serialize.js');
loadSave('core/command-tree.js');
loadSave('core/separse.js');
loadSave('editor/js/serialize.js');
loadSave('editor/js/dbmodel.js');
loadSave('editor/js/save.js');
const SP = saveCtx.SePlugin;
const DB = saveCtx.DBModel;
const S = saveCtx.Save;
const Ser = saveCtx.SeSerialize;

check('DBModel / Save 与 SePlugin 正常加载', !!SP && !!DB && !!S && !!Ser);
const dbItems = DB.get('item');
const fieldH = SP.schema.extendSchema('item', [{ k: '_testFlag', type: 'num', label: '测试标记', default: 7 }]);
check('DBModel 挂接插件 schema 后字段可见', !!dbItems && dbItems.fields.some((f) => f.k === '_testFlag'));
const made = DB.makeItem(dbItems, { def: dbItems, raw: { goodslist: [] } });
check('makeItem 为插件字段生成默认值', made._testFlag === 7);
fieldH();

const style = (text) => Ser.detect(text);
const makeEntry = (def, raw) => {
    const text = Ser.dump(raw, style(JSON.stringify(raw, null, 2)));
    return { def, path: def.path, raw, rawText: text, style: style(text) };
};
const sysDef = DB.get('system');
const sysRaw = { GameName: '测试工程', _sysFlag: 9 };
const hSys = SP.schema.extendSchema('system', [{ k: '_sysFlag', type: 'num', label: '系统扩展', default: 9 }],
    { exportStrategy: { type: 'fallbackField', fallbackField: 'pluginData' } });
const sysEntry = makeEntry(sysDef, sysRaw);
const compatFiles = S.planSaveAll({ dbs: { system: sysEntry }, target: 'compatible' });
const sysCompat = compatFiles.find((f) => f.path === sysDef.path);
const sysCompatObj = sysCompat && JSON.parse(sysCompat.text);
check('compatible 导出收拢插件字段并保持旧格式', !!sysCompatObj && sysCompatObj._sysFlag === undefined &&
    sysCompatObj.pluginData && sysCompatObj.pluginData._sysFlag === 9);
check('compatible 导出不生成 UI.json', !compatFiles.some((f) => f.path === 'UI.json'));

const wDef = DB.get('weapon');
const wRaw = { list: [], _range: 9 };
const hSide = SP.schema.extendSchema('weapon', [{ k: '_range', type: 'num', label: '射程' }],
    { exportStrategy: { type: 'sidecarFile', sidecarFile: 'data/weapons.plugin.json' } });
const wEntry = makeEntry(wDef, wRaw);
const pkgH2 = SP.ui.registerPackage({ id: 'demo-ui', title: '演示', render: () => {} });
const usePkg2 = SP.ui.usePackage('demo-ui');
const widgetH2 = SP.ui.registerWidget({ id: 'w-json', slot: 'stage-overlay', layer: 'over', order: 1, render: () => {} });
const fullFiles = S.planSaveAll({ dbs: { system: sysEntry, weapon: wEntry }, target: 'full' });
const uiFile = fullFiles.find((f) => f.path === 'UI.json');
const uiDoc = uiFile && JSON.parse(uiFile.text);
check('full 导出生成 UI.json（含 UI 包与 widget）', !!uiDoc && uiDoc.version === 1 &&
    uiDoc.package === 'demo-ui' && uiDoc.widgets.some((w) => w.id === 'w-json'));
const scFile = fullFiles.find((f) => f.path === 'data/weapons.plugin.json');
check('full 导出生成 sidecar 文件', !!scFile && JSON.parse(scFile.text)._range === 9);
const compatFiles2 = S.planSaveAll({ dbs: { system: sysEntry, weapon: wEntry }, target: 'compatible' });
check('compatible 导出不生成 sidecar / UI.json', !compatFiles2.some((f) => f.path === 'UI.json') &&
    !compatFiles2.some((f) => f.path === 'data/weapons.plugin.json'));
usePkg2();
pkgH2();
widgetH2();
hSys();
hSide();

console.log(`\n${pass} 项通过` + (warn1.list.length + warn2.list.length + warn3.list.length ? `（预期告警 ${warn1.list.length + warn2.list.length + warn3.list.length} 条）` : ''));
