/**
 * shop.mjs — 运行期商店（ShopModel / SeRuntimeUI.openShop）回归
 *
 * 用法：node editor/test/shop.mjs "<data 目录>"
 * 不启动真实帧循环，通过 input 桩手动驱动 SeRuntimeUI.update()。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = process.argv[2];
if (!dataDir) {
    console.error('用法: node shop.mjs "<data目录>"');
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
    state: { vars: [20, 0, 0, 0], switches: [0, 0, 0, 0] },
    inventory: { items: [1, 2, 0], weapons: [1, 1], armors: [1, 0, 0, 0, 0, 0], money: 999 },
    getVar(i) { return Number(this.state.vars[i]) || 0; },
    setVar(i, v) {
        while (this.state.vars.length <= i) this.state.vars.push(0);
        this.state.vars[i] = Math.trunc(Number(v) || 0);
        return this.state.vars[i];
    },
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
    triggerCommonEvent() { return true; },
    getState() { return { vars: this.state.vars.slice(), switches: this.state.switches.slice(), inventory: this.getInventory() }; },
    setState(s) {
        this.state = { vars: (s.vars || []).slice(), switches: (s.switches || []).slice() };
    },
    reset() { this.calls.push('reset'); },
    async loadMap() { return true; }
};
globalThis.SeInterpreter = interpreter;

globalThis.SeMap = { getMapId: () => 7 };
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
function frames(n) { for (let i = 0; i < n; i++) RUI.update(); }
// 每次按键只持续一帧（模拟真实输入桩每帧释放）
function press(k) { SeInput.clear(); SeInput.press(k); RUI.update(); SeInput.clear(); }

/* ---------------- 参考数据 ---------------- */
const system = readData('system.json');
const careers = readData('careers.json');
const items = readData('items.json').goodslist;
const weapons = readData('weapons.json').weapons;
const armors = readData('armors.json').armors;
const role = {
    id: 1, name: '小黑', careerid: 1, slevel: 2,
    equips: [{ id: 1 }, { id: -1 }, { id: -1 }, { id: -1 }, { id: -1 }]
};
player.role = role;

await RUI.init({
    system,
    roleList: [role],
    showTitle: false,
    onResetGame: async () => {}
});

const itemName = (i) => items[i] && items[i].name;
const itemPrince = (i) => (Number(items[i].prince) > 0 ? Number(items[i].prince) : 0);
const weaponName = (i) => weapons[i] && weapons[i].name;
const weaponPrince = (i) => (Number(weapons[i].prince) > 0 ? Number(weapons[i].prince) : 0);
const armorName = (i) => armors[i] && armors[i].name;
const armorPrince = (i) => (Number(armors[i].prince) > 0 ? Number(armors[i].prince) : 0);

/* ---------------- 布局 ---------------- */
console.log('商店布局');
{
    const L = CFG.getLayout(1152, 720);
    const s = L.scale;
    const off = (x) => L.items.panel.x + (x - 685) * s;
    ok('商店与物品页共用外框面板', L.shop && near(L.shop.panel.x, L.items.panel.x, 0.01) &&
        near(L.shop.panel.w, L.items.panel.w, 0.01) && near(L.shop.panel.h, L.items.panel.h, 0.01));
    ok('商店上下列表/描述面板 962×440（参考图）', L.shop &&
        near(L.shop.list.x, off(703), 0.01) && near(L.shop.list.y, 139 * s, 0.01) &&
        near(L.shop.list.w, 962 * s, 0.01) && near(L.shop.list.h, 440 * s, 0.01) &&
        near(L.shop.desc.x, off(703), 0.01) && near(L.shop.desc.y, 652 * s, 0.01) &&
        near(L.shop.desc.w, 962 * s, 0.01) && near(L.shop.desc.h, 440 * s, 0.01), L.shop);
    ok('商店三页签位于两面板之间右侧', L.shop &&
        near(L.shop.tabItems.x, off(1174), 0.01) && near(L.shop.tabItems.y, 596 * s, 0.01) &&
        near(L.shop.tabItems.w, 161 * s, 0.01) && near(L.shop.tabWeapon.x, off(1338), 0.01) &&
        near(L.shop.tabArmor.x, off(1502), 0.01));
    ok('商店标题/金钱/单价坐标', L.shop && near(L.shop.titleY, 24 * s, 0.01) &&
        near(L.shop.moneyX, off(1658), 0.01) && near(L.shop.moneyY, 72 * s, 0.01) &&
        near(L.shop.priceY, 286 * s, 0.01));
    ok('物品页与商店列表均为两列', L.items.cols === 2 && L.shop.cols === 2);
    ok('商店右侧与物品页同列', near(L.shop.sideX, L.items.sideX, 0.01));

    window.innerWidth = 1080; window.innerHeight = 1920;
    const P = CFG.getLayout(1152, 720);
    ok('竖屏商店复用竖屏物品面板', P.portrait === true && near(P.shop.panel.x, P.items.panel.x, 0.01) &&
        near(P.shop.tabItems.w, 161 * P.scale, 0.01) && near(P.shop.list.h, 440 * P.scale, 0.01) &&
        P.shop.cols === 2);
    window.innerWidth = 1920; window.innerHeight = 1080;
    CFG.getLayout(1152, 720);
}

