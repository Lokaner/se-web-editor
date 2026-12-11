/**
 * dbsave.mjs — 数据库序列化 / 保存的无头测试
 *
 * 用真实工程里的 7 个库当样本，重点验证：
 *   - 不改动时能逐字节还原原文件（含紧凑单行 / CRLF / 4 空格 / 长数组折行）
 *   - 改动后 changed=true，回读语义一致，未改的库不受影响
 *   - planSaveAll 汇总地图 + 数据库，.bak 命名正确
 *   - 新建条目按真实键序生成
 *
 * 用法：node editor/test/dbsave.mjs "<data 目录>"
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const dataDir = process.argv[2];
if (!dataDir) {
    console.error('用法: node dbsave.mjs "<data目录>"');
    process.exit(2);
}

/* ---------------- 环境桩 ---------------- */

const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
};

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (rel) => {
    const p = path.join(workspace, rel);
    vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
};
load('core/serialize.js');
load('core/command-tree.js');
load('core/separse.js');
load('editor/js/serialize.js');
load('editor/js/dbmodel.js');
load('editor/js/save.js');

const SeSerialize = globalThis.SeSerialize;
const DBModel = globalThis.DBModel;
const Save = globalThis.Save;
if (!SeSerialize || !DBModel || !Save) {
    console.error('❌ 脚本没有正确暴露全局：SeSerialize / DBModel / Save');
    process.exit(1);
}

/* ---------------- 断言工具 ---------------- */

let failed = 0;
function check(label, ok, extra) {
    if (ok) {
        console.log('  ✅', label);
    } else {
        failed++;
        console.log('  ❌', label, extra === undefined ? '' : `→ ${extra}`);
    }
}

function eq(label, actual, expected) {
    check(label, actual === expected, `实际 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`);
}

/* ---------------- 1. 逐字节还原 ---------------- */

console.log('\n[1] 未改动时应逐字节还原原文件');

const docs = {};
for (const def of DBModel.LIST.concat(DBModel.REFS)) {
    const p = path.join(dataDir, path.basename(def.path));
    if (!fs.existsSync(p)) {
        console.log(`  · 跳过 ${def.path}（工程里没有）`);
        continue;
    }
    const rawText = fs.readFileSync(p, 'utf8');
    const raw = JSON.parse(rawText);
    docs[def.key] = { def, path: def.path, raw, rawText, style: SeSerialize.detect(rawText) };

    const style = SeSerialize.detect(rawText);
    const out = SeSerialize.dump(raw, style);
    if (out === rawText) {
        check(`${def.path} 原样还原（${style.pretty ? 'pretty' : 'compact'}${style.crlf ? ' CRLF' : ''}）`, true);
    } else {
        // 指出第一处差异，方便排查
        let i = 0;
        while (i < out.length && i < rawText.length && out[i] === rawText[i]) i++;
        check(`${def.path} 原样还原`, false,
            `第 ${i} 字符起不同：实际 ${JSON.stringify(out.slice(i, i + 60))}，期望 ${JSON.stringify(rawText.slice(i, i + 60))}`);
    }

    const r = Save.buildDbJson(docs[def.key]);
    eq(`${def.path} 未改动 changed=false`, r.changed, false);
}

/* ---------------- 2. 紧凑 / 折行样例 ---------------- */

console.log('\n[2] 两种风格的边界样例');

if (docs.career) {
    const text = SeSerialize.dump(docs.career.raw, SeSerialize.detect(docs.career.rawText));
    eq('careers.json 是单行（无 \\n）', text.includes('\n'), false);
}
if (docs.system) {
    const text = SeSerialize.dump(docs.system.raw, SeSerialize.detect(docs.system.rawText));
    const lines = text.split('\r\n');
    const longest = Math.max(...lines.map((l) => l.length));
    check('system.json 最长行 ≤ 120', longest <= 120, `实际 ${longest}`);
    const varsLine = lines.find((l) => l.includes('"Variables": ['));
    check('system.json 长数组在该行折行', varsLine.length <= 120 && varsLine.endsWith(','), varsLine.length);
}

/* ---------------- 3. 改动后回读 ---------------- */

console.log('\n[3] 改动后保存、回读');

if (docs.item) {
    const entry = docs.item;
    const before = entry.rawText;
    const list = entry.raw.goodslist;
    list[0].name = '设置（改名测试）';
    list[0].icon = 123;

    const r = Save.buildDbJson(entry);
    eq('改物品后 changed=true', r.changed, true);
    const back = JSON.parse(r.text);
    eq('回读名字一致', back.goodslist[0].name, '设置（改名测试）');
    eq('回读图标一致', back.goodslist[0].icon, 123);
    eq('其它条目不受影响', back.goodslist[1].name, list[1].name);
    eq('顶层键序保持', Object.keys(back)[0], Object.keys(JSON.parse(before))[0]);
    check('原始文本仍是变更前基线', entry.rawText === before);

    // 再保存一次：文本相同 → 不应再算改动
    entry.rawText = r.text;
    eq('第二次保存 changed=false（幂等）', Save.buildDbJson(entry).changed, false);
    entry.rawText = before;
    list[0].name = '设置';
    list[0].icon = 242;
}

