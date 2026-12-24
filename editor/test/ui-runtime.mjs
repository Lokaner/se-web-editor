/**
 * ui-runtime.mjs — 运行期 UI（标题 / HUD / 菜单 / 存档 / 装备 / 布局）回归
 *
 * 用法：node editor/test/ui-runtime.mjs "<data 目录>"
 * 不启动真实帧循环，通过 input 桩手动驱动 SeRuntimeUI.update()。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = process.argv[2];
if (!dataDir) {
    console.error('用法: node ui-runtime.mjs "<data目录>"');
    process.exit(2);
}

/* ---------------- 基础桩 ---------------- */
globalThis.window = globalThis;
globalThis.innerWidth = 1920;
globalThis.innerHeight = 1080;
globalThis.devicePixelRatio = 1;

function readData(name) {
    return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
}

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
};

globalThis.SeLoader = {
    fileCount: 0,
    exists: () => true,
    async loadJSON(p) {
        const name = p.replace(/^data\//, '');
        return readData(name);
    },
    async loadImage(p) {
        return { src: p, width: 64, height: 80, complete: true };
    }
};

globalThis.SeInput = (() => {
    const keys = new Set();
    return {
        press: (k) => keys.add(k),
        clear: () => keys.clear(),
        isPressed: (k) => keys.has(k),
        consume: (k) => keys.delete(k)
    };
})();

globalThis.SeUI = {
    elements: 0,
    hasElements() { return this.elements > 0; },
    clearElements() { this.elements = 0; },
    addElement() { this.elements++; },
    removeElement() { this.elements = Math.max(0, this.elements - 1); },
    getSkin() { return null; },
    drawNineSlice() {}
};

const touch = { alpha: -1, hidden: false };
globalThis.SeTouch = {
    setVisualAlpha: (a) => { touch.alpha = a; },
    getVisualAlpha: () => touch.alpha,
    setHidden: (v) => { touch.hidden = !!v; },
    isHidden: () => touch.hidden,
    reset() {}
};

const player = {
    role: null,
    x: 3, y: 4, dir: 'down',
    getActorData: () => player.role,
    getPosition: () => ({ x: player.x, y: player.y }),
    setPosition(x, y, dir) { player.x = x; player.y = y; player.dir = dir || 'down'; },
    getDirection: () => player.dir
};
globalThis.SePlayer = player;

const interpreter = {
    calls: [],
    state: { vars: [0, 0, 0, 0], switches: [0, 0, 0, 0] },
    inventory: { items: [1, 2, 10], weapons: [1, 4], armors: [1, 0, 0, 0, 4, 0], money: 7 },
    getInventory() {
        return {
            items: this.inventory.items.slice(),
            weapons: this.inventory.weapons.slice(),
            armors: this.inventory.armors.slice(),
            money: this.inventory.money
        };
    },
    setInventory(inv) {
        this.inventory = {
            items: Array.isArray(inv.items) ? inv.items.slice() : [],
            weapons: Array.isArray(inv.weapons) ? inv.weapons.slice() : [],
            armors: Array.isArray(inv.armors) ? inv.armors.slice() : [],
            money: Number(inv.money) || 0
        };
        return this.getInventory();
    },
    addInventory(kind, id, delta) {
        const arr = kind === 'items' ? this.inventory.items
            : (kind === 'weapons' ? this.inventory.weapons : this.inventory.armors);
        while (arr.length <= id) arr.push(0);
        arr[id] = (Number(arr[id]) || 0) + (Number(delta) || 0);
        return arr[id];
    },
    triggerCommonEvent(id) { this.calls.push('event:' + id); return true; },
    getState() { return { vars: this.state.vars.slice(), switches: this.state.switches.slice(), inventory: this.getInventory() }; },
    setState(s) {
        this.state = { vars: (s.vars || []).slice(), switches: (s.switches || []).slice() };
        if (s.inventory) this.inventory = {
            items: (s.inventory.items || []).slice(),
            weapons: (s.inventory.weapons || []).slice(),
            armors: (s.inventory.armors || []).slice(),
            money: Number(s.inventory.money) || 0
        };
    },
    reset() { this.calls.push('reset'); },
    async loadMap(id) { this.calls.push('load:' + id); return true; }
};
globalThis.SeInterpreter = interpreter;

let mapId = 7;
globalThis.SeMap = { getMapId: () => mapId };
globalThis.SeCommand = { isRunning: () => false, reset() {} };
globalThis.SeCamera = { setTarget() {}, setSmoothness() {}, reset() {} };
globalThis.SeAudio = { stopAll() {} };

/* ---------------- 加载真实配置与 SeRuntimeUI ---------------- */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
(0, eval)(fs.readFileSync(path.join(ROOT, 'player/core/SeConfig.js'), 'utf8'));
(0, eval)(fs.readFileSync(path.join(ROOT, 'player/ui/SeRuntimeUI.js'), 'utf8'));

const CFG = window.SeConfig;
const RUI = window.SeRuntimeUI;

/* ---------------- 断言工具 ---------------- */
let pass = 0, fail = 0;
function ok(label, cond, extra) {
    if (cond) { pass++; console.log('  ✅ ' + label); }
    else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
}
const near = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;

function flush() { return new Promise((r) => setTimeout(r, 0)); }
function frames(n) {
    for (let i = 0; i < n; i++) RUI.update();
}
function press(k) { SeInput.press(k); RUI.update(); }

/* ---------------- 布局 ---------------- */
console.log('布局');
{
    window.innerWidth = 1920; window.innerHeight = 1080;
    const L = CFG.getLayout(1152, 720);
    ok('横屏判定', L.portrait === false);
    ok('横屏缩放 = 720/1176', near(L.scale, 720 / 1176, 1e-6), L.scale);
    ok('对话框宽 = 979*s', near(L.dialog.w, 979 * L.scale, 0.01));
    ok('菜单面板贴右缘', near(L.menu.panel.x + L.menu.panel.w, 1152 - (2375 - 2177) * L.scale, 0.01),
        { x: L.menu.panel.x, w: L.menu.panel.w });
    ok('选项面板宽 = 979*s', near(L.options.w, 979 * L.scale, 0.01));
    ok('装备页两个页签等高', near(L.equip.tabWeapon.h, L.equip.tabArmor.h, 0.01),
        { weapon: L.equip.tabWeapon.h, armor: L.equip.tabArmor.h });

    window.innerWidth = 1080; window.innerHeight = 1920;
    const P = CFG.getLayout(1152, 720);
    const ps = 720 / 2400;
    ok('竖屏判定', P.portrait === true);
    ok('竖屏缩放 = 720/2400', near(P.scale, ps, 1e-6), P.scale);
    ok('竖屏居中偏移', near(P.title.image.x, (1152 - 1176 * ps) / 2, 0.01), P.title.image.x);
    ok('竖屏 HUD 左侧', near(P.hud.hp.x, (1152 - 1176 * ps) / 2 + 33 * ps, 0.01));
    ok('竖屏标题图 y=760*s', near(P.title.image.y, 760 * ps, 0.01), P.title.image.y);
    ok('竖屏标题图 1176×882', near(P.title.image.w, 1176 * ps, 0.01) && near(P.title.image.h, 882 * ps, 0.01));
    ok('竖屏标题菜单居中 508×377',
        near(P.title.menu.x, (1152 - 508 * ps) / 2, 0.01) &&
        near(P.title.menu.y, 1675 * ps, 0.01) &&
        near(P.title.menu.w, 508 * ps, 0.01) &&
        near(P.title.menu.h, 377 * ps, 0.01), P.title.menu);

    window.innerWidth = 1920; window.innerHeight = 1080;
    const L2 = CFG.getLayout(1152, 720);
    const k = 512 / 1152;
    const T = CFG.getTouchLayout(512, 320);
    ok('触控方向键按比例换算', near(T.dpad.size, L2.touch.dpad.size * k, 0.01));
    ok('触控按钮 4 个', T.buttons.length === 4);
    ok('物品页三页签位于顶部右侧',
        near(L2.items.tabItems.y, 74 * L2.scale, 0.01) &&
        near(L2.items.tabItems.w, 161 * L2.scale, 0.01) &&
        near(L2.items.tabWeapon.x, L2.items.tabItems.x + L2.items.tabItems.w + 2 * L2.scale, 0.01) &&
        near(L2.items.tabArmor.w, 160 * L2.scale, 0.01),
        L2.items);
    ok('物品页列表板 955×798',
        near(L2.items.list.w, 955 * L2.scale, 0.01) &&
        near(L2.items.list.h, 798 * L2.scale, 0.01));
    ok('物品页底部快捷槽：175 圆钮 + 100 图标，位于 (1335,971) 与左移 190',
        near(L2.items.quickSize, 175 * L2.scale, 0.01) &&
        near(L2.items.quickIconSize, 100 * L2.scale, 0.01) &&
        near(L2.items.quickX0, L2.items.panel.x + (1335 - 685) * L2.scale, 0.01) &&
        near(L2.items.quickY, L2.items.panel.y + (971 - 12) * L2.scale, 0.01) &&
        near(L2.items.quickX1, L2.items.quickX0 - 190 * L2.scale, 0.01), L2.items);
    ok('物品页页签字号小于行文字', L2.items.tabFont < L2.items.font, { tab: L2.items.tabFont, font: L2.items.font });
}

/* ---------------- 初始化 / HUD / 菜单 ---------------- */
console.log('初始化与模式');
const system = readData('system.json');
const careers = readData('careers.json');
const hunter = careers.careers.find((c) => Number(c.id) === 1);
const role = {
    id: 1, name: '小黑', careerid: 1, slevel: 2,
    equips: [{ id: 1 }, { id: -1 }, { id: -1 }, { id: -1 }, { id: -1 }]
};
player.role = role;

let resetCount = 0;
await RUI.init({
    system,
    roleList: [role],
    showTitle: false,
    onResetGame: async () => { resetCount++; }
});
    ok('showTitle=false 直接进入 game', RUI.getMode() === 'game', RUI.getMode());
    ok('game 不阻塞世界', RUI.isWorldBlocked() === false);
    ok('game 触控 50% 透明', touch.alpha === 0.5, touch.alpha);
    // 显示文字（对话框/选项/气泡）时，触控保持游戏中的 50%，不应变回不透明
    SeUI.elements = 1;
    frames(1);
    ok('显示文字时触控仍 50% 透明', touch.alpha === 0.5, touch.alpha);
    SeUI.elements = 0;
    frames(1);
    ok('文字消失后触控仍 50% 透明', touch.alpha === 0.5, touch.alpha);
    ok('nlist 标签：开始/读取/退出', RUI.getTitleItems().map((x) => x.label).join('/') === '开始/读取/退出');
ok('菜单按 menuSwitch 过滤', RUI.getMenuItems().map((x) => x.action).join(',') === 'items,equip,save,load,quit',
    RUI.getMenuItems().map((x) => x.action));

const stats = RUI._debug.getRoleStats(role);
ok('HUD 等级取角色 slevel', stats.level === 2, stats.level);
ok('HUD 生命取职业 param[0][level-1] = 30', stats.hpMax === 30, stats.hpMax);
ok('四围取 param[1..4] = 6/6/6/6', stats.stats.join('/') === '6/6/6/6', stats.stats);
const eq = RUI._debug.getEquipEntries(role);
ok('装备槽 0 = 手持 枪（career.equis 为单个对象也兼容）', eq[0].label === '手持' && eq[0].item && eq[0].item.name === '枪',
    eq.map((e) => e.item && e.item.name));
ok('空槽无物品', eq.slice(1).every((e) => e.item === null));

frames(2);
press('X');
ok('X 打开菜单', RUI.getMode() === 'menu', RUI.getMode());
ok('菜单阻塞世界', RUI.isWorldBlocked() === true);
ok('菜单时触控压暗到 18%', touch.alpha === 0.18, touch.alpha);
frames(2);
press('down');
press('A');
ok('选中第 2 项进入装备', RUI.getMode() === 'equip', RUI.getMode());
frames(2);
press('X');
ok('装备页 X 返回菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('down');
press('A');
ok('进入存档', RUI.getMode() === 'save', RUI.getMode());
frames(2);
SeInput.press('A'); RUI.update();
ok('存档写入槽 0', RUI.getSaveSlots()[0] && RUI.getSaveSlots()[0].mapId === 7, RUI.getSaveSlots()[0]);
ok('存档包含位置/变量/开关',
    RUI.getSaveSlots()[0].x === 3 && RUI.getSaveSlots()[0].y === 4 &&
    RUI.getSaveSlots()[0].vars.length === 4 && RUI.getSaveSlots()[0].switches.length === 4,
    RUI.getSaveSlots()[0]);
ok('存档包含库存', RUI.getSaveSlots()[0].inventory &&
    RUI.getSaveSlots()[0].inventory.items[2] === 10 && RUI.getSaveSlots()[0].inventory.money === 7,
    RUI.getSaveSlots()[0].inventory);
ok('localStorage 已持久化', (store.get('se-web-editor:saves:' + system.GameName) || '').includes('"mapId":7'));
ok('存档后仍在存档页并提示', RUI.getMode() === 'save');
frames(2);
press('X');
ok('存档 X 返回菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('down');
press('A');
ok('进入读档', RUI.getMode() === 'load', RUI.getMode());
frames(2);
interpreter.state = { vars: [0, 0, 0, 0], switches: [0, 0, 0, 0] };
interpreter.inventory = { items: [], weapons: [], armors: [], money: 0 };
player.x = 99; player.y = 99;
mapId = 7;
SeInput.press('A'); RUI.update();
await flush();
ok('读档后回到 game', RUI.getMode() === 'game', RUI.getMode());
ok('读档重置后加载地图', interpreter.calls.includes('load:7'), interpreter.calls);
ok('读档恢复位置', player.x === 3 && player.y === 4, { x: player.x, y: player.y });
ok('读档恢复变量/开关', interpreter.state.vars.length === 4 && interpreter.state.switches.length === 4);
ok('读档恢复库存', interpreter.inventory.items[2] === 10 && interpreter.inventory.money === 7,
    interpreter.inventory);
ok('读档清空 UI 元素', SeUI.elements === 0);
ok('game 触控恢复 50%', touch.alpha === 0.5, touch.alpha);

/* ---------------- 红叉（X）作为菜单返回键 ---------------- */
console.log('红叉返回键');
frames(2);
press('X');
ok('game X 打开菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('down');
press('A');
ok('进入装备页', RUI.getMode() === 'equip', RUI.getMode());
frames(2);
press('X');
ok('装备页 X（红叉）返回菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('down');
press('A');
ok('进入存档页', RUI.getMode() === 'save', RUI.getMode());
frames(2);
press('X');
ok('存档页 X（红叉）返回菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('X');
ok('菜单 X（红叉）返回游戏', RUI.getMode() === 'game', RUI.getMode());

/* ---------------- 物品页 ---------------- */
console.log('物品页');
// 方块键（B）绑定“使用物品”功能；三角键（Y）未配置
system.btnsc = [{ type: 2, id: 0, freeze: 0 }, { type: 0, id: -1, freeze: 0 }];
frames(2);
press('X');
ok('打开菜单准备进物品', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('A');
ok('菜单第一项（背包）进入物品页', RUI.getMode() === 'items', RUI.getMode());
frames(2);
ok('物品页三个页签 物品/武器/防具',
    RUI.getItemTabs().map((x) => x.label).join('/') === '物品/武器/防具',
    RUI.getItemTabs().map((x) => x.label));
ok('物品页初始选中物品页签', RUI.getItemsTab() === 0, RUI.getItemsTab());
ok('物品页阻塞世界', RUI.isWorldBlocked() === true);
ok('物品页读取库存：物品 3 行', RUI.getItemRows().map((r) => r.name).join('/') === '设置/矛/钥匙',
    RUI.getItemRows().map((r) => r.name));
ok('物品行数量 1/2/10', RUI.getItemRows().map((r) => r.count).join('/') === '1/2/10',
    RUI.getItemRows().map((r) => r.count));
ok('武器页签行 剑/枪 数量 1/4',
    RUI.getItemRows(1).map((r) => r.name + ':' + r.count).join('/') === '剑:1/枪:4',
    RUI.getItemRows(1).map((r) => r.name + ':' + r.count));
ok('防具页签行 帽子/疾风靴 数量 1/4',
    RUI.getItemRows(2).map((r) => r.name + ':' + r.count).join('/') === '帽子:1/疾风靴:4',
    RUI.getItemRows(2).map((r) => r.name + ':' + r.count));
press('right');
ok('→ 切到武器页签', RUI.getItemsTab() === 1, RUI.getItemsTab());
frames(2);
press('right');
ok('→ 切到防具页签', RUI.getItemsTab() === 2, RUI.getItemsTab());
frames(2);
press('right');
ok('→ 回到物品页签', RUI.getItemsTab() === 0, RUI.getItemsTab());
frames(2);
press('left');
ok('← 回到防具页签', RUI.getItemsTab() === 2, RUI.getItemsTab());
frames(2);
press('down');
ok('防具页 ↓ 选中疾风靴', RUI.getItemsIndex() === 1, RUI.getItemsIndex());
press('up');
ok('防具页 ↑ 回到帽子', RUI.getItemsIndex() === 0, RUI.getItemsIndex());
press('A');
ok('防具页 A 装备帽子到头部槽', role.equips[1] && Number(role.equips[1].id) === 0, role.equips);
frames(2);
press('left');
ok('回到武器页', RUI.getItemsTab() === 1, RUI.getItemsTab());
press('down');
press('A');
ok('武器页 A 装备枪到手握槽', Number(role.equips[0].id) === 1, role.equips);
frames(2);
press('left');
ok('回到物品页', RUI.getItemsTab() === 0 && RUI.getMode() === 'items',
    { mode: RUI.getMode(), tab: RUI.getItemsTab() });
frames(2);
press('down');
ok('物品页 ↓ 选中矛', RUI.getItemsIndex() === 1, RUI.getItemsIndex());
press('B');
ok('选中物品后按方块键绑定到 btnsc[0]', Number(system.btnsc[0].id) === 1, system.btnsc[0]);
frames(2);
press('up');
press('A');
await flush();
ok('带 eventid 的物品触发公共事件并退出物品页',
    interpreter.calls.includes('event:4') && RUI.getMode() === 'game',
    { mode: RUI.getMode(), calls: interpreter.calls });
frames(2);
SeInput.press('B'); RUI.update(); await flush();
ok('game 中按方块键快捷使用绑定物品（矛 2→1）',
    interpreter.inventory.items[1] === 1 && RUI.getMode() === 'game',
    { items: interpreter.inventory.items, mode: RUI.getMode() });
frames(2);
press('X');
ok('再次打开菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('A');
ok('再次进入物品页', RUI.getMode() === 'items' && RUI.getItemsTab() === 0,
    { mode: RUI.getMode(), tab: RUI.getItemsTab() });
frames(2);
press('down');
press('A');
ok('物品页 A 使用无事件消耗物品（矛 1→0）',
    interpreter.inventory.items[1] === 0 && RUI.getMode() === 'items' &&
    RUI.getItemRows().map((r) => r.name).join('/') === '设置/钥匙',
    { items: interpreter.inventory.items, rows: RUI.getItemRows().map((r) => r.name), mode: RUI.getMode() });
frames(2);
press('X');
ok('物品页 X（红叉）返回菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('X');
ok('菜单返回 game', RUI.getMode() === 'game', RUI.getMode());

/* ---------------- 三角键快捷槽 ---------------- */
console.log('三角键快捷绑定');
system.btnsc[1] = { type: 2, id: -1, freeze: 0 };
frames(2);
press('X');
ok('打开菜单', RUI.getMode() === 'menu', RUI.getMode());
frames(2);
press('A');
ok('进入物品页', RUI.getMode() === 'items', RUI.getMode());
frames(2);
press('down');
ok('选中钥匙行（设置/钥匙）', RUI.getItemRows().map((r) => r.name).join('/') === '设置/钥匙',
    RUI.getItemRows().map((r) => r.name));
press('Y');
ok('三角键（Y）把钥匙绑定到 btnsc[1]', Number(system.btnsc[1].id) === 2, system.btnsc[1]);
frames(2);
press('up');
press('A');
await flush();
ok('用设置回到游戏', RUI.getMode() === 'game' && interpreter.calls.includes('event:4'),
    { mode: RUI.getMode(), calls: interpreter.calls });
frames(2);
SeInput.press('Y'); RUI.update(); await flush();
ok('game 中按三角键快捷使用钥匙（10→9 并触发 event:10001）',
    interpreter.inventory.items[2] === 9 && interpreter.calls.includes('event:10001') &&
    RUI.getMode() === 'game',
    { items: interpreter.inventory.items, calls: interpreter.calls, mode: RUI.getMode() });
// 恢复：取消三角键绑定，避免影响后续断言
system.btnsc[1] = { type: 0, id: -1, freeze: 0 };
frames(2);

/* ---------------- 物品数值效果与公共事件 ---------------- */
console.log('物品效果与公共事件');
RUI._debug.setActorState({ hp: 10, bonus: [0, 0, 0, 0, 0] });
let st = RUI._debug.getRoleStats(role);
ok('角色当前生命从状态读取（10/30）', st.hp === 10 && st.hpMax === 30, st);
RUI._debug.applyItemEffects({ hpper: 50, hpcount: 2 });
st = RUI._debug.getRoleStats(role);
ok('回血 hpper 50% + hpcount 2 → 27/30', st.hp === 27 && st.hpMax === 30, st);
RUI._debug.applyItemEffects({ up: 1, upcount: 7 });
st = RUI._debug.getRoleStats(role);
ok('生命上限成长 +7：上限 37，当前 34', st.hpMax === 37 && st.hp === 34, st);
RUI._debug.applyItemEffects({ up: 2, upcount: 3 });
st = RUI._debug.getRoleStats(role);
ok('攻击成长 +3 → 9，且不影响生命', st.stats[0] === 9 && st.hpMax === 37 && st.hp === 34, st);
RUI._debug.setActorState({ hp: null, bonus: [0, 0, 0, 0, 0] });
RUI._debug.applyItemEffects({ hpper: 4, hpcount: 6, up: 1, upcount: 7 });
st = RUI._debug.getRoleStats(role);
ok('四组效果同时生效：回血封顶后成长，37/37', st.hpMax === 37 && st.hp === 37, st);

RUI._debug.setActorState({ hp: 10, bonus: [0, 0, 0, 0, 0] });
interpreter.inventory.items[1] = 1;
const useRow = RUI._debug.useItemRow({
    kind: 'item', id: 1, name: '测试矛',
    data: { eventid: -1, useup: 1, hpper: 30, hpcount: 0, up: 0, upcount: 0 }
});
st = RUI._debug.getRoleStats(role);
ok('使用无事件物品先回血（+9）再按 useup 消耗',
    useRow && st.hp === 19 && interpreter.inventory.items[1] === 0,
    { hp: st.hp, items: interpreter.inventory.items });

const callsBeforeSet = interpreter.calls.length;
RUI._debug.setActorState({ hp: 10, bonus: [0, 0, 0, 0, 0] });
const setRow = RUI.getItemRows(0).find((r) => r.id === 0);
const setOk = RUI._debug.useItemRow(setRow);
ok('物品公共事件：设置触发 event:4 并回到 game，useup=0 不消耗',
    setOk && interpreter.calls.slice(callsBeforeSet).includes('event:4') &&
    interpreter.inventory.items[0] === 1 && RUI.getMode() === 'game',
    { ok: setOk, calls: interpreter.calls, items: interpreter.inventory.items, mode: RUI.getMode() });

const origTrigger = interpreter.triggerCommonEvent;
interpreter.triggerCommonEvent = () => false;
const beforeFailCount = interpreter.inventory.items[2];
const keyRow = RUI.getItemRows(0).find((r) => r.id === 2);
const keyOk = RUI._debug.useItemRow(keyRow);
ok('公共事件启动失败：提示且不消耗物品',
    keyOk && interpreter.inventory.items[2] === beforeFailCount,
    { ok: keyOk, items: interpreter.inventory.items });
interpreter.triggerCommonEvent = origTrigger;

RUI._debug.setActorState({ hp: 17, bonus: [7, 3, 0, 0, 0] });
const snap = RUI._debug.collectSave();
ok('存档包含角色生命与成长',
    snap.actor && snap.actor.hp === 17 && snap.actor.bonus[0] === 7 && snap.actor.bonus[1] === 3,
    snap.actor);
RUI._debug.setActorState({ hp: 5, bonus: [0, 0, 0, 0, 0] });
await RUI._debug.loadSlotData(snap);
st = RUI._debug.getRoleStats(role);
ok('读档恢复角色生命与成长', st.hp === 17 && st.hpMax === 37 && st.stats[0] === 9, st);

/* ---------------- 退出 / 标题 ---------------- */
console.log('退出与标题');
frames(2);
press('X');
ok('再次打开菜单', RUI.getMode() === 'menu', RUI.getMode());
ok('退出项为 返回标题/退出应用', RUI.getQuitItems().map((x) => x.label).join('/') === '返回标题/退出应用');
ok('菜单 5 项', RUI.getMenuItems().length === 5, RUI.getMenuItems().length);
frames(2);
for (let i = 0; i < 4; i++) { press('down'); frames(1); }
press('A');
ok('进入退出面板', RUI.getMode() === 'quit', RUI.getMode());
frames(2);
SeInput.press('A'); RUI.update();
await flush();
ok('返回标题调用 onResetGame 并进入 title', resetCount === 1 && RUI.getMode() === 'title', { resetCount, mode: RUI.getMode() });
ok('title 阻塞世界且触控隐藏/禁用', RUI.isWorldBlocked() === true && touch.alpha === 0 && touch.hidden === true,
    { alpha: touch.alpha, hidden: touch.hidden });
frames(2);
press('down');
frames(1);
press('A');
ok('标题读取进入 load', RUI.getMode() === 'load', RUI.getMode());
frames(2);
press('X');
ok('load X 回到 title', RUI.getMode() === 'title', RUI.getMode());
frames(2);
press('A');
await flush();
ok('标题开始调用 onResetGame 并进入 game', resetCount === 2 && RUI.getMode() === 'game', { resetCount, mode: RUI.getMode() });

/* ---------------- 系统操作（SysEveModel.operate） ---------------- */
console.log('系统操作');
frames(2);
await RUI.systemOperate(4);
ok('操作 4 隐藏输入：触控隐藏并禁用', RUI.getInputHidden() === true && touch.hidden === true && touch.alpha === 0,
    { input: RUI.getInputHidden(), hidden: touch.hidden, alpha: touch.alpha });
ok('隐藏输入不阻塞世界与点击输入（仍在 game 模式）', RUI.isWorldBlocked() === false && RUI.getMode() === 'game',
    { blocked: RUI.isWorldBlocked(), mode: RUI.getMode() });
await RUI.systemOperate(5);
ok('操作 5 显示输入：触控恢复普通 50%', RUI.getInputHidden() === false && touch.hidden === false && touch.alpha === 0.5,
    { input: RUI.getInputHidden(), hidden: touch.hidden, alpha: touch.alpha });
await RUI.systemOperate(6);
ok('操作 6 隐藏血条', RUI.getHudHidden() === true);
await RUI.systemOperate(7);
ok('操作 7 显示血条', RUI.getHudHidden() === false);

let menuFinished = false;
const menuP = RUI.systemOperate(2).then(() => { menuFinished = true; });
await flush();
ok('操作 2 打开菜单并阻塞等待', RUI.getMode() === 'menu' && menuFinished === false, { mode: RUI.getMode(), menuFinished });
frames(2);
press('X');
await flush();
ok('关闭菜单后操作 2 完成并回到 game', RUI.getMode() === 'game' && menuFinished === true, { mode: RUI.getMode(), menuFinished });
await menuP;

let itemsFinished = false;
const itemsP = RUI.systemOperate(10);
const itemsMark = itemsP.then(() => { itemsFinished = true; });
await flush();
ok('操作 10 直接打开物品页并等待', RUI.getMode() === 'items' && itemsFinished === false, { mode: RUI.getMode(), itemsFinished });
frames(2);
press('X');
await flush();
ok('系统操作打开的物品页 X 返回 game', RUI.getMode() === 'game' && itemsFinished === true, { mode: RUI.getMode(), itemsFinished });
await itemsMark;

let equipFinished = false;
const equipP = RUI.systemOperate(11);
const equipMark = equipP.then(() => { equipFinished = true; });
await flush();
ok('操作 11 直接打开装备页并等待', RUI.getMode() === 'equip' && equipFinished === false, { mode: RUI.getMode(), equipFinished });
frames(2);
press('X');
await flush();
ok('系统操作打开的装备页 X 返回 game', RUI.getMode() === 'game' && equipFinished === true, { mode: RUI.getMode(), equipFinished });
await equipMark;

let saveFinished = false;
const saveP = RUI.systemOperate(3);
const saveMark = saveP.then(() => { saveFinished = true; });
await flush();
ok('操作 3 直接打开存档页', RUI.getMode() === 'save' && saveFinished === false, { mode: RUI.getMode(), saveFinished });
frames(2);
press('X');
await flush();
ok('系统操作打开的存档页 X 返回 game', RUI.getMode() === 'game' && saveFinished === true, { mode: RUI.getMode(), saveFinished });
await saveMark;

let loadFinished = false;
const loadP = RUI.systemOperate(9);
const loadMark = loadP.then(() => { loadFinished = true; });
await flush();
ok('操作 9 直接打开读档页', RUI.getMode() === 'load' && loadFinished === false, { mode: RUI.getMode(), loadFinished });
frames(2);
SeInput.press('A'); RUI.update();
await flush(); await flush();
ok('操作 9 读档后返回 game 并完成', RUI.getMode() === 'game' && loadFinished === true &&
    player.x === 3 && player.y === 4, { mode: RUI.getMode(), loadFinished, x: player.x, y: player.y });
await loadMark;

const resetBefore = resetCount;
await RUI.systemOperate(1);
ok('操作 1 无标题页时重置回初始位置（game）', RUI.getMode() === 'game' && resetCount === resetBefore + 1,
    { mode: RUI.getMode(), resetCount });

let overFinished = false;
const overP = RUI.systemOperate(0);
const overMark = overP.then(() => { overFinished = true; });
await flush();
ok('操作 0 进入 game over 画面并等待', RUI.getMode() === 'gameover' && overFinished === false &&
    touch.hidden === true && touch.alpha === 0, { mode: RUI.getMode(), overFinished, alpha: touch.alpha });
frames(2);
press('A');
await flush();
ok('game over 按 A 后离开画面并完成操作', RUI.getMode() === 'game' && overFinished === true,
    { mode: RUI.getMode(), overFinished });
await overMark;

let closed = false;
window.close = () => { closed = true; };
await RUI.systemOperate(8);
ok('操作 8 退出游戏调用关闭', closed === true);
delete window.close;

ok('未知系统操作返回 false', (await RUI.systemOperate(99)) === false);
frames(2);

/* ---------------- 绘制冒烟 ---------------- */
console.log('绘制');
function makeCtx() {
    const noop = () => {};
    const rec = { fills: [], fillsRect: [], images: [] };
    const base = {
        _rec: rec,
        canvas: { width: 1152, height: 720 },
        globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', font: '10px sans-serif',
        textAlign: 'left', textBaseline: 'top', lineWidth: 1, imageSmoothingEnabled: false,
        measureText: (s) => ({ width: String(s).length * 10 }),
        save: noop, restore: noop, translate: noop, scale: noop, rotate: noop, setTransform: noop,
        clearRect: noop, strokeRect: noop, beginPath: noop, closePath: noop, moveTo: noop,
        lineTo: noop, quadraticCurveTo: noop, arc: noop, clip: noop, stroke: noop,
        fill() { rec.fills.push({ style: this.fillStyle, alpha: this.globalAlpha }); },
        fillRect(x, y, w, h) { rec.fillsRect.push({ x, y, w, h, style: this.fillStyle, alpha: this.globalAlpha }); },
        fillText(text, x, y) { rec.fills.push({ text: String(text), x, y, style: this.fillStyle, font: this.font }); },
        drawImage(...a) { rec.images.push(a.length); },
        putImageData: noop,
        getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
    };
    return new Proxy(base, {
        get(t, p) { if (p in t) return t[p]; return noop; },
        set(t, p, v) { t[p] = v; return true; }
    });
}

{
    window.innerWidth = 1920; window.innerHeight = 1080;

    RUI._debug.enterMode('game');
    const g = makeCtx();
    RUI.drawUnder(g);
    const gameTexts = g._rec.fills.filter((f) => f.text).map((f) => f.text);
    ok('HUD 绘制等级/名字/生命', gameTexts.includes('lv.2 小黑') && gameTexts.includes('30/30'), gameTexts);
    const hpFills = g._rec.fills.map((f) => f.style);
    ok('HUD 绘制血条底与血量', hpFills.includes('rgba(204,204,204,0.9)') && hpFills.includes('rgb(222,60,60)'), hpFills);

    RUI._debug.setHudHidden(true);
    const gh = makeCtx();
    RUI.drawUnder(gh);
    ok('隐藏血条后 game 不绘制 HUD', gh._rec.fills.filter((f) => f.text).length === 0 && gh._rec.images.length === 0,
        gh._rec.fills.map((f) => f.text));
    RUI._debug.setHudHidden(false);

    RUI._debug.enterMode('gameover');
    const go = makeCtx();
    RUI.drawUnder(go);
    ok('game over 画面绘制结束图', go._rec.images.length >= 1, go._rec.images.length);
    ok('game over 时触控隐藏', touch.hidden === true && touch.alpha === 0, { hidden: touch.hidden, alpha: touch.alpha });

    RUI._debug.enterMode('menu');
    const m = makeCtx();
    RUI.drawUnder(m);
    ok('菜单绘制全屏遮罩', m._rec.fillsRect.some((r) => r.x === 0 && r.y === 0 && r.w === 1152 && r.h === 720 &&
        r.style === 'rgba(51,51,51,0.8)'), m._rec.fillsRect);
    const menuTexts = m._rec.fills.filter((f) => f.text).map((f) => f.text);
    ok('菜单绘制物品项', ['背包', '装备', '存档', '读档', '退出'].every((t) => menuTexts.includes(t)), menuTexts);

    RUI._debug.enterMode('equip');
    const e = makeCtx();
    RUI.drawUnder(e);
    const equipTexts = e._rec.fills.filter((f) => f.text).map((f) => f.text);
    ok('装备页绘制属性与槽位', ['攻击', '防御', '敏捷', '幸运', '手持', '枪', '武器', '防具'].every((t) => equipTexts.includes(t)), equipTexts);
    ok('装备页图标 drawImage 调用', e._rec.images.length >= 1, e._rec.images.length);

    interpreter.inventory.items[1] = 2;
    RUI._debug.enterMode('items');
    frames(2);
    press('down'); // 选中矛，持有数 2，选中行显示「使用」
    const it = makeCtx();
    RUI.drawUnder(it);
    const itemTexts = it._rec.fills.filter((f) => f.text).map((f) => f.text);
    ok('物品页绘制三个页签', ['物品', '武器', '防具'].every((t) => itemTexts.includes(t)), itemTexts);
    ok('物品页绘制行名/使用/持有数', ['设置', '矛', '钥匙', '使用', '持有2'].every((t) => itemTexts.includes(t)), itemTexts);
    ok('物品页绘制全屏遮罩', it._rec.fillsRect.some((r) => r.x === 0 && r.y === 0 && r.w === 1152 && r.h === 720 &&
        r.style === 'rgba(51,51,51,0.8)'));

    RUI._debug.enterMode('save');
    const sv = makeCtx();
    RUI.drawUnder(sv);
    const saveTexts = sv._rec.fills.filter((f) => f.text).map((f) => f.text);
    ok('存档页绘制标题/5 个文件槽', (saveTexts.includes('存档') || saveTexts.includes('读档')) &&
        ['文件1', '文件2', '文件3', '文件4', '文件5'].every((t) => saveTexts.includes(t)), saveTexts);
    ok('已存档槽显示日期而非 空', saveTexts.filter((t) => t === '空').length === 4, saveTexts);

    RUI._debug.enterMode('title');
    const tt = makeCtx();
    RUI.drawUnder(tt);
    const titleTexts = tt._rec.fills.filter((f) => f.text).map((f) => f.text);
    ok('标题页绘制 开始/读取/退出', ['开始', '读取', '退出'].every((t) => titleTexts.includes(t)), titleTexts);
    ok('标题图已绘制', tt._rec.images.length >= 1, tt._rec.images.length);
    window.innerWidth = 1080; window.innerHeight = 1920;
    const tp = makeCtx();
    RUI.drawUnder(tp);
    const firstTitle = tp._rec.fills.find((f) => f.text === '开始');
    ok('竖屏标题第一项在菜单框内 y≈1722*s',
        firstTitle && near(firstTitle.y, 1722 * (720 / 2400), 0.01), firstTitle);
    window.innerWidth = 1920; window.innerHeight = 1080;

    RUI._debug.enterMode('none');
}

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