/* ---------------- 商店打开 / 视图 / 购买 ---------------- */
console.log('购买');
const shopCmd = {
    type: 'ShopModel', layer: 0, sele: 0,
    stuffs: [
        { layer: 0, type: 'ShopItemModel', para: [0, 1, 5] },   // 矛 自定义价 5
        { layer: 0, type: 'ShopItemModel', para: [0, 0, -1] },  // 设置 原价=0 → 非卖品
        { layer: 0, type: 'ShopItemModel', para: [1, 0, -1] },  // 剑 原价
        { layer: 0, type: 'ShopItemModel', para: [2, 1, -1] },  // 戒指 原价
        { layer: 0, type: 'ShopItemModel', para: [0, 2, -1] }   // 钥匙 原价
    ]
};

let openClosed = false;
const opening = RUI.openShop(shopCmd).then((r) => { openClosed = r; return r; });
await flush();
ok('openShop 进入 shop 模式', RUI.getMode() === 'shop', RUI.getMode());
ok('商店阻塞世界', RUI.isWorldBlocked() === true);
frames(2); // 冷却结束
let view = RUI.getViewState();
ok('商店视图包含货币/动作/分类页签', view.shop && view.shop.money === 20 &&
    view.shop.actions.map((a) => a.action).join(',') === 'buy,sell' &&
    RUI.getShopTabs().map((t) => t.action).join(',') === 'items,weapon,armor', view.shop);
ok('购买列表展示全部货架商品（混排分类、含非卖品）',
    view.shop.rows.length === 5 && view.shop.tab === -1 &&
    view.shop.rows[0].name === itemName(1) && view.shop.rows[0].price === 5 &&
    view.shop.rows[1].price === 0 &&
    view.shop.rows[2].name === weaponName(0) && view.shop.rows[2].price === weaponPrince(0) &&
    view.shop.rows[3].name === armorName(1) && view.shop.rows[3].price === armorPrince(1) &&
    view.shop.rows[4].id === 2 && view.shop.rows[4].price === itemPrince(2),
    view.shop.rows);

// 买矛（自定义价 5）
press('A');
ok('购买扣变量0金钱', SeInterpreter.getVar(0) === 15, SeInterpreter.getVar(0));
ok('购买增加物品', SeInterpreter.getInventory().items[1] === 3, SeInterpreter.getInventory().items);
ok('购买后视图刷新并提示',
    RUI.getViewState().shop.money === 15 && RUI.getViewState().shop.rows[0].count === 3 &&
    RUI.getViewState().notice.includes(itemName(1)), RUI.getViewState());

// 非卖品
press('down');
press('A');
ok('价格 0 的商品不能买', SeInterpreter.getVar(0) === 15 && SeInterpreter.getInventory().items[0] === 1 &&
    RUI.getViewState().notice.includes('非卖品'), RUI.getViewState().notice);

// 金钱不足
SeInterpreter.setVar(0, 2);
press('up');
press('A');
ok('金钱不足时不扣钱不加物品', SeInterpreter.getVar(0) === 2 && SeInterpreter.getInventory().items[1] === 3 &&
    RUI.getViewState().notice.includes('金钱不足'), RUI.getViewState().notice);

