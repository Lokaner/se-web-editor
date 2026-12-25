/**
 * SeRuntimeUI.js
 * 运行期界面：标题、HUD、主菜单、装备、存读档、退出面板
 * 同时管理世界阻塞（标题/菜单打开时暂停玩家与事件）与触控透明度。
 * 依赖：SeConfig、SeUI、SeLoader、SeInput、SePlayer、SeInterpreter、SeMap、SeCamera、SeTouch（后几个按需判空）
 * 暴露：window.SeRuntimeUI
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const COLORS = CFG.UI_COLORS || {};
    const W = CFG.LOGICAL_WIDTH;
    const H = CFG.LOGICAL_HEIGHT;
    const FONT = 'sans-serif';

    /** 多语言插件（可选）：所有进入画布的文字都先经过它；未加载时原样返回 */
    function translateText(value) {
        const L = window.SeLanguage;
        if (!L || typeof L.t !== 'function') return value;
        try { return L.t(value); } catch (e) { return value; }
    }

    function formatText(template, args) {
        const L = window.SeLanguage;
        if (L && typeof L.format === 'function') {
            try { return L.format(template, args); } catch (e) { /* fall through */ }
        }
        if (typeof template !== 'string') return template;
        if (!args || typeof args !== 'object') return template;
        return template.replace(/\{([A-Za-z0-9_]+)\}/g, function (m, key) {
            return Object.prototype.hasOwnProperty.call(args, key) && args[key] !== undefined && args[key] !== null
                ? String(args[key]) : m;
        });
    }

    // 模式：none | title | gameover | game | menu | items | equip | save | load | quit | shop
    let mode = 'none';
    let initialized = false;
    let ctxRef = null;

    let system = null;
    let roleList = [];
    let opts = {};

    let careersData = { careers: [] };
    let weaponsData = { weapons: [] };
    let armorsData = { armors: [] };
    let itemsData = { goodslist: [] };
    let titleImg = null;
    let iconImg = null;
    let gameoverImg = null;

    let titleIndex = 0;
    let menuIndex = 0;
    let quitIndex = 0;
    let saveIndex = 0;
    let saveMode = 'save';
    let saveBack = 'menu';
    let detailBack = 'menu'; // 物品/装备页返回目标：menu（菜单进入）或 game（系统操作直接打开）
    let equipTab = 0; // 0 武器 / 1 防具
    let itemsTab = 0; // 0 物品 / 1 武器 / 2 防具
    let itemsIndex = 0; // 当前页签选中行
    // 背包各页签的自定义顺序（id 列表）；itemsIndex 始终指向当前页签行数组的下标
    let itemOrder = { items: [], weapons: [], armors: [] };
    let itemMenu = -1; // 物品操作菜单选中项：-1 关闭
    let itemMove = null; // 移动模式：{ kind, tab, order, index }
    let shopTab = 0; // 0 物品 / 1 武器 / 2 防具（仅出售列表分类；购买列表展示全部商品，-1 表示未选页签）
    let shopSele = 0; // ShopModel.sele：0 买卖 / 1 只买 / 2 只卖
    let shopAction = 0; // 0 购买 / 1 出售
    let shopStuffs = []; // 解析后的货架：{ tab, id, price }
    let shopIndex = 0;

    // 运行时角色状态（存档会保存；hp 为 null 表示满血）
    let hpCur = null;
    let statBonus = [0, 0, 0, 0, 0]; // [生命上限, 攻击, 防御, 敏捷, 幸运]

    let cooldown = 0;
    let notice = { text: '', args: null, frames: 0 };
    let touchAlpha = -1;
    let inputHidden = false; // 系统操作：隐藏输入
    let hudHidden = false;   // 系统操作：隐藏血条/HUD
    let gameoverTimer = 0;
    let overlayWaiter = null;

    // PLUGIN API：运行期界面只通过受控快照与渲染钩子暴露状态，不暴露内部变量
    function pluginUI() {
        const P = window.SePlugin;
        return P && P.ui ? P.ui : null;
    }

    function getViewState() {
        const role = getHudRole();
        const data = role ? getRoleStats(role) : null;
        const state = {
            mode,
            hudHidden,
            inputHidden,
            notice: notice.frames > 0 ? formatText(notice.text, notice.args) : '',
            title: null,
            menu: null,
            quit: null,
            save: null,
            equip: null,
            items: null,
            shop: null,
            actor: role && data ? {
                name: role.name || '',
                level: data.level,
                hp: data.hp,
                hpMax: data.hpMax,
                stats: data.stats.slice()
            } : null
        };
        if (mode === 'title') {
            state.title = {
                items: titleItems().map((it) => ({ action: it.action, label: it.label })),
                index: titleIndex
            };
        } else if (mode === 'menu') {
            state.menu = {
                items: buildMenuItems().map((it) => ({ action: it.action, label: it.label })),
                index: menuIndex
            };
        } else if (mode === 'quit') {
            state.quit = {
                items: quitItems().map((it) => ({ action: it.action, label: it.label })),
                index: quitIndex
            };
        } else if (mode === 'save' || mode === 'load') {
            state.save = {
                mode: saveMode,
                index: saveIndex,
                slots: slots.map((s) => (s ? { at: s.at || null } : null))
            };
        } else if (mode === 'equip') {
            state.equip = {
                tab: equipTab,
                stats: data ? data.stats.slice() : [],
                slots: role ? getEquipEntries(role).map((e) => ({
                    label: e.label,
                    item: e.item && e.item.name ? { name: e.item.name, icon: e.item.icon } : null
                })) : []
            };
        } else if (mode === 'items') {
            const layout = getLayout();
            const rows = getItemRows();
            const metrics = gridMetrics(layout, 'items', rows);
            state.items = {
                tab: itemsTab,
                index: itemsIndex,
                page: pageOf(itemsIndex, metrics),
                pages: metrics.pages,
                perPage: metrics.perPage,
                rows: rows.map((r) => ({
                    kind: r.kind, id: r.id, name: r.name, icon: r.icon, count: r.count
                })),
                menu: itemMenu >= 0
                    ? {
                        index: itemMenu,
                        actions: itemActions().map((a) => ({ action: a.action, label: a.label }))
                    }
                    : null,
                moving: itemMove ? { index: itemsIndex, kind: itemMove.kind } : null
            };
        } else if (mode === 'shop') {
            const layout = getLayout();
            const rows = getShopRows();
            const metrics = gridMetrics(layout, 'shop', rows);
            state.shop = {
                sele: shopSele,
                action: shopAction,
                tab: shopTab,
                index: shopIndex,
                page: pageOf(shopIndex, metrics),
                pages: metrics.pages,
                perPage: metrics.perPage,
                money: shopMoney(),
                actions: shopActions().map((a) => ({ action: a.action, label: a.label })),
                rows: rows.map((r) => ({
                    kind: r.kind, id: r.id, name: r.name, icon: r.icon,
                    count: r.count, price: r.price
                }))
            };
        }
        return state;
    }

    function publishViewState() {
        const ui = pluginUI();
        if (!ui || typeof ui.publishState !== 'function') return;
        try {
            ui.publishState(getViewState());
        } catch (e) {
            console.warn('[SeRuntimeUI] 发布界面状态失败', e && e.message);
        }
    }

    const SLOT_COUNT = 5;
    let slots = new Array(SLOT_COUNT).fill(null);
    let memSlots = new Array(SLOT_COUNT).fill(null);

    const EQUIP_LABELS = ['手持', '头部', '身体', '足部', '饰品'];
    const STAT_LABELS = ['攻击', '防御', '敏捷', '幸运'];

    // ==================== 绘制工具 ====================

    function roundRectPath(ctx, x, y, w, h, r) {
        const rr = Math.max(0, Math.min(r, w / 2, h / 2));
        ctx.beginPath();
        ctx.moveTo(x + rr, y);
        ctx.lineTo(x + w - rr, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
        ctx.lineTo(x + w, y + h - rr);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
        ctx.lineTo(x + rr, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
        ctx.lineTo(x, y + rr);
        ctx.quadraticCurveTo(x, y, x + rr, y);
        ctx.closePath();
    }

    const FALLBACK_FILL = {
        bg: 'rgba(0,0,0,0.5)',
        select: 'rgba(62,62,62,0.96)',
        bg2: 'rgba(125,125,125,0.96)',
        main: 'rgba(82,81,82,0.92)',
        box: 'rgb(44,44,44)',
        mini: 'rgb(0,192,227)',
        hpbg1: 'rgba(204,204,204,0.9)',
        hp1: 'rgb(222,60,60)'
    };

    /** 九宫格面板（bg/select/bg2/main/box/mini/hp1/hpbg1 ...），无皮肤时用近似色兜底 */
    function drawPanel(ctx, tileName, x, y, w, h, alpha) {
        if (!ctx || w <= 0 || h <= 0) return;
        const tile = CFG.UI_TILES[tileName] || (CFG.SKIN_SLOTS && CFG.SKIN_SLOTS[tileName]);
        const skin = window.SeUI && SeUI.getSkin ? SeUI.getSkin() : null;
        ctx.save();
        if (alpha !== undefined) ctx.globalAlpha *= alpha;
        if (skin && tile && window.SeUI && typeof SeUI.drawNineSlice === 'function') {
            SeUI.drawNineSlice(ctx, skin, tile, x, y, w, h);
        } else {
            ctx.fillStyle = FALLBACK_FILL[tileName] || 'rgba(0,0,0,0.6)';
            roundRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.12);
            ctx.fill();
        }
        ctx.restore();
    }

    /**
     * @param {boolean} [raw] 传 true 表示调用方已经完成翻译（例如用 formatText 拼装），不再二次查表
     */
    function drawText(ctx, str, x, y, size, color, align, baseline, raw) {
        ctx.save();
        ctx.font = size + 'px ' + FONT;
        ctx.fillStyle = color || COLORS.text || '#d4d5dc';
        ctx.textAlign = align || 'left';
        ctx.textBaseline = baseline || 'top';
        const value = str === undefined || str === null ? '' : String(str);
        ctx.fillText(raw ? value : String(translateText(value)), x, y);
        ctx.restore();
    }

    function measure(ctx, str, size) {
        ctx.save();
        ctx.font = size + 'px ' + FONT;
        const w = ctx.measureText(String(translateText(str || ''))).width;
        ctx.restore();
        return w;
    }

    function drawOverlay(ctx) {
        ctx.save();
        ctx.fillStyle = COLORS.overlay || 'rgba(51,51,51,0.8)';
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
    }

    // ==================== 数据访问 ====================

    function getLayout() {
        return CFG.getLayout ? CFG.getLayout(W, H) : null;
    }

    function nlist(i, def) {
        const arr = system && Array.isArray(system.nlist) ? system.nlist : [];
        const v = arr[i];
        return (typeof v === 'string' && v) ? v : def;
    }

    function getHudRole() {
        let role = null;
        if (window.SePlayer && typeof SePlayer.getActorData === 'function') {
            role = SePlayer.getActorData();
        }
        if (!role && roleList && roleList.length) role = roleList[0];
        return role || null;
    }

    function findCareer(id) {
        const list = careersData && Array.isArray(careersData.careers) ? careersData.careers : [];
        return list.find((c) => Number(c.id) === Number(id)) || null;
    }

    function getRoleStats(role) {
        const career = role ? findCareer(role.careerid) : null;
        const level = Math.max(1, Math.trunc(Number(role && role.slevel) || 1));
        const idx = Math.min(level - 1, 98);
        const param = career && Array.isArray(career.param) ? career.param : [];
        const baseHpMax = Number(param[0] && param[0][idx]) || 0;
        const hpMax = baseHpMax > 0 ? Math.max(1, baseHpMax + (statBonus[0] || 0)) : 0;
        const stats = [1, 2, 3, 4].map((r, i) =>
            Math.max(0, (Number(param[r] && param[r][idx]) || 0) + (statBonus[i + 1] || 0)));
        const hp = hpMax > 0
            ? Math.max(0, Math.min(hpMax, hpCur == null ? hpMax : Math.trunc(hpCur)))
            : 0;
        return { career, level, hpMax, hp, stats };
    }

    function resetActorState() {
        hpCur = null;
        statBonus = [0, 0, 0, 0, 0];
        itemOrder = { items: [], weapons: [], armors: [] };
        itemMenu = -1;
        itemMove = null;
    }

    function getActorState() {
        return {
            hp: hpCur,
            bonus: statBonus.slice(),
            order: {
                items: itemOrder.items.slice(),
                weapons: itemOrder.weapons.slice(),
                armors: itemOrder.armors.slice()
            }
        };
    }

    function setActorState(state) {
        if (state && typeof state === 'object') {
            hpCur = (state.hp === null || state.hp === undefined)
                ? null
                : Math.trunc(Number(state.hp) || 0);
            if (Array.isArray(state.bonus)) {
                statBonus = [0, 1, 2, 3, 4].map((i) => Math.trunc(Number(state.bonus[i]) || 0));
            }
            if (state.order && typeof state.order === 'object') {
                itemOrder = normalizeItemOrder(state.order);
                itemMenu = -1;
                itemMove = null;
            }
        }
        return getActorState();
    }

    /**
     * 使用物品的简单数值效果（四组互不排斥）：
     *  - hpper：按最大生命的百分比恢复（向下取整）
     *  - hpcount：额外固定恢复
     *  - up/upcount：永久成长（1 生命上限 / 2 攻击 / 3 防御 / 4 敏捷 / 5 幸运）
     * 返回 { healed, up }。
     */
    function applyItemEffects(item) {
        if (!item) return { healed: 0, up: 0 };
        const role = getHudRole();
        if (!role) return { healed: 0, up: 0 };
        const data = getRoleStats(role);
        const hpper = Math.max(0, Math.trunc(Number(item.hpper) || 0));
        const hpcount = Math.max(0, Math.trunc(Number(item.hpcount) || 0));
        let healed = 0;
        if (data.hpMax > 0 && (hpper > 0 || hpcount > 0)) {
            if (hpCur == null) hpCur = data.hpMax;
            const before = hpCur;
            const gain = Math.floor(data.hpMax * hpper / 100) + hpcount;
            hpCur = Math.min(data.hpMax, before + gain);
            healed = hpCur - before;
        }
        const up = Math.trunc(Number(item.up) || 0);
        const upcount = Math.trunc(Number(item.upcount) || 0);
        let grown = 0;
        if (up >= 1 && up <= 5 && upcount !== 0) {
            statBonus[up - 1] += upcount;
            grown = up;
            if (up === 1 && upcount > 0) {
                // 生命上限成长时当前生命同步提高（保持已损失血量不变）
                if (hpCur == null) hpCur = data.hpMax + upcount;
                else hpCur += upcount;
            }
        }
        return { healed, up: grown };
    }

    function getEquipEntries(role) {
        const entries = EQUIP_LABELS.map((label) => ({ label, item: null }));
        if (!role) return entries;
        const equips = Array.isArray(role.equips) ? role.equips : [];
        const weapons = weaponsData && Array.isArray(weaponsData.weapons) ? weaponsData.weapons : [];
        const armors = armorsData && Array.isArray(armorsData.armors) ? armorsData.armors : [];

        equips.forEach((eq, i) => {
            if (!eq || Number(eq.id) < 0) return;
            const id = Number(eq.id);
            // role.equips 下标固定为 0 武器 / 1 头部 / 2 身体 / 3 足部 / 4 饰品
            if (i < 0 || i > 4) return;
            const slot = i;
            let item = null;
            if (slot === 0) {
                item = weapons.find((w) => Number(w.id) === id) || null;
            } else {
                item = armors.find((a) => Number(a.id) === id && Number(a.part) === slot) ||
                    armors.find((a) => Number(a.id) === id) || null;
            }
            entries[slot].item = item || { name: '?', icon: -1 };
        });
        return entries;
    }

    function drawIcon(ctx, index, x, y, size) {
        if (!iconImg || !iconImg.width || !Number.isFinite(Number(index)) || Number(index) < 0) return false;
        const cols = 16;
        const rows = 20;
        const cw = iconImg.width / cols;
        const ch = iconImg.height / rows;
        const idx = Number(index);
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        if (row >= rows) return false;
        ctx.drawImage(iconImg, col * cw, row * ch, cw, ch, x, y, size, size);
        return true;
    }

    // ==================== 库存访问 ====================

    function emptyInventory() {
        return { items: [], weapons: [], armors: [], money: 0 };
    }

    function getInventory() {
        if (window.SeInterpreter && typeof SeInterpreter.getInventory === 'function') {
            const inv = SeInterpreter.getInventory();
            if (inv && typeof inv === 'object') return inv;
        }
        return emptyInventory();
    }

    function inventoryList(tab) {
        if (tab === 1) return weaponsData && Array.isArray(weaponsData.weapons) ? weaponsData.weapons : [];
        if (tab === 2) return armorsData && Array.isArray(armorsData.armors) ? armorsData.armors : [];
        return itemsData && Array.isArray(itemsData.goodslist) ? itemsData.goodslist : [];
    }

    function inventoryCounts(tab) {
        const inv = getInventory();
        if (tab === 1) return Array.isArray(inv.weapons) ? inv.weapons : [];
        if (tab === 2) return Array.isArray(inv.armors) ? inv.armors : [];
        return Array.isArray(inv.items) ? inv.items : [];
    }

    function inventoryKind(tab) {
        return tab === 1 ? 'weapons' : (tab === 2 ? 'armors' : 'items');
    }

    function inventoryKindByRow(rowKind) {
        return rowKind === 'weapon' ? 'weapons' : (rowKind === 'armor' ? 'armors' : 'items');
    }

    function normalizeOrderList(raw) {
        const out = [];
        const seen = new Set();
        if (!Array.isArray(raw)) return out;
        for (const v of raw) {
            const id = Number(v);
            if (!Number.isFinite(id) || id < 0 || !Number.isInteger(id) || seen.has(id)) continue;
            seen.add(id);
            out.push(id);
        }
        return out;
    }

    function normalizeItemOrder(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        return {
            items: normalizeOrderList(src.items),
            weapons: normalizeOrderList(src.weapons),
            armors: normalizeOrderList(src.armors)
        };
    }

    function resetItemOrder() {
        itemOrder = { items: [], weapons: [], armors: [] };
        itemMenu = -1;
        itemMove = null;
    }

    function quickSlotConfig(slot) {
        const arr = system && Array.isArray(system.btnsc) ? system.btnsc : [];
        const cfg = arr[slot];
        return cfg && typeof cfg === 'object' ? cfg : null;
    }

    function quickSlotKey(slot) {
        return slot === 0 ? 'B' : 'Y'; // 方块键 / 三角键
    }

    /** 某个快捷槽当前绑定的物品（btnsc type=2 且 id 有效、持有数 >0） */
    function quickSlotItem(slot) {
        const cfg = quickSlotConfig(slot);
        if (!cfg || Number(cfg.type) !== 2) return null;
        const id = Number(cfg.id);
        if (!Number.isFinite(id) || id < 0) return null;
        const item = inventoryList(0).find((g) => Number(g.id) === id) || null;
        if (!item) return null;
        const inv = getInventory();
        const count = Array.isArray(inv.items) && inv.items[id] ? Number(inv.items[id]) : 0;
        if (count <= 0) return null;
        return item;
    }

    /**
     * 列表分页网格度量：每页 = 每列行数 × 列数（物品页与商店都是两列布局）。
     */
    function gridMetrics(layout, key, rows) {
        const g = layout && layout[key] ? layout[key] : null;
        const perCol = Math.max(1, Math.floor(((g ? g.list.h : 0) - (g ? g.rowTop : 0)) / (g ? g.rowPitch : 1)));
        const cols = Math.max(1, g && g.cols ? g.cols : 2);
        const perPage = Math.max(1, perCol * cols);
        const pages = Math.max(1, Math.ceil((rows ? rows.length : 0) / perPage));
        return { perCol, cols, perPage, pages };
    }

    function pageOf(index, metrics) {
        return Math.max(0, Math.min(metrics.pages - 1, Math.floor(Math.max(0, index) / metrics.perPage)));
    }

    function clampItemSelection(layout) {
        const rows = getItemRows();
        if (itemsIndex >= rows.length) itemsIndex = Math.max(0, rows.length - 1);
        if (itemsIndex < 0) itemsIndex = 0;
        return rows;
    }

    // ==================== 商店（ShopModel） ====================

    function shopTabs() {
        return [
            { action: 'items', label: nlist(5, '物品') },
            { action: 'weapon', label: nlist(6, '武器') },
            { action: 'armor', label: nlist(7, '防具') }
        ];
    }

    function shopActions() {
        const buy = { action: 'buy', label: nlist(24, '购买') };
        const sell = { action: 'sell', label: nlist(25, '出售') };
        if (shopSele === 1) return [buy];
        if (shopSele === 2) return [sell];
        return [buy, sell];
    }

    /** 把 ShopModel.stuffs 解析成统一货架行；容忍 para:[type,id,price] 或 {type,id,price} 平铺写法 */
    function parseShopGoods(cmd) {
        const raw = cmd && Array.isArray(cmd.stuffs) ? cmd.stuffs : [];
        const rows = [];
        for (const entry of raw) {
            if (!entry) continue;
            let p = entry.para;
            if (!Array.isArray(p)) p = [entry.type, entry.id, entry.price];
            const tab = Number(p[0]) | 0;
            const id = Number(p[1]) | 0;
            const rawPrice = p[2];
            let price = (rawPrice == null || rawPrice === '') ? -1 : Number(rawPrice);
            if (!Number.isFinite(price)) price = -1;
            if (tab < 0 || tab > 2 || id < 0) continue;
            rows.push({ tab, id, price: Math.trunc(price) });
        }
        return rows;
    }

    function shopKind(tab) {
        return tab === 1 ? 'weapon' : (tab === 2 ? 'armor' : 'item');
    }

    function shopData(tab, id) {
        const list = inventoryList(tab);
        const hit = list[id];
        if (hit) return hit;
        return list.find((g) => g && Number(g.id) === Number(id)) || null;
    }

    function shopOriginalPrice(data) {
        const p = Number(data && data.prince);
        return Number.isFinite(p) && p > 0 ? Math.trunc(p) : 0;
    }

    /** 购买单价：正数=自定义价，-1=商品原价（prince），0 或原价<=0=非卖品 */
    function shopBuyPrice(price, data) {
        const p = Number(price);
        if (p > 0) return Math.trunc(p);
        if (p === -1) return shopOriginalPrice(data);
        return 0;
    }

    /** 出售单价：货架同商品正价优先；未在货架或 -1 用原价；货架价 0 为非卖品 */
    function shopSellPrice(tab, id, data) {
        const entry = shopStuffs.find((s) => s.tab === tab && s.id === id);
        if (entry) {
            if (entry.price === 0) return 0;
            if (entry.price > 0) return entry.price;
        }
        return shopOriginalPrice(data);
    }

    /**
     * 商店列表行。
     * 购买：来自货架商品（含非卖品行，price 为 0 表示不可买）；
     * 出售：来自玩家库存中持有数 >0 的条目（price 为 0 表示不可卖）。
     * 行字段：kind/tab/id/name/icon/count/describe/data/price。
     */
    function getShopRows(tab, action) {
        const t = tab === undefined ? shopTab : tab;
        const a = action === undefined ? shopAction : action;
        const rows = [];
        if (a === 1) {
            for (const r of getItemRows(t)) {
                rows.push({
                    kind: r.kind, tab: t, id: r.id, name: r.name, icon: r.icon,
                    count: r.count, describe: r.describe || '', data: r.data,
                    price: shopSellPrice(t, r.id, r.data)
                });
            }
            return rows;
        }
        // 购买列表：参考图里商店把所有分类的商品排在同一列表里（上方列表混排 武器/防具），
        // 分类页签只在出售自己的物品时筛选库存。
        for (const s of shopStuffs) {
            const data = shopData(s.tab, s.id);
            if (!data) continue;
            const counts = inventoryCounts(s.tab);
            const count = Math.max(0, Math.trunc(Number(counts[s.id]) || 0));
            rows.push({
                kind: shopKind(s.tab), tab: s.tab, id: s.id, name: data.name || '',
                icon: Number(data.icon), count,
                describe: data.describe || '', data,
                price: shopBuyPrice(s.price, data)
            });
        }
        return rows;
    }

    function clampShopSelection(layout) {
        const rows = getShopRows();
        if (!rows.length) {
            shopIndex = 0;
            return rows;
        }
        if (shopIndex >= rows.length) shopIndex = rows.length - 1;
        if (shopIndex < 0) shopIndex = 0;
        return rows;
    }

    function selectedShopRow() {
        const rows = getShopRows();
        if (!rows.length) return null;
        const i = Math.max(0, Math.min(shopIndex, rows.length - 1));
        return rows[i];
    }

    /** 商店金钱按用户口径 = 变量 0；兼容未提供 getVar 的旧桩/环境时退回库存 money */
    function shopMoney() {
        if (window.SeInterpreter && typeof SeInterpreter.getVar === 'function') {
            const v = Number(SeInterpreter.getVar(0));
            if (Number.isFinite(v)) return Math.max(0, Math.trunc(v));
        }
        return Math.max(0, Math.trunc(Number(getInventory().money) || 0));
    }

    function setShopMoney(v) {
        const next = Math.max(0, Math.trunc(Number(v) || 0));
        if (window.SeInterpreter && typeof SeInterpreter.setVar === 'function') {
            SeInterpreter.setVar(0, next);
            return next;
        }
        const inv = getInventory();
        inv.money = next;
        if (window.SeInterpreter && typeof SeInterpreter.setInventory === 'function') {
            SeInterpreter.setInventory(inv);
        }
        return next;
    }

    function shopAdd(kind, id, delta) {
        if (window.SeInterpreter && typeof SeInterpreter.addInventory === 'function') {
            return SeInterpreter.addInventory(kind, id, delta);
        }
        const inv = getInventory();
        const arr = inv[kind];
        if (Array.isArray(arr)) {
            while (arr.length <= id) arr.push(0);
            const before = Math.trunc(Number(arr[id]) || 0);
            arr[id] = before + Math.trunc(Number(delta) || 0);
            if (window.SeInterpreter && typeof SeInterpreter.setInventory === 'function') {
                SeInterpreter.setInventory(inv);
            }
            return arr[id];
        }
        return 0;
    }

    function buyShopRow(row) {
        if (!row) return false;
        if (!(row.price > 0)) {
            setNotice('非卖品');
            return false;
        }
        const money = shopMoney();
        if (money < row.price) {
            setNotice('金钱不足');
            return false;
        }
        setShopMoney(money - row.price);
        shopAdd(inventoryKind(row.tab), row.id, 1);
            setNotice('购买了 {name}', { name: row.name || '' });
        return true;
    }

    function sellShopRow(row) {
        if (!row) return false;
        if (!(row.count > 0)) {
            setNotice('没有可出售的物品');
            return false;
        }
        if (!(row.price > 0)) {
            setNotice('非卖品');
            return false;
        }
        shopAdd(inventoryKind(row.tab), row.id, -1);
        setShopMoney(shopMoney() + row.price);
            setNotice('出售了 {name}，获得 {price}', { name: row.name || '', price: row.price });
        return true;
    }

    /**
     * 运行期打开商店（供 SeInterpreter 的 ShopModel 执行器调用）。
     * 阻塞到玩家按返回键（X）关店，再返回 true。
     */
    async function openShop(cmd) {
        if (!initialized) return false;
        const s = Number(cmd && cmd.sele);
        shopSele = Number.isFinite(s) ? Math.max(0, Math.min(2, Math.trunc(s))) : 0;
        shopStuffs = parseShopGoods(cmd);
        shopTab = 0;
        shopIndex = 0;
        shopAction = shopSele === 2 ? 1 : 0;
        if (shopAction !== 1) shopTab = -1; // 购买列表展示全部商品，不预选分类页签
        enterMode('shop');
        await waitForOverlay();
        return true;
    }

    // ==================== 存档 ====================

    function storage() {
        try {
            return window.localStorage || null;
        } catch (e) {
            return null;
        }
    }

    function slotKey() {
        return 'se-web-editor:saves:' + ((system && system.GameName) || 'game');
    }

    function refreshSlots() {
        const st = storage();
        if (st) {
            try {
                const raw = st.getItem(slotKey());
                if (raw) {
                    const arr = JSON.parse(raw);
                    if (Array.isArray(arr)) {
                        for (let i = 0; i < SLOT_COUNT; i++) slots[i] = arr[i] || null;
                        return;
                    }
                }
            } catch (e) {
                console.warn('[SeRuntimeUI] 存档读取失败:', e && e.message);
            }
        }
        for (let i = 0; i < SLOT_COUNT; i++) slots[i] = memSlots[i] || null;
    }

    function persistSlots() {
        memSlots = slots.slice();
        const st = storage();
        if (!st) return;
        try {
            st.setItem(slotKey(), JSON.stringify(slots));
        } catch (e) {
            console.warn('[SeRuntimeUI] 存档写入失败:', e && e.message);
        }
    }

    function collectSave() {
        const pos = window.SePlayer && SePlayer.getPosition ? SePlayer.getPosition() : { x: 0, y: 0 };
        const state = window.SeInterpreter && SeInterpreter.getState
            ? SeInterpreter.getState()
            : { vars: [], switches: [] };
        return {
            mapId: window.SeMap && SeMap.getMapId ? (Number(SeMap.getMapId()) || 0) : (Number(system && system.StartMapID) || 0),
            x: Number(pos.x) || 0,
            y: Number(pos.y) || 0,
            dir: window.SePlayer && SePlayer.getDirection ? (SePlayer.getDirection() || 'down') : 'down',
            vars: Array.isArray(state.vars) ? state.vars.slice() : [],
            switches: Array.isArray(state.switches) ? state.switches.slice() : [],
            inventory: state.inventory && typeof state.inventory === 'object'
                ? JSON.parse(JSON.stringify(state.inventory))
                : emptyInventory(),
            actor: getActorState(),
            at: Date.now()
        };
    }

    async function loadSlotData(data) {
        if (!data || typeof data !== 'object') return false;
        try {
            if (window.SeCommand && typeof SeCommand.reset === 'function') SeCommand.reset();
            if (window.SeUI && typeof SeUI.clearElements === 'function') SeUI.clearElements();
            if (window.SeAudio && typeof SeAudio.stopAll === 'function') SeAudio.stopAll();
            if (window.SeInterpreter && typeof SeInterpreter.reset === 'function') SeInterpreter.reset();
            if (window.SeInterpreter && typeof SeInterpreter.loadMap === 'function') {
                const ok = await SeInterpreter.loadMap(Number(data.mapId) || 0);
                if (!ok) throw new Error(formatText('地图 {map} 加载失败', { map: data.mapId }));
            }
            if (window.SeInterpreter && typeof SeInterpreter.setState === 'function') {
                SeInterpreter.setState({
                    vars: data.vars,
                    switches: data.switches,
                    inventory: data.inventory && typeof data.inventory === 'object' ? data.inventory : undefined
                });
            }
            if (data.actor && typeof data.actor === 'object') {
                setActorState(data.actor);
                // 旧存档没有 order 字段：不沿用读档前背包里残留的顺序
                if (!data.actor.order) resetItemOrder();
            } else {
                resetActorState();
            }
            if (window.SePlayer && typeof SePlayer.setPosition === 'function') {
                SePlayer.setPosition(Number(data.x) || 0, Number(data.y) || 0, data.dir || 'down');
            }
            if (window.SeCamera) {
                if (typeof SeCamera.setTarget === 'function') SeCamera.setTarget(SePlayer);
                if (typeof SeCamera.setSmoothness === 'function') SeCamera.setSmoothness(0);
                if (typeof SeCamera.reset === 'function') SeCamera.reset();
            }
            inputHidden = false;
            hudHidden = false;
            return true;
        } catch (e) {
            console.error('[SeRuntimeUI] 读档失败', e);
            setNotice('读档失败：{error}', { error: e && e.message ? e.message : String(e) });
            return false;
        }
    }

    function formatDate(ts) {
        if (!ts) return '空';
        const d = new Date(ts);
        const p = (n) => String(n).padStart(2, '0');
        return p(d.getMonth() + 1) + '/' + p(d.getDate()) + '/' + d.getFullYear() +
            ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    }

    // ==================== 模式切换 ====================

    function resolveOverlay() {
        const r = overlayWaiter;
        overlayWaiter = null;
        if (r) r();
    }

    function waitForOverlay() {
        return new Promise((resolve) => {
            if (overlayWaiter) {
                const prev = overlayWaiter;
                overlayWaiter = () => { prev(); resolve(); };
            } else {
                overlayWaiter = resolve;
            }
        });
    }

    function enterMode(m) {
        mode = m;
        cooldown = 2;
        if (m === 'title') titleIndex = 0;
        if (m === 'items') {
            itemMenu = -1;
            itemMove = null;
        }
        if (m === 'game' || m === 'title' || m === 'none') resolveOverlay();
        syncTouchAlpha();
    }

    function setNotice(text, args) {
        notice = { text: String(text || ''), args: args || null, frames: 90 };
    }

    function isWorldBlocked() {
        return mode !== 'game' && mode !== 'none';
    }

    function getMode() {
        return mode;
    }

    function syncTouchAlpha() {
        if (!window.SeTouch) return;
        const hideTouch = inputHidden || mode === 'title' || mode === 'gameover';
        if (typeof SeTouch.setHidden === 'function') SeTouch.setHidden(hideTouch);
        if (typeof SeTouch.setVisualAlpha !== 'function') return;
        let a = 0.5;
        if (mode === 'title' || mode === 'gameover') a = 0;
        else if (mode !== 'game' && mode !== 'none') a = 0.18;
        if (inputHidden) a = 0;
        if (a !== touchAlpha) {
            SeTouch.setVisualAlpha(a);
            touchAlpha = a;
        }
    }

    function setInputHidden(v) {
        inputHidden = !!v;
        syncTouchAlpha();
    }

    function setHudHidden(v) {
        hudHidden = !!v;
    }

    function resetTransientVisibility() {
        inputHidden = false;
        hudHidden = false;
    }

    // ==================== 标题 ====================

    function titleItems() {
        return [
            { action: 'new', label: nlist(0, '开始') },
            { action: 'load', label: nlist(1, '读取') },
            { action: 'quit', label: nlist(2, '退出') }
        ];
    }

    function drawTitle(ctx, layout) {
        ctx.save();
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        const img = layout.title.image;
        if (titleImg && titleImg.width) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(titleImg, img.x, img.y, img.w, img.h);
        } else {
            drawText(ctx, (system && system.GameName) || 'SE', W / 2, H * 0.18,
                72 * layout.scale, '#f2f3fb', 'center', 'top');
        }
        const menu = layout.title.menu;
        // 横屏：bg2 ~20% 叠在标题图上；竖屏：参考图是黑色留白上的实底灰框（≈main）
        if (layout.portrait) drawPanel(ctx, 'main', menu.x, menu.y, menu.w, menu.h);
        else drawPanel(ctx, 'bg2', menu.x, menu.y, menu.w, menu.h, 0.2);
        const items = titleItems();
        for (let i = 0; i < items.length; i++) {
            const y = layout.title.itemTop + i * layout.title.itemSpacing;
            const selected = i === titleIndex;
            drawText(ctx, items[i].label, layout.title.centerX, y, layout.title.fontSize,
                selected ? COLORS.white : COLORS.textDim, 'center', 'top');
        }
        ctx.restore();
    }

    // ==================== HUD ====================

    function drawHud(ctx, layout) {
        if (hudHidden) return;
        const role = getHudRole();
        if (!role) return;
        const data = getRoleStats(role);
        const hud = layout.hud;
        const nameText = formatText('lv.{level} {name}', {
            level: data.level,
            name: translateText(role.name || '')
        });
        drawText(ctx, nameText, hud.name.x, hud.name.y, hud.nameFont, COLORS.text, 'left', 'top', true);

        const hp = hud.hp;
        drawPanel(ctx, 'hpbg1', hp.x, hp.y, hp.w, hp.h);
        if (data.hpMax > 0 && data.hp > 0) {
            const ratio = Math.max(0, Math.min(1, data.hp / data.hpMax));
            ctx.save();
            if (ratio < 1 && typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
                ctx.beginPath();
                ctx.rect(hp.x, hp.y, hp.w * ratio, hp.h);
                ctx.clip();
                drawPanel(ctx, 'hp1', hp.x, hp.y, hp.w, hp.h);
            } else if (ratio < 1) {
                drawPanel(ctx, 'hp1', hp.x, hp.y, hp.w * ratio, hp.h);
            } else {
                drawPanel(ctx, 'hp1', hp.x, hp.y, hp.w, hp.h);
            }
            ctx.restore();
        }
        drawText(ctx, data.hp + '/' + data.hpMax, hp.x + hp.w / 2, hp.y + hp.h / 2,
            hud.hpFont, COLORS.hpText, 'center', 'middle');
    }

    // ==================== 菜单 ====================

    function buildMenuItems() {
        const sw = system && Array.isArray(system.menuSwitch)
            ? system.menuSwitch
            : [true, true, true, false, false, false, false];
        const list = [];
        if (sw[0] !== false) list.push({ action: 'items', label: nlist(8, '背包') });
        if (sw[2] !== false) list.push({ action: 'equip', label: nlist(9, '装备') });
        if (sw[1] !== false) {
            list.push({ action: 'save', label: nlist(10, '存档') });
            list.push({ action: 'load', label: nlist(11, '读档') });
        }
        list.push({ action: 'quit', label: nlist(12, '退出') });
        return list;
    }

    function drawMenu(ctx, layout) {
        drawOverlay(ctx);
        const m = layout.menu;
        drawPanel(ctx, 'bg', m.panel.x, m.panel.y, m.panel.w, m.panel.h);
        const items = buildMenuItems();
        for (let i = 0; i < items.length; i++) {
            const y = m.top + i * m.spacing;
            if (i === menuIndex) {
                drawPanel(ctx, 'select', m.panel.x + m.rowPadX, y - (m.rowH - m.font) / 2,
                    m.panel.w - m.rowPadX * 2, m.rowH);
            }
            drawText(ctx, items[i].label, m.textX, y, m.font,
                i === menuIndex ? COLORS.white : COLORS.text, 'left', 'top');
        }
    }

    // ==================== 退出面板 ====================

    function quitItems() {
        return [
            { action: 'title', label: nlist(22, '返回标题') },
            { action: 'app', label: nlist(23, '退出应用') }
        ];
    }

    function drawQuit(ctx, layout) {
        drawOverlay(ctx);
        const q = layout.quit;
        drawPanel(ctx, 'bg', q.panel.x, q.panel.y, q.panel.w, q.panel.h);
        const items = quitItems();
        for (let i = 0; i < items.length; i++) {
            const rowY = q.rowTop + i * q.spacing;
            if (i === quitIndex) drawPanel(ctx, 'select', q.rowX, rowY, q.rowW, q.rowH);
            drawText(ctx, items[i].label, q.textX, rowY + q.textOffset, q.font,
                i === quitIndex ? COLORS.white : COLORS.text, 'left', 'top');
        }
    }

    // ==================== 存读档 ====================

    function drawSave(ctx, layout) {
        drawOverlay(ctx);
        const sv = layout.save;
        const p = sv.panel;
        drawPanel(ctx, 'bg', p.x, p.y, p.w, p.h);
        drawText(ctx, saveMode === 'save' ? nlist(10, '存档') : nlist(11, '读档'),
            p.x + p.w / 2, sv.titleY, sv.font, COLORS.text, 'center', 'top');
        const base = nlist(31, '文件');
        for (let i = 0; i < SLOT_COUNT; i++) {
            const rowY = sv.rowTop + i * sv.spacing;
            if (i === saveIndex) drawPanel(ctx, 'select', sv.rowX, rowY, sv.rowW, sv.rowH);
            const textY = sv.textTop + i * sv.spacing;
            drawText(ctx, translateText(base) + (i + 1), sv.labelX, textY, sv.font, COLORS.text, 'left', 'top', true);
            const data = slots[i];
            const dateText = formatDate(data && data.at);
            drawText(ctx, dateText, sv.rightX, textY, sv.dateFont,
                data ? COLORS.text : COLORS.textDim, 'right', 'top');
        }
    }

    // ==================== 装备 ====================

    function drawEquip(ctx, layout) {
        drawOverlay(ctx);
        const eq = layout.equip;
        const p = eq.panel;
        const role = getHudRole() || {};
        const data = getRoleStats(role);
        const entries = getEquipEntries(role);

        drawPanel(ctx, 'bg', p.x, p.y, p.w, p.h);
        drawText(ctx, nlist(9, '装备'), p.x + p.w / 2, eq.titleY, eq.font, COLORS.text, 'center', 'top');

        drawPanel(ctx, 'bg2', eq.left.x, eq.left.y, eq.left.w, eq.left.h);
        drawPanel(ctx, 'bg2', eq.right.x, eq.right.y, eq.right.w, eq.right.h);

        // 页签：先画页签，再画列表板压住页签底边（截图里页签下半截没入列表板）
        const tabs = [
            { rect: eq.tabWeapon, label: '武器' },
            { rect: eq.tabArmor, label: '防具' }
        ];
        for (let i = 0; i < tabs.length; i++) {
            const r = tabs[i].rect;
            drawPanel(ctx, i === equipTab ? 'bg2' : 'main', r.x, r.y, r.w, r.h);
            drawText(ctx, tabs[i].label, r.x + r.w / 2, r.y + r.h / 2, eq.smallFont,
                i === equipTab ? COLORS.text : COLORS.textDim, 'center', 'middle');
        }

        drawPanel(ctx, 'bg2', eq.list.x, eq.list.y, eq.list.w, eq.list.h);

        drawText(ctx, role.name || '', eq.nameX, eq.nameY, eq.font, COLORS.text, 'left', 'top');
        for (let i = 0; i < STAT_LABELS.length; i++) {
            const y = eq.statTop + i * eq.statStep;
            drawText(ctx, STAT_LABELS[i], eq.statLabelX, y, eq.font, COLORS.text, 'left', 'top');
            drawText(ctx, data.stats[i], eq.statValueX, y, eq.font, COLORS.text, 'left', 'top');
        }

        for (let i = 0; i < EQUIP_LABELS.length; i++) {
            const y = eq.slotTop + i * eq.slotStep;
            drawText(ctx, EQUIP_LABELS[i], eq.slotLabelX, y, eq.font, COLORS.accent, 'left', 'top');
            const item = entries[i].item;
            if (item && item.name) {
                const drew = drawIcon(ctx, item.icon, eq.slotIconX, y + (eq.font - eq.iconSize) / 2, eq.iconSize);
                drawText(ctx, item.name, eq.slotValueX, y, eq.font, COLORS.text, 'left', 'top');
                if (!drew && Number(item.icon) >= 0) { /* 图标缺失时保留名字 */ }
            } else {
                drawText(ctx, '无', eq.slotValueX, y, eq.font, COLORS.text, 'left', 'top');
            }
        }

    }

    // ==================== 物品（背包） ====================

    function itemTabs() {
        return [
            { action: 'items', label: nlist(5, '物品') },
            { action: 'weapon', label: nlist(6, '武器') },
            { action: 'armor', label: nlist(7, '防具') }
        ];
    }

    /**
     * 背包列表行：按当前页签读取库存持有数，数量 >0 的条目按玩家自定义顺序（itemOrder）列出，
     * 尚未排过序的新条目追加在末尾。
     * 行字段：kind('item'|'weapon'|'armor')、id、name、icon、count、describe、data。
     */
    function getItemRows(tab) {
        const t = tab === undefined ? itemsTab : tab;
        const list = inventoryList(t);
        const counts = inventoryCounts(t);
        const byId = new Map();
        for (let i = 0; i < list.length; i++) {
            const data = list[i];
            if (!data) continue;
            const id = Number(data.id);
            if (!Number.isFinite(id) || id < 0) continue;
            const count = Math.max(0, Math.trunc(Number(counts[id]) || 0));
            if (count <= 0) continue;
            byId.set(id, {
                kind: t === 1 ? 'weapon' : (t === 2 ? 'armor' : 'item'),
                id,
                name: data.name || '',
                icon: Number(data.icon),
                count,
                describe: data.describe || '',
                data
            });
        }
        const kind = inventoryKind(t);
        const seen = new Set();
        const rows = [];
        const order = Array.isArray(itemOrder[kind]) ? itemOrder[kind] : [];
        for (const oid of order) {
            const id = Number(oid);
            const row = byId.get(id);
            if (!row || seen.has(id)) continue;
            seen.add(id);
            rows.push(row);
        }
        for (const [id, row] of byId) {
            if (seen.has(id)) continue;
            rows.push(row);
        }
        itemOrder[kind] = rows.map((r) => r.id);
        return rows;
    }

    function itemActions() {
        const base = [
            { action: 'use', label: nlist(28, '使用') },
            { action: 'move', label: '移动' },
            { action: 'discard', label: '丢弃' }
        ];
        const ui = pluginUI();
        if (ui && typeof ui.filterItemActions === 'function') {
            try {
                const filtered = ui.filterItemActions(base, { mode });
                if (Array.isArray(filtered) && filtered.length) return filtered;
            } catch (e) {
                console.warn('[SeRuntimeUI] 物品操作过滤失败', e && e.message);
            }
        }
        return base;
    }

    /**
     * 职业可穿戴装备列表：careers.json 的 equis 既可能是数组，也可能是单个对象
     * （参考数据里猎人就是单对象）。undefined/null 表示未配置、不做限制；
     * 空数组表示该职业没有任何可穿戴装备。
     */
    function careerEquisList(career) {
        if (!career || career.equis === undefined || career.equis === null) return null;
        const raw = Array.isArray(career.equis) ? career.equis : [career.equis];
        return raw.filter((e) => e && typeof e === 'object');
    }

    function equipAllowed(role, slot, row) {
        if (!role || !row) return false;
        const career = findCareer(role.careerid);
        if (!career) return true;
        const list = careerEquisList(career);
        if (list === null) return true;
        const id = Number(row.id);
        return list.some((e) => Number(e.type) === Number(slot) && Number(e.id) === id);
    }

    function playItemAudio(item) {
        const audio = item && typeof item.audio === 'string' ? item.audio.trim() : '';
        if (!audio) return false;
        if (!window.SeAudio || typeof SeAudio.play !== 'function') return false;
        try {
            SeAudio.play(audio, 2, false);
            return true;
        } catch (e) {
            console.warn('[SeRuntimeUI] 物品音效播放失败:', e && e.message);
            return false;
        }
    }

    function selectedItemRow() {
        const rows = getItemRows();
        if (!rows.length) return null;
        if (itemsIndex >= rows.length) itemsIndex = rows.length - 1;
        if (itemsIndex < 0) itemsIndex = 0;
        return rows[itemsIndex];
    }

    /** 在物品页把当前选中行绑定到某个快捷槽（btnsc[id].id = 物品 id） */
    function bindQuickSlot(slot, row) {
        const cfg = quickSlotConfig(slot);
        if (!cfg || Number(cfg.type) !== 2) return false;
        if (!row || row.kind !== 'item') return false;
        cfg.id = row.id;
        return true;
    }

    /** 最后一件装备被丢弃后，清掉角色身上对应的装备槽 */
    function clearEquipIfGone(kind, id) {
        const role = getHudRole();
        if (!role || !Array.isArray(role.equips)) return;
        const inv = getInventory();
        if (kind === 'weapons') {
            const left = Array.isArray(inv.weapons) ? Number(inv.weapons[id]) || 0 : 0;
            if (left <= 0 && role.equips[0] && Number(role.equips[0].id) === id) role.equips[0].id = -1;
            return;
        }
        if (kind === 'armors') {
            const armor = inventoryList(2).find((a) => Number(a.id) === id) || null;
            const slot = armor ? Number(armor.part) : -1;
            if (!(slot >= 1 && slot <= 4)) return;
            const left = Array.isArray(inv.armors) ? Number(inv.armors[id]) || 0 : 0;
            if (left <= 0 && role.equips[slot] && Number(role.equips[slot].id) === id) role.equips[slot].id = -1;
        }
    }

    /** 丢弃一个（每次减 1）；最后一件丢弃后同步卸下对应装备 */
    function discardItemRow(row) {
        if (!row) return false;
        const count = Math.max(0, Math.trunc(Number(row.count) || 0));
        if (count <= 0) return false;
        const id = Number(row.id);
        const kind = inventoryKindByRow(row.kind);
        if (window.SeInterpreter && typeof SeInterpreter.addInventory === 'function') {
            SeInterpreter.addInventory(kind, id, -1);
        }
        clearEquipIfGone(kind, id);
        clampItemSelection(getLayout());
        setNotice('丢弃了 {name}', { name: row.name || '' });
        return true;
    }

    /** 进入移动模式：保存进入时的顺序与选中位置，X 取消时恢复 */
    function startMoveMode() {
        const rows = getItemRows();
        if (rows.length < 2) {
            setNotice('没有可移动的位置');
            return false;
        }
        const kind = inventoryKind(itemsTab);
        itemMove = {
            kind,
            tab: itemsTab,
            order: itemOrder[kind].slice(),
            index: itemsIndex
        };
        itemMenu = -1;
        return true;
    }

    /** 移动模式下把当前选中项与相邻项交换位置（delta = -1/1） */
    function moveItem(delta) {
        if (!itemMove) return false;
        const rows = getItemRows();
        const order = itemOrder[itemMove.kind];
        if (!Array.isArray(order) || order.length !== rows.length) return false;
        const from = itemsIndex;
        const to = from + delta;
        if (to < 0 || to >= rows.length) return false;
        const tmp = order[from];
        order[from] = order[to];
        order[to] = tmp;
        itemsIndex = to;
        return true;
    }

    function cancelMoveMode() {
        if (!itemMove) return;
        itemOrder[itemMove.kind] = itemMove.order.slice();
        itemsIndex = itemMove.index;
        itemsTab = itemMove.tab;
        itemMove = null;
    }

    /** 装备武器/防具：写入当前角色的 equips 对应槽位（手持 0，防具按 part 1..4） */
    function equipRow(row) {
        const role = getHudRole();
        if (!role || !row) return false;
        const slot = row.kind === 'weapon' ? 0 : Number(row.data && row.data.part);
        if (!(slot >= 0 && slot <= 4)) return false;
        if (!equipAllowed(role, slot, row)) {
        setNotice('该职业无法装备 {name}', { name: row.name || '' });
            return false;
        }
        if (!Array.isArray(role.equips)) role.equips = [];
        while (role.equips.length <= slot) role.equips.push({ id: -1, freeze: 0 });
        const cur = role.equips[slot];
        if (cur && typeof cur === 'object') cur.id = row.id;
        else role.equips[slot] = { id: row.id, freeze: 0 };
        return true;
    }

    /**
     * 使用一个物品行：
     *  - eventid 指向有效公共事件：先处理消耗，再退出背包并触发事件；
     *  - 无事件：按 useup 消耗，留在背包；
     *  - 武器/防具：穿戴到角色对应装备槽。
     */
    function useItemRow(row) {
        if (!row) return false;
        if (row.kind !== 'item') {
            const ok = equipRow(row);
        if (ok) setNotice('已装备 {name}', { name: row.name || '' });
            return ok;
        }
        const item = row.data || {};
        const id = Number(row.id);
        const useup = Number(item.useup) === 1;
        const eventId = Number(item.eventid);
        const hasEvent = Number.isFinite(eventId) && eventId >= 0;
        const consumed = () => {
            if (useup && window.SeInterpreter && typeof SeInterpreter.addInventory === 'function') {
                SeInterpreter.addInventory('items', id, -1);
            }
            clampItemSelection(getLayout());
        };
        // 先结算数值效果（回血 / 成长），再触发公共事件或消耗
        applyItemEffects(item);
        if (hasEvent) {
            const started = window.SeInterpreter && typeof SeInterpreter.triggerCommonEvent === 'function'
                ? SeInterpreter.triggerCommonEvent(eventId)
                : false;
            if (started) {
                consumed();
                playItemAudio(item);
                enterMode('game');
                return true;
            }
        setNotice('事件未能执行：{id}', { id: eventId });
            return true;
        }
        consumed();
        playItemAudio(item);
        return true;
    }

    /** 游戏模式快捷使用：按下 btnsc type=2 对应按键时使用绑定的物品 */
    function quickUseFromSlot(slot) {
        const item = quickSlotItem(slot);
        if (!item) return false;
        const id = Number(item.id);
        const useup = Number(item.useup) === 1;
        const eventId = Number(item.eventid);
        const hasEvent = Number.isFinite(eventId) && eventId >= 0;
        const consumeOne = () => {
            if (useup && window.SeInterpreter && typeof SeInterpreter.addInventory === 'function') {
                SeInterpreter.addInventory('items', id, -1);
            }
        };
        applyItemEffects(item);
        if (hasEvent) {
            const started = window.SeInterpreter && typeof SeInterpreter.triggerCommonEvent === 'function'
                ? SeInterpreter.triggerCommonEvent(eventId)
                : false;
            if (started) { consumeOne(); playItemAudio(item); return true; }
        setNotice('事件未能执行：{id}', { id: eventId });
            return true;
        }
        consumeOne();
        playItemAudio(item);
        return true;
    }

    function drawItemMenu(ctx, layout) {
        const it = layout.items;
        const s = layout.scale || 1;
        const acts = itemActions();
        const w = 360 * s;
        const rowH = 76 * s;
        const padY = 18 * s;
        const h = acts.length * rowH + padY * 2;
        const x = it.list.x + (it.list.w - w) / 2;
        const y = it.list.y + (it.list.h - h) / 2;
        drawPanel(ctx, 'bg', x, y, w, h, 0.98);
        for (let i = 0; i < acts.length; i++) {
            const rowX = x + 12 * s;
            const rowY = y + padY + i * rowH;
            const selected = i === itemMenu;
            if (selected) drawPanel(ctx, 'select', rowX, rowY, w - 24 * s, rowH - 4 * s);
            drawText(ctx, acts[i].label, x + w / 2, rowY + rowH / 2, it.font,
                selected ? (COLORS.useGreen || '#1f8f1f') : COLORS.text, 'center', 'middle');
        }
    }

    function drawMoveHint(ctx, layout) {
        const it = layout.items;
        const s = layout.scale || 1;
        drawText(ctx, '移动模式：↑↓ 调整位置  A 确认  X 取消',
            it.list.x + it.list.w / 2, it.list.y + it.list.h - 24 * s, 32 * s,
            COLORS.accent || '#f59b5e', 'center', 'bottom');
    }

    function drawQuickSlots(ctx, layout) {
        const it = layout.items;
        for (let slot = 0; slot < 2; slot++) {
            const cfg = quickSlotConfig(slot);
            if (!cfg || Number(cfg.type) !== 2) continue;
            const x = slot === 0 ? it.quickX0 : it.quickX1;
            const y = it.quickY;
            const size = it.quickSize;
            const skin = window.SeUI && typeof SeUI.getSkin === 'function' ? SeUI.getSkin() : null;
            const tileName = slot === 0 ? 'btnB' : 'btnY';
            const tile = CFG.UI_TILES[tileName];
            if (skin && tile) {
                ctx.drawImage(skin, tile[0], tile[1], tile[2], tile[3], x, y, size, size);
            } else {
                // 无皮肤兜底：灰圆 + 键位符号
                ctx.save();
                ctx.fillStyle = 'rgba(96,96,96,0.9)';
                ctx.beginPath();
                ctx.arc(x + size / 2, y + size / 2, size / 2.2, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                drawText(ctx, slot === 0 ? '□' : '△', x + size / 2, y + size / 2, size * 0.5,
                    slot === 0 ? COLORS.accent : '#3fb5c9', 'center', 'middle');
            }
            const item = quickSlotItem(slot);
            if (item) {
                const iconSize = it.quickIconSize;
                const ix = x + (size - iconSize) / 2;
                const iy = y + (size - iconSize) / 2;
                ctx.save();
                ctx.globalAlpha *= 0.3; // 参考图里物品图标约 30% 透明叠在按键上
                drawIcon(ctx, item.icon, ix, iy, iconSize);
                ctx.restore();
            }
        }
    }

    function drawItems(ctx, layout) {
        drawOverlay(ctx);
        const it = layout.items;
        const p = it.panel;
        drawPanel(ctx, 'bg', p.x, p.y, p.w, p.h);
        const tabs = itemTabs();
        const rects = [it.tabItems, it.tabWeapon, it.tabArmor];
        for (let i = 0; i < tabs.length; i++) {
            const r = rects[i];
            const selected = i === itemsTab;
            // 参考图：选中页签是更深的 select 色且文字变暗，未选中为 bg2 亮底
            drawPanel(ctx, selected ? 'select' : 'bg2', r.x, r.y, r.w, r.h);
            drawText(ctx, tabs[i].label, r.x + r.w / 2, r.y + r.h / 2, it.tabFont,
                selected ? (COLORS.tabSelectedText || '#666666') : COLORS.text, 'center', 'middle');
        }
        drawPanel(ctx, 'bg2', it.list.x, it.list.y, it.list.w, it.list.h);
        const rows = clampItemSelection(layout);
        // 两列 + 翻页：按“先左列从上到下，再右列从上到下”的顺序排满一页，
        // 选中项跨过页边界时自动换页（没有滚动条）。
        const metrics = gridMetrics(layout, 'items', rows);
        const start = pageOf(itemsIndex, metrics) * metrics.perPage;
        const colW = it.list.w / metrics.cols;
        for (let local = 0; local < metrics.perPage; local++) {
            const idx = start + local;
            if (idx >= rows.length) break;
            const row = rows[idx];
            const col = Math.floor(local / metrics.perCol);
            const rowInCol = local % metrics.perCol;
            const x = it.list.x + col * colW;
            const y = it.list.y + it.rowTop + rowInCol * it.rowPitch;
            const selected = idx === itemsIndex;
            if (selected) {
                drawPanel(ctx, 'select', x, y, it.rowW, it.rowH);
            }
            if (row.icon > 0) {
                drawIcon(ctx, row.icon, x + it.rowIconX, y + it.rowIconY, it.iconSize);
            }
            drawText(ctx, row.name || '', x + it.rowNameX, y + it.rowH / 2,
                it.font, COLORS.text, 'left', 'middle');
            if (selected) {
                drawText(ctx, nlist(28, '使用'), x + it.useX, y + it.rowH / 2,
                    it.font, COLORS.useGreen || '#1f8f1f', 'center', 'middle');
            } else {
                drawText(ctx, String(row.count), x + it.countX, y + it.rowH / 2,
                    it.font, COLORS.text, 'right', 'middle');
            }
        }
        // 面板外右侧：持有数 / 选中武器防具的描述
        const sel = rows.length ? rows[Math.min(itemsIndex, rows.length - 1)] : null;
        if (sel) {
            drawText(ctx, translateText(nlist(29, '持有')) + sel.count, it.sideX, it.holdY, it.font,
                COLORS.text, 'right', 'top', true);
            if ((itemsTab === 1 || itemsTab === 2) && sel.describe) {
                drawText(ctx, sel.describe, it.sideX, it.descY, it.font, COLORS.text, 'right', 'top');
            }
        }
        // 只在物品页显示快捷使用槽（btnsc type=2 绑定了使用物品功能的按钮）
        if (itemsTab === 0) drawQuickSlots(ctx, layout);
        if (itemMove) drawMoveHint(ctx, layout);
        if (itemMenu >= 0) drawItemMenu(ctx, layout);
    }

    // ==================== 商店绘制 ====================

    function drawShop(ctx, layout) {
        drawOverlay(ctx);
        const sh = layout.shop;
        const p = sh.panel;
        drawPanel(ctx, 'bg', p.x, p.y, p.w, p.h);

        // 顶部标题（居中） + 右上金钱（变量 0）
        drawText(ctx, nlist(3, '商店'), p.x + p.w / 2, sh.titleY, sh.font, COLORS.text, 'center', 'top');
        drawText(ctx, String(shopMoney()) + translateText(nlist(4, '币')), sh.moneyX, sh.moneyY, sh.font,
            COLORS.accent || '#f59b5e', 'right', 'top', true);

        // 两面板之间的分类页签：购买列表展示全部商品（所有页签无选中态），
        // 出售时只列当前分类背包物品并高亮选中的页签。
        const tabs = shopTabs();
        const tabRects = [sh.tabItems, sh.tabWeapon, sh.tabArmor];
        for (let i = 0; i < tabs.length; i++) {
            const r = tabRects[i];
            const selected = shopAction === 1 && i === shopTab;
            drawPanel(ctx, selected ? 'select' : 'bg2', r.x, r.y, r.w, r.h);
            drawText(ctx, tabs[i].label, r.x + r.w / 2, r.y + r.h / 2, sh.tabFont,
                selected ? (COLORS.tabSelectedText || '#666666') : COLORS.text, 'center', 'middle');
        }

        // 上方面板：商品列表（两列 + 翻页）
        drawPanel(ctx, 'bg2', sh.list.x, sh.list.y, sh.list.w, sh.list.h);
        const rows = clampShopSelection(layout);
        const metrics = gridMetrics(layout, 'shop', rows);
        const start = pageOf(shopIndex, metrics) * metrics.perPage;
        const colW = sh.list.w / metrics.cols;
        const money = shopMoney();
        for (let local = 0; local < metrics.perPage; local++) {
            const idx = start + local;
            if (idx >= rows.length) break;
            const row = rows[idx];
            const col = Math.floor(local / metrics.perCol);
            const rowInCol = local % metrics.perCol;
            const x = sh.list.x + col * colW;
            const y = sh.list.y + sh.rowTop + rowInCol * sh.rowPitch;
            const selected = idx === shopIndex;
            if (selected) drawPanel(ctx, 'select', x, y, sh.rowW, sh.rowH);
            if (row.icon > 0) {
                drawIcon(ctx, row.icon, x + sh.rowIconX, y + sh.rowIconY, sh.iconSize);
            }
            drawText(ctx, row.name || '', x + sh.rowNameX, y + sh.rowH / 2,
                sh.font, COLORS.text, 'left', 'middle');
            if (selected) {
                // 参考图：选中行不显示价格，改为绿色动作文字（购买/出售）
                const actionLabel = shopAction === 1 ? nlist(25, '出售') : nlist(24, '购买');
                drawText(ctx, actionLabel, x + sh.useX, y + sh.rowH / 2,
                    sh.font, COLORS.useGreen || '#1f8f1f', 'center', 'middle');
            } else {
                const priceText = row.price > 0 ? String(row.price) : '—';
                // 买得起的商品价格用黄色提示（参考图里 1 为黄色、444/21 为白色）
                const priceColor = row.price > 0 && row.price <= money
                    ? (COLORS.price || '#ffcc00') : COLORS.text;
                drawText(ctx, priceText, x + sh.countX, y + sh.rowH / 2,
                    sh.font, priceColor, 'right', 'middle');
            }
        }

        // 下方面板：选中商品的描述
        drawPanel(ctx, 'bg2', sh.desc.x, sh.desc.y, sh.desc.w, sh.desc.h);
        const sel = rows.length ? rows[Math.max(0, Math.min(shopIndex, rows.length - 1))] : null;
        if (sel) {
            if (sel.describe) {
                drawText(ctx, sel.describe, sh.desc.x + sh.descPadX, sh.desc.y + sh.descPadY,
                    sh.font, COLORS.text, 'left', 'top');
            }
            // 面板外右侧：单价 / 出售时的持有数
            drawText(ctx, sel.price > 0 ? translateText(nlist(30, '单价')) + sel.price : translateText('非卖品'),
                sh.sideX, sh.priceY, sh.font, COLORS.text, 'right', 'top', true);
            if (shopAction === 1) {
                drawText(ctx, translateText(nlist(29, '持有')) + sel.count, sh.sideX, sh.holdY, sh.font,
                    COLORS.text, 'right', 'top', true);
            }
        } else {
            const emptyText = shopAction === 1 ? '没有可出售的物品' : '没有商品';
            drawText(ctx, emptyText, sh.list.x + sh.list.w / 2, sh.list.y + sh.list.h / 2,
                sh.font, COLORS.text, 'center', 'middle');
        }
    }

    // ==================== 结束画面 ====================

    function drawGameOver(ctx) {
        ctx.save();
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        if (gameoverImg && gameoverImg.width) {
            const s = Math.min(W / gameoverImg.width, H / gameoverImg.height);
            const dw = gameoverImg.width * s;
            const dh = gameoverImg.height * s;
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(gameoverImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
        } else {
            drawText(ctx, '游戏结束', W / 2, H / 2, 56, COLORS.white, 'center', 'middle');
        }
        ctx.restore();
    }

    // ==================== 顶层绘制 ====================

    function drawUnder(ctx) {
        ctxRef = ctx;
        if (!initialized || mode === 'none') return;
        const layout = getLayout();
        if (!layout) return;
        const ui = pluginUI();
        const custom = !!(ui && typeof ui.shouldSkipDefaultRender === 'function' && ui.shouldSkipDefaultRender());
        if (custom && typeof ui.renderPackage === 'function') {
            // PLUGIN API：活动 UI 包接管默认渲染
            try { ui.renderPackage(ctx, 'under', getViewState()); } catch (e) { console.warn('[SeRuntimeUI] UI 包渲染失败', e && e.message); }
        } else {
            if (mode === 'title') drawTitle(ctx, layout);
            else if (mode === 'gameover') drawGameOver(ctx);
            else if (mode === 'game') drawHud(ctx, layout);
            else if (mode === 'menu') drawMenu(ctx, layout);
            else if (mode === 'quit') drawQuit(ctx, layout);
            else if (mode === 'save' || mode === 'load') drawSave(ctx, layout);
            else if (mode === 'equip') drawEquip(ctx, layout);
            else if (mode === 'items') drawItems(ctx, layout);
            else if (mode === 'shop') drawShop(ctx, layout);
        }
        if (ui && typeof ui.drawWidgets === 'function') {
            try { ui.drawWidgets(ctx, 'under', getViewState()); } catch (e) { console.warn('[SeRuntimeUI] under 组件渲染失败', e && e.message); }
        }
    }

    function drawOver(ctx) {
        if (!ctx || !initialized || mode === 'none') return;
        const ui = pluginUI();
        const custom = !!(ui && typeof ui.shouldSkipDefaultRender === 'function' && ui.shouldSkipDefaultRender());
        if (custom && typeof ui.renderPackage === 'function') {
            try { ui.renderPackage(ctx, 'over', getViewState()); } catch (e) { console.warn('[SeRuntimeUI] UI 包渲染失败', e && e.message); }
        } else if (notice.frames > 0 && notice.text) {
            const layout = getLayout();
            const scale = layout ? layout.scale : 1;
            const size = 38 * scale;
            const text = formatText(notice.text, notice.args);
            const tw = measure(ctx, text, size);
            const w = Math.max(330 * scale, tw + 80 * scale);
            const h = 100 * scale;
            const x = (W - w) / 2;
            const y = H * 0.08;
            drawPanel(ctx, 'box', x, y, w, h);
            drawText(ctx, text, W / 2, y + h / 2, size, COLORS.white, 'center', 'middle');
        }
        if (ui && typeof ui.drawWidgets === 'function') {
            try { ui.drawWidgets(ctx, 'over', getViewState()); } catch (e) { console.warn('[SeRuntimeUI] over 组件渲染失败', e && e.message); }
        }
    }

    // ==================== 输入 ====================

    function pressed(k) {
        const input = window.SeInput;
        if (!input) return false;
        const s = String(k);
        return input.isPressed(s) || input.isPressed(s.toUpperCase()) || input.isPressed(s.toLowerCase());
    }

    function consume(k) {
        const input = window.SeInput;
        if (!input || typeof input.consume !== 'function') return;
        const s = String(k);
        input.consume(s);
        if (s.toUpperCase() !== s) input.consume(s.toUpperCase());
        if (s.toLowerCase() !== s) input.consume(s.toLowerCase());
    }

    // 返回键：红叉（X 键 / 触控 X）；方块键留给快捷使用物品
    function backPressed() {
        return pressed('X');
    }

    function consumeBack() {
        consume('X');
    }

    async function startNewGame() {
        try {
            resetActorState();
            resetTransientVisibility();
            if (typeof opts.onResetGame === 'function') await opts.onResetGame();
            enterMode('game');
        } catch (e) {
            console.error('[SeRuntimeUI] 开始新游戏失败', e);
        setNotice('开始失败：{error}', { error: e && e.message ? e.message : String(e) });
        }
    }

    async function returnToTitle() {
        try {
            resetActorState();
            resetTransientVisibility();
            if (typeof opts.onResetGame === 'function') await opts.onResetGame();
            else if (typeof opts.onReturnTitle === 'function') { opts.onReturnTitle(); return; }
            enterMode('title');
        } catch (e) {
            console.error('[SeRuntimeUI] 返回标题失败', e);
        setNotice('返回标题失败：{error}', { error: e && e.message ? e.message : String(e) });
        }
    }

    function quitApp() {
        if (typeof opts.onExit === 'function') {
            opts.onExit();
            return;
        }
        try {
            if (typeof window.close === 'function') window.close();
        } catch (e) { /* ignore */ }
        setNotice('请关闭浏览器标签页');
    }

    function openMenu() {
        const items = buildMenuItems();
        if (!items.length) return;
        menuIndex = 0;
        enterMode('menu');
    }

    function updateGameOver() {
        if (gameoverTimer > 0) gameoverTimer--;
        if (pressed('A') || backPressed() || gameoverTimer <= 0) {
            consume('A');
            consumeBack();
            leaveGameToTitle();
        }
    }

    /** 系统操作 0/1 用：有标题就回标题，无标题（opts.showTitle=false）重置回初始位置 */
    function leaveGameToTitle() {
        if (opts.showTitle === false) return startNewGame();
        return returnToTitle();
    }

    function gameOver() {
        gameoverTimer = 180;
        enterMode('gameover');
        return waitForOverlay();
    }

    /**
     * 系统操作（SysEveModel.operate 0–11）
     * 打开面板类（菜单/存读档/物品/装备/结束画面）会等到面板关闭再返回，
     * 调用方（SeInterpreter）据此阻塞事件；返回 false 表示未知操作。
     */
    async function systemOperate(op) {
        if (!initialized) return false;
        op = Number(op) | 0;
        switch (op) {
            case 0:
                await gameOver();
                return true;
            case 1:
                await leaveGameToTitle();
                return true;
            case 2:
                openMenu();
                await waitForOverlay();
                return true;
            case 3:
                saveMode = 'save';
                saveBack = 'game';
                refreshSlots();
                saveIndex = 0;
                enterMode('save');
                await waitForOverlay();
                return true;
            case 4:
                setInputHidden(true);
                return true;
            case 5:
                setInputHidden(false);
                return true;
            case 6:
                setHudHidden(true);
                return true;
            case 7:
                setHudHidden(false);
                return true;
            case 8:
                quitApp();
                return true;
            case 9:
                saveMode = 'load';
                saveBack = 'game';
                refreshSlots();
                saveIndex = 0;
                enterMode('load');
                await waitForOverlay();
                return true;
            case 10:
                itemsTab = 0;
                itemsIndex = 0;
                detailBack = 'game';
                enterMode('items');
                await waitForOverlay();
                return true;
            case 11:
                equipTab = 0;
                detailBack = 'game';
                enterMode('equip');
                await waitForOverlay();
                return true;
            default:
                return false;
        }
    }

    function updateTitle() {
        const items = titleItems();
        if (pressed('up')) {
            consume('up');
            titleIndex = (titleIndex + items.length - 1) % items.length;
        } else if (pressed('down')) {
            consume('down');
            titleIndex = (titleIndex + 1) % items.length;
        } else if (pressed('A')) {
            consume('A');
            const action = items[titleIndex].action;
            if (action === 'new') startNewGame();
            else if (action === 'load') { saveMode = 'load'; saveBack = 'title'; refreshSlots(); saveIndex = 0; enterMode('load'); }
            else quitApp();
        }
    }

    function updateMenu() {
        const items = buildMenuItems();
        if (pressed('up')) {
            consume('up');
            menuIndex = (menuIndex + items.length - 1) % items.length;
        } else if (pressed('down')) {
            consume('down');
            menuIndex = (menuIndex + 1) % items.length;
        } else if (backPressed()) {
            consumeBack();
            enterMode('game');
        } else if (pressed('A')) {
            consume('A');
            const action = items[menuIndex].action;
            if (action === 'items') { itemsTab = 0; itemsIndex = 0; detailBack = 'menu'; enterMode('items'); }
            else if (action === 'equip') { equipTab = 0; detailBack = 'menu'; enterMode('equip'); }
            else if (action === 'save' || action === 'load') {
                saveMode = action; saveBack = 'menu'; refreshSlots(); saveIndex = 0; enterMode(action);
            } else if (action === 'quit') { quitIndex = 0; enterMode('quit'); }
        }
    }

    function updateQuit() {
        const items = quitItems();
        if (pressed('up')) {
            consume('up');
            quitIndex = (quitIndex + items.length - 1) % items.length;
        } else if (pressed('down')) {
            consume('down');
            quitIndex = (quitIndex + 1) % items.length;
        } else if (backPressed()) {
            consumeBack();
            enterMode('menu');
        } else if (pressed('A')) {
            consume('A');
            const action = items[quitIndex].action;
            if (action === 'title') returnToTitle();
            else quitApp();
        }
    }

    async function updateSaveLoad() {
        if (pressed('up')) {
            consume('up');
            saveIndex = (saveIndex + SLOT_COUNT - 1) % SLOT_COUNT;
        } else if (pressed('down')) {
            consume('down');
            saveIndex = (saveIndex + 1) % SLOT_COUNT;
        } else if (backPressed()) {
            consumeBack();
            enterMode(saveBack === 'title' ? 'title' : (saveBack === 'game' ? 'game' : 'menu'));
        } else if (pressed('A')) {
            consume('A');
            if (saveMode === 'save') {
                slots[saveIndex] = collectSave();
                persistSlots();
                refreshSlots();
                setNotice('已存档');
            } else {
                const data = slots[saveIndex];
                if (!data) { setNotice('空存档'); return; }
                const ok = await loadSlotData(data);
                if (ok) enterMode('game');
            }
        }
    }

    function updateEquip() {
        if (pressed('left') || pressed('A')) {
            consume('left');
            if (pressed('A')) consume('A');
            equipTab = 0;
        } else if (pressed('right')) {
            consume('right');
            equipTab = 1;
        } else if (pressed('up') || pressed('down')) {
            consume('up');
            consume('down');
            equipTab = equipTab === 0 ? 1 : 0;
        } else if (backPressed()) {
            consumeBack();
            enterMode(detailBack === 'game' ? 'game' : 'menu');
        }
    }

    function updateItems() {
        const layout = getLayout();
        const rows = layout ? clampItemSelection(layout) : getItemRows();
        // 移动模式：上下交换位置，A 确认，X 取消并恢复进入前的顺序
        if (itemMove) {
            if (pressed('up')) {
                consume('up');
                moveItem(-1);
            } else if (pressed('down')) {
                consume('down');
                moveItem(1);
            } else if (pressed('A')) {
                consume('A');
                itemMove = null;
                setNotice('已移动');
            } else if (backPressed()) {
                consumeBack();
                cancelMoveMode();
            }
            return;
        }
        // 操作菜单：使用 / 移动 / 丢弃
        if (itemMenu >= 0) {
            const acts = itemActions();
            if (pressed('up')) {
                consume('up');
                itemMenu = (itemMenu + acts.length - 1) % acts.length;
            } else if (pressed('down')) {
                consume('down');
                itemMenu = (itemMenu + 1) % acts.length;
            } else if (backPressed()) {
                consumeBack();
                itemMenu = -1;
            } else if (pressed('A')) {
                consume('A');
                const act = acts[Math.max(0, Math.min(itemMenu, acts.length - 1))];
                const row = selectedItemRow();
                itemMenu = -1;
                if (row) {
                    if (act.action === 'use') useItemRow(row);
                    else if (act.action === 'move') startMoveMode();
                    else if (act.action === 'discard') discardItemRow(row);
                }
            }
            return;
        }
        // 物理方块键 / 三角键（btnsc 绑定了使用物品功能）：把当前选中物品绑到该键
        if (itemsTab === 0 && rows.length > 0) {
            for (let slot = 0; slot < 2; slot++) {
                const cfg = quickSlotConfig(slot);
                if (!cfg || Number(cfg.type) !== 2) continue;
                const key = quickSlotKey(slot);
                if (pressed(key)) {
                    consume(key);
                    const row = rows[Math.min(itemsIndex, rows.length - 1)];
        if (bindQuickSlot(slot, row)) setNotice('已绑定 {name} 到快捷键', { name: row.name || '' });
                    return;
                }
            }
        }
        if (pressed('left')) {
            consume('left');
            itemsTab = (itemsTab + 2) % 3;
            itemsIndex = 0;
            itemMenu = -1;
        } else if (pressed('right')) {
            consume('right');
            itemsTab = (itemsTab + 1) % 3;
            itemsIndex = 0;
            itemMenu = -1;
        } else if (pressed('up')) {
            consume('up');
            if (rows.length) itemsIndex = (itemsIndex + rows.length - 1) % rows.length;
        } else if (pressed('down')) {
            consume('down');
            if (rows.length) itemsIndex = (itemsIndex + 1) % rows.length;
        } else if (backPressed()) {
            consumeBack();
            enterMode(detailBack === 'game' ? 'game' : 'menu');
        } else if (pressed('A')) {
            consume('A');
            const row = selectedItemRow();
            if (row) {
                const acts = itemActions();
                if (acts.length === 1) {
                    // 插件把操作过滤到只剩一个时直接执行，不再要求二次确认
                    const only = acts[0];
                    if (only.action === 'use') useItemRow(row);
                    else if (only.action === 'move') startMoveMode();
                    else if (only.action === 'discard') discardItemRow(row);
                } else {
                    itemMenu = 0;
                }
            }
        }
    }

    function updateShop() {
        const layout = getLayout();
        const rows = layout ? clampShopSelection(layout) : getShopRows();
        const acts = shopActions();
        // 买卖模式（sele=0）下，方块键 B / 三角键 Y 切换购买/出售
        if (acts.length > 1 && (pressed('B') || pressed('Y'))) {
            consume('B');
            consume('Y');
            shopAction = shopAction === 0 ? 1 : 0;
            shopTab = shopAction === 1 ? 0 : -1;
            shopIndex = 0;
            return;
        }
        if (pressed('left')) {
            consume('left');
            // 购买列表不按分类筛选；只有出售列表用左右键切换 物品/武器/防具
            if (shopAction === 1) {
                shopTab = (shopTab + 2) % 3;
                shopIndex = 0;
            }
        } else if (pressed('right')) {
            consume('right');
            if (shopAction === 1) {
                shopTab = (shopTab + 1) % 3;
                shopIndex = 0;
            }
        } else if (pressed('up')) {
            consume('up');
            if (rows.length) shopIndex = (shopIndex + rows.length - 1) % rows.length;
        } else if (pressed('down')) {
            consume('down');
            if (rows.length) shopIndex = (shopIndex + 1) % rows.length;
        } else if (backPressed()) {
            consumeBack();
            enterMode('game');
        } else if (pressed('A')) {
            consume('A');
            const row = selectedShopRow();
            if (row) {
                if (shopAction === 1) sellShopRow(row);
                else buyShopRow(row);
                if (layout) clampShopSelection(layout);
            }
        }
        if (layout) clampShopSelection(layout);
    }

    function update() {
        if (!initialized) return;
        if (notice.frames > 0) notice.frames--;
        syncTouchAlpha();
        publishViewState();

        if (cooldown > 0) {
            cooldown--;
            return;
        }

        if (mode === 'title') { updateTitle(); return; }
        if (mode === 'gameover') { updateGameOver(); return; }
        if (mode === 'menu') { updateMenu(); return; }
        if (mode === 'quit') { updateQuit(); return; }
        if (mode === 'save' || mode === 'load') { updateSaveLoad(); return; }
        if (mode === 'equip') { updateEquip(); return; }
        if (mode === 'items') { updateItems(); return; }
        if (mode === 'shop') { updateShop(); return; }

        if (mode === 'game') {
            const busy = (window.SeCommand && typeof SeCommand.isRunning === 'function' && SeCommand.isRunning()) ||
                (window.SeUI && typeof SeUI.hasElements === 'function' && SeUI.hasElements());
            if (!busy && pressed('X')) {
                consume('X');
                openMenu();
                return;
            }
            if (!busy) {
                // 快捷使用物品：方块 / 三角键绑定的物品
                for (let slot = 0; slot < 2; slot++) {
                    const cfg = quickSlotConfig(slot);
                    if (!cfg || Number(cfg.type) !== 2) continue;
                    const key = quickSlotKey(slot);
                    if (pressed(key)) {
                        consume(key);
                        quickUseFromSlot(slot);
                        return;
                    }
                }
            }
        }
    }

    // ==================== 初始化 / 清理 ====================

    async function loadJSONSafe(path) {
        if (!window.SeLoader || typeof SeLoader.loadJSON !== 'function') return null;
        try {
            return await SeLoader.loadJSON(path);
        } catch (e) {
            console.warn('[SeRuntimeUI] 读取失败 ' + path + ':', e && e.message);
            return null;
        }
    }

    async function loadImageSafe(path) {
        if (!window.SeLoader || typeof SeLoader.loadImage !== 'function') return null;
        try {
            return await SeLoader.loadImage(path);
        } catch (e) {
            console.warn('[SeRuntimeUI] 图片缺失 ' + path + ':', e && e.message);
            return null;
        }
    }

    async function init(options) {
        opts = options || {};
        system = opts.system || null;
        if (window.SeLanguage && typeof SeLanguage.setSystem === 'function') {
            try { SeLanguage.setSystem(system); } catch (e) { /* ignore */ }
        }
        roleList = Array.isArray(opts.roleList) ? opts.roleList : [];
        titleImg = null;
        iconImg = null;
        gameoverImg = null;
        notice = { text: '', args: null, frames: 0 };
        touchAlpha = -1;
        titleIndex = 0;
        menuIndex = 0;
        quitIndex = 0;
        saveIndex = 0;
        saveBack = 'menu';
        detailBack = 'menu';
        equipTab = 0;
        itemsTab = 0;
        itemsIndex = 0;
        shopTab = 0;
        shopSele = 0;
        shopAction = 0;
        shopStuffs = [];
        shopIndex = 0;
        inputHidden = false;
        hudHidden = false;
        gameoverTimer = 0;
        overlayWaiter = null;
        ctxRef = null;
        resetActorState();

        const [careers, weapons, armors, items] = await Promise.all([
            loadJSONSafe('data/careers.json'),
            loadJSONSafe('data/weapons.json'),
            loadJSONSafe('data/armors.json'),
            loadJSONSafe('data/items.json')
        ]);
        careersData = careers || { careers: [] };
        weaponsData = weapons || { weapons: [] };
        armorsData = armors || { armors: [] };
        itemsData = items || { goodslist: [] };

        const aiList = system && Array.isArray(system.aiList) ? system.aiList : [];
        if (aiList[1]) titleImg = await loadImageSafe(CFG.PATH.title + aiList[1]);
        if (aiList[2]) gameoverImg = await loadImageSafe((CFG.PATH.over || 'image/over/') + aiList[2]);
        iconImg = await loadImageSafe(CFG.PATH.system + 'IconSet.png');

        refreshSlots();
        initialized = true;
        enterMode(opts.showTitle ? 'title' : 'game');
        syncTouchAlpha();
    }

    function reset() {
        initialized = false;
        mode = 'none';
        notice = { text: '', args: null, frames: 0 };
        touchAlpha = -1;
        inputHidden = false;
        hudHidden = false;
        gameoverTimer = 0;
        shopTab = 0;
        shopSele = 0;
        shopAction = 0;
        shopStuffs = [];
        shopIndex = 0;
        resolveOverlay();
        overlayWaiter = null;
        ctxRef = null;
        resetActorState();
        if (window.SeTouch && typeof SeTouch.setHidden === 'function') {
            try { SeTouch.setHidden(true); } catch (e) { /* ignore */ }
        }
    }

    // ==================== 对外暴露 ====================

    window.SeRuntimeUI = {
        init,
        reset,
        update,
        drawUnder,
        drawOver,
        drawPanel,
        getViewState,
        isWorldBlocked,
        getMode,
        getLayout: getLayout,
        // 供调试
        getTitleItems: titleItems,
        getMenuItems: buildMenuItems,
        getQuitItems: quitItems,
        getItemTabs: itemTabs,
        getItemsTab: () => itemsTab,
        getItemRows,
        getItemsIndex: () => itemsIndex,
        getItemActions: itemActions,
        getItemOrder: () => ({
            items: itemOrder.items.slice(),
            weapons: itemOrder.weapons.slice(),
            armors: itemOrder.armors.slice()
        }),
        getItemMenu: () => itemMenu,
        getShopTabs: shopTabs,
        getShopActions: shopActions,
        getShopRows,
        getShopMoney: shopMoney,
        getShopState: () => ({
            sele: shopSele, action: shopAction, tab: shopTab,
            index: shopIndex, stuffs: shopStuffs.slice()
        }),
        openShop,
        getSaveSlots: () => slots.slice(),
        getInputHidden: () => inputHidden,
        getHudHidden: () => hudHidden,
        systemOperate,
        _debug: {
            enterMode,
            gameOver,
            setInputHidden,
            setHudHidden,
            loadSlotData,
            collectSave,
            getRoleStats,
            getEquipEntries,
            getHudRole,
            useItemRow,
            quickUseFromSlot,
            bindQuickSlot,
            equipRow,
            equipAllowed,
            discardItemRow,
            startMoveMode,
            moveItem,
            cancelMoveMode,
            playItemAudio,
            applyItemEffects,
            getActorState,
            setActorState
        }
    };
})();