/* ---------------- 4. planSaveAll ---------------- */

console.log('\n[4] planSaveAll 汇总');

const mapStub = {
    id: 12,
    path: 'data/map12.json',
    rawText: null,
    raw: { MapID: 12, Width: 2, Height: 1, TileID: 1, md: [[[1, 2]], [[-1, 2]], [[-1, 2]]] },
    width: 2,
    height: 1,
    tilesetId: 1,
    layers: [Int32Array.from([1, 1]), Int32Array.from([-1, -1]), Int32Array.from([-1, -1])],
    events: []
};

const empty = Save.planSaveAll({ map: null, dbs: docs });
eq('全部未改动 → 0 个文件', empty.length, 0);

// 地图样本：先让它导出一次，把结果当成磁盘基线，这样它就「未改动」了
const firstMap = Save.buildMapJson(mapStub);
mapStub.rawText = firstMap.text;
eq('地图基线建立后 changed=false', Save.buildMapJson(mapStub).changed, false);
eq('地图未改动 + 库未改动 → 0 个文件', Save.planSaveAll({ map: mapStub, dbs: docs }).length, 0);

const dirtied = Save.planSaveAll({ map: mapStub, dbs: Object.assign({}, docs, {
    item: Object.assign({}, docs.item, { raw: JSON.parse(JSON.stringify(docs.item.raw)) })
}) });
eq('库未改动时仍为 0', dirtied.length, 0);

// 改一格图层 → 地图进保存清单
mapStub.layers[0][0] = 2;
const changedMap = Save.planSaveAll({ map: mapStub, dbs: docs });
eq('改地图 → 1 个文件', changedMap.length, 1);
eq('地图文件名正确', changedMap[0] && changedMap[0].path, 'data/map12.json');
eq('.bak 命名', Save.backupPath('data/map12.json'), 'data/map12.json.bak');
check('带原文件备份内容', changedMap[0] && typeof changedMap[0].backupText === 'string');
mapStub.layers[0][0] = 1;

// 只改数据库 → 只有数据库文件进清单
if (docs.item) {
    const keep = JSON.parse(JSON.stringify(docs.item.raw));
    docs.item.raw.goodslist[0].name += '·改';
    const dbChanged = Save.planSaveAll({ map: mapStub, dbs: docs });
    eq('只改物品 → 1 个文件', dbChanged.length, 1);
    eq('物品文件名正确', dbChanged[0] && dbChanged[0].path, 'data/items.json');
    docs.item.raw = keep;
}

/* ---------------- 5. 新建条目 ---------------- */

console.log('\n[5] 新建条目');

for (const def of DBModel.LIST) {
    if (def.kind !== 'list') continue;
    const d = docs[def.key];
    if (!d) continue;
    const it = DBModel.makeItem(def, d);
    const keys = Object.keys(it);
    check(`${def.title} 新条目键序与真实一致`, JSON.stringify(keys) === JSON.stringify(def.order),
        `实际 ${keys.join(',')}`);
    eq(`${def.title} 新条目有 id`, typeof it.id, 'number');
}

/* ---------------- 6. 字段覆盖 ---------------- */

console.log('\n[6] 字段定义与真实数据对照（只提示，不判失败）');

for (const def of DBModel.LIST) {
    const d = docs[def.key];
    if (!d) continue;
    const first = def.kind === 'object' ? d.raw : (DBModel.items(d) || [])[0];
    if (!first) continue;
    const missing = def.fields.filter((f) => !(f.k in first)).map((f) => f.k);
    if (missing.length) console.log(`  · ${def.title}：首条缺少字段 ${missing.join(', ')}（可能是可选字段）`);
}

/* ---------------- 7. 图标网格 ---------------- */

console.log('\n[7] 图标集几何');

const COLS = 16;
const SIZE = 32;
eq('icon 242 → 列 2', 242 % COLS, 2);
eq('icon 242 → 行 15', Math.floor(242 / COLS), 15);
eq('icon 97 → 列 1', 97 % COLS, 1);
eq('图标格边长', SIZE, 32);

/* ---------------- 结果 ---------------- */

console.log('');
if (failed) {
    console.log(`❌ ${failed} 项失败`);
    process.exit(1);
}
console.log('✅ 数据库序列化测试全部通过');