// 原价商品（-1 → prince）：第 3 行是武器 剑
SeInterpreter.setVar(0, 30);
press('down'); // 第 1 行 设置
press('down'); // 第 2 行 剑（原价 prince）
view = RUI.getViewState();
ok('购买列表第 3 行是剑原价', view.shop.index === 2 && view.shop.rows[2].price === weaponPrince(0), view.shop);
press('A');
ok('原价购买：扣 prince 加武器', SeInterpreter.getVar(0) === 30 - weaponPrince(0) &&
    SeInterpreter.getInventory().weapons[0] === 2, { money: SeInterpreter.getVar(0), inv: SeInterpreter.getInventory().weapons });

/* ---------------- 出售 ---------------- */
console.log('出售');
// 补一把钥匙，便于验证出售后“该行移除、光标回夹”
SeInterpreter.addInventory('items', 2, 1);
press('Y');
view = RUI.getViewState();
ok('Y 切换到出售动作', view.shop.action === 1 && view.shop.actions.map((a) => a.action).join(',') === 'buy,sell');
ok('出售列表按持有数量列出', view.shop.rows.length === 3 && view.shop.rows[0].name === itemName(0) &&
    view.shop.rows[0].count === 1 && view.shop.rows[0].price === 0 &&
    view.shop.rows[1].name === itemName(1) && view.shop.rows[1].count === 3 && view.shop.rows[1].price === 5 &&
    view.shop.rows[2].count === 1 && view.shop.rows[2].price === itemPrince(2), view.shop.rows);
const moneyBefore = SeInterpreter.getVar(0);
press('A'); // 行 0 设置 → 非卖品
ok('非卖品不能卖', SeInterpreter.getVar(0) === moneyBefore && SeInterpreter.getInventory().items[0] === 1 &&
    RUI.getViewState().notice.includes('非卖品'), RUI.getViewState().notice);
press('down');
press('A'); // 卖矛按当前商店自定义价 5
ok('出售按货架价 5 成交', SeInterpreter.getVar(0) === moneyBefore + 5 &&
    SeInterpreter.getInventory().items[1] === 2, { money: SeInterpreter.getVar(0), inv: SeInterpreter.getInventory().items });

// 清单变化后索引回夹
press('down'); // 第 2 行 钥匙
press('A'); // 卖钥匙（原价）
ok('出售钥匙按原价成交并减少持有', SeInterpreter.getInventory().items[2] === 0 &&
    SeInterpreter.getVar(0) === moneyBefore + 5 + itemPrince(2), { money: SeInterpreter.getVar(0), inv: SeInterpreter.getInventory().items });
ok('出售后光标被夹回有效行', RUI.getViewState().shop.index === 1 && RUI.getViewState().shop.rows.length === 2);

// 切到武器页签查看出售价：剑在货架（原价 prince），枪不在货架（原价 prince）
press('right');
frames(1);
view = RUI.getViewState();
ok('切到武器页签列出武器', view.shop.tab === 1 && view.shop.rows.length === 2 &&
    view.shop.rows[0].name === weaponName(0) && view.shop.rows[0].price === weaponPrince(0) &&
    view.shop.rows[1].name === weaponName(1) && view.shop.rows[1].price === weaponPrince(1), view.shop.rows);
press('right');
view = RUI.getViewState();
ok('切到防具页签列出防具', view.shop.tab === 2 && view.shop.rows.length === 1 &&
    view.shop.rows[0].name === armorName(0) && view.shop.rows[0].price === armorPrince(0), view.shop.rows);
press('left'); press('left');
ok('左右切回物品页签', RUI.getViewState().shop.tab === 0);

// 关闭
press('X');
await opening;
ok('X 关闭商店并 resolve openShop', openClosed === true && RUI.getMode() === 'game', { closed: openClosed, mode: RUI.getMode() });

/* ---------------- 只买 / 只卖 ---------------- */
console.log('模式与边界');
{
    let closed = null;
    const op = RUI.openShop({ ...shopCmd, sele: 1 }).then((r) => { closed = r; });
    await flush();
    frames(2);
    let v = RUI.getViewState();
    ok('只买模式只有购买动作且初始在购买', v.shop.actions.length === 1 && v.shop.action === 0 &&
        v.shop.actions[0].action === 'buy', v.shop.actions);
    press('Y');
    ok('只买模式不能切换动作', RUI.getViewState().shop.action === 0);
    press('X');
    await op;
    ok('只买关闭', closed === true && RUI.getMode() === 'game');

    closed = null;
    const op2 = RUI.openShop({ ...shopCmd, sele: 2 }).then((r) => { closed = r; });
    await flush();
    frames(2);
    v = RUI.getViewState();
    ok('只卖模式只有出售动作且初始在出售', v.shop.actions.length === 1 &&
        v.shop.actions[0].action === 'sell' && v.shop.action === 1, v.shop.actions);
    press('B');
    ok('只卖模式不能切换动作', RUI.getViewState().shop.action === 1);
    press('X');
    await op2;
    ok('只卖关闭', closed === true && RUI.getMode() === 'game');
}

/* ---------------- 平铺格式 / 空商店 ---------------- */
console.log('数据与容错');
{
    let closed = null;
    const op = RUI.openShop({
        type: 'ShopModel', layer: 0, sele: 0,
        stuffs: [{ type: 0, id: 1, price: 3 }, { para: [0, 2, 2] }]
    }).then((r) => { closed = r; });
    await flush();
    frames(2);
    let v = RUI.getViewState();
    ok('兼容平铺商品字段', v.shop.rows.length === 2 && v.shop.rows[0].id === 1 && v.shop.rows[0].price === 3 &&
        v.shop.rows[1].id === 2 && v.shop.rows[1].price === 2, v.shop.rows);
    press('X');
    await op;
    ok('平铺商店关闭', closed === true);

    closed = null;
    const opEmpty = RUI.openShop({ type: 'ShopModel', layer: 0, sele: 0, stuffs: [] }).then((r) => { closed = r; });
    await flush();
    frames(2);
    v = RUI.getViewState();
    ok('空商店无行且不崩溃', v.shop.rows.length === 0);
    press('A'); // 无行时确认不应崩溃
    press('X');
    await opEmpty;
    ok('空商店可关闭', closed === true && RUI.getMode() === 'game');
}

/* ---------------- 商店两列翻页 ---------------- */
console.log('翻页');
{
    const many = [];
    for (let i = 0; i < 12; i++) many.push({ type: 'ShopItemModel', layer: 0, para: [0, 1, 5] });
    let closed = null;
    const op = RUI.openShop({ type: 'ShopModel', layer: 0, sele: 0, stuffs: many }).then((r) => { closed = r; });
    await flush();
    frames(2);
    let v = RUI.getViewState();
    ok('商店两列每页 8 项（4 行 × 2 列），12 项共 2 页',
        v.shop.perPage === 8 && v.shop.pages === 2 && v.shop.page === 0,
        { perPage: v.shop.perPage, pages: v.shop.pages, page: v.shop.page });
    for (let i = 0; i < 9; i++) press('down');
    v = RUI.getViewState();
    ok('选中跨过第 8 项后自动翻到第 2 页',
        v.shop.index === 9 && v.shop.page === 1 && v.shop.pages === 2,
        { index: v.shop.index, page: v.shop.page, pages: v.shop.pages });
    for (let i = 0; i < 3; i++) press('down');
    v = RUI.getViewState();
    ok('向下循环回第 1 项并翻回第 1 页', v.shop.index === 0 && v.shop.page === 0,
        { index: v.shop.index, page: v.shop.page });
    press('X');
    await op;
    ok('翻页测试商店关闭', closed === true && RUI.getMode() === 'game');
}

/* ---------------- 物品页两列翻页（使用自定义 20 项物品数据） ---------------- */
console.log('物品两列翻页');
{
    const origLoad = SeLoader.loadJSON;
    const bigItems = [];
    for (let i = 0; i < 20; i++) {
        bigItems.push({ id: i, name: '物品' + i, prince: 1, icon: 0, describe: '', useup: 0 });
    }
    SeLoader.loadJSON = async (p) => {
        if (p === 'data/items.json') return { goodslist: bigItems };
        return origLoad(p);
    };
    SeInterpreter.setInventory({
        items: new Array(20).fill(1), weapons: [1, 1], armors: [1, 0, 0, 0, 0, 0], money: 0
    });
    await RUI.init({ system, roleList: [role], showTitle: false, onResetGame: async () => {} });
    const op = RUI.systemOperate(10);
    await flush();
    frames(2);
    let v = RUI.getViewState();
    const L = CFG.getLayout(1152, 720);
    ok('物品页两列每页 16 项（8 行 × 2 列），20 项共 2 页',
        v.items.rows.length === 20 && v.items.perPage === 16 && v.items.pages === 2 && v.items.page === 0,
        { rows: v.items.rows.length, perPage: v.items.perPage, pages: v.items.pages, page: v.items.page });

    const calls = [];
    const makeCtx = () => ({
        save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {},
        moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, clip() {},
        fillRect() {},
        fillText(...a) { calls.push(['fillText', ...a]); },
        measureText(s) { return { width: String(s).length * 8 }; },
        drawImage(...a) { calls.push(['drawImage', ...a]); },
        set font(v) {}, set fillStyle(v) {}, set strokeStyle(v) {}, set textAlign(v) {},
        set textBaseline(v) {}, set globalAlpha(v) {}, set lineWidth(v) {}, set imageSmoothingEnabled(v) {},
        set shadowBlur(v) {}, set shadowColor(v) {}
    });
    RUI.drawUnder(makeCtx());
    const p0 = calls.find((c) => c[0] === 'fillText' && c[1] === '物品0');
    const p8 = calls.find((c) => c[0] === 'fillText' && c[1] === '物品8');
    ok('物品页先左列后右列：物品0 与物品8 同高、横向相隔半列表宽',
        !!p0 && !!p8 && near(p0[3], p8[3], 0.01) && near(p8[2] - p0[2], L.items.list.w / 2, 0.01),
        { p0, p8, half: L.items.list.w / 2 });
    ok('物品页第 1 页不绘制第 2 页条目', !calls.some((c) => c[0] === 'fillText' && c[1] === '物品16'));

    for (let i = 0; i < 16; i++) press('down');
    v = RUI.getViewState();
    ok('选中第 17 项自动翻到第 2 页',
        v.items.index === 16 && v.items.page === 1 && v.items.pages === 2,
        { index: v.items.index, page: v.items.page, pages: v.items.pages });
    calls.length = 0;
    RUI.drawUnder(makeCtx());
    ok('第 2 页只绘制本页条目（物品16 在、物品0 不在）',
        calls.some((c) => c[0] === 'fillText' && c[1] === '物品16') &&
        !calls.some((c) => c[0] === 'fillText' && c[1] === '物品0'), calls.length);
    press('X');
    await op;
    ok('物品翻页测试关闭并回到 game', RUI.getMode() === 'game');

    SeLoader.loadJSON = origLoad;
    SeInterpreter.setInventory({ items: [1, 2, 0], weapons: [1, 1], armors: [1, 0, 0, 0, 0, 0], money: 999 });
    await RUI.init({ system, roleList: [role], showTitle: false, onResetGame: async () => {} });
}

/* ---------------- 绘制烟雾测试 ---------------- */
console.log('绘制');
{
    const calls = [];
    const makeCtx = () => ({
        save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {},
        moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, clip() {},
        fillRect(...a) { calls.push(['fillRect', ...a]); },
        fillText(...a) { calls.push(['fillText', ...a]); },
        measureText(s) { return { width: String(s).length * 8 }; },
        drawImage(...a) { calls.push(['drawImage', ...a]); },
        set font(v) {}, set fillStyle(v) {}, set strokeStyle(v) {}, set textAlign(v) {},
        set textBaseline(v) {}, set globalAlpha(v) {}, set lineWidth(v) {}, set imageSmoothingEnabled(v) {},
        set shadowBlur(v) {}, set shadowColor(v) {}
    });
    const ctx = makeCtx();
    let closed = null;
    const op = RUI.openShop(shopCmd).then((r) => { closed = r; });
    await flush();
    frames(2);
    let threw = null;
    try {
        RUI.drawUnder(ctx);
        RUI.drawOver(ctx);
    } catch (e) { threw = e; }
    ok('shop 界面 drawUnder/drawOver 不抛异常', !threw, threw && threw.message);
    ok('绘制了文字（货币/商品/持有）', calls.some((c) => c[0] === 'fillText'), calls.length);
    press('X');
    await op;
    ok('绘制烟雾后关闭', closed === true);
}

/* ---------------- reset 中断 ---------------- */
{
    let opResetClosed = false;
    const opReset = RUI.openShop(shopCmd).then((r) => { opResetClosed = r; });
    await flush();
    frames(2);
    RUI.reset();
    await opReset;
    ok('reset 中断商店并 resolve 等待', opResetClosed === true && RUI.getMode() === 'none',
        { mode: RUI.getMode(), resolved: opResetClosed });
    ok('reset 后商店模式不可再阻塞', RUI.isWorldBlocked() === false);
}

/* ---------------- 输出 ---------------- */
console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
