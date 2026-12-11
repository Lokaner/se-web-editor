/**
 * export.mjs — 导出器 / 差分 / ZIP / 草稿 的无头测试
 *
 * 用真实工程里的 map12.json 当样本：
 *   - 不改动 → 导出文本与磁盘语义一致、md 原样复用
 *   - 改一格 → changed=true，解码回来与内存一致
 *   - 未知字段 / 事件增删改 → 保留或正确
 *   - .bak 命名、ZIP 结构 + CRC、草稿读写
 *
 * 用法：node editor/test/export.mjs "<data 目录>"
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const dataDir = process.argv[2];
if (!dataDir) {
    console.error('用法: node export.mjs "<data目录>"');
    process.exit(2);
}

/* ---------------- 环境桩 ---------------- */

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
};

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const rel of ['core/serialize.js', 'core/command-tree.js', 'core/separse.js', 'editor/js/save.js']) {
    const p = path.join(workspace, rel);
    vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
}

const Save = globalThis.Save;
if (!Save) {
    console.error('❌ save.js 没有暴露 window.Save');
    process.exit(1);
}

/* ---------------- 断言工具 ---------------- */

let failed = 0;
function check(label, ok, extra) {
    if (ok) {
        console.log('✅ ' + label);
    } else {
        failed++;
        console.log('❌ ' + label + (extra ? '  → ' + extra : ''));
    }
}

function deepEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

/* ---------------- 构造当前地图对象 ---------------- */

const mapPath = path.join(dataDir, 'map12.json');
const rawText = fs.readFileSync(mapPath, 'utf8');
const raw = JSON.parse(rawText);
const W = raw.Width;
const H = raw.Height;
const total = W * H;

function decode(rle) {
    const out = new Int32Array(total);
    let i = 0;
    for (let k = 0; k + 1 < rle.length; k += 2) {
        for (let j = 0; j < rle[k + 1] && i < total; j++) out[i++] = rle[k];
    }
    while (i < total) out[i++] = -1;
    return out;
}

function makeCur(base) {
    return {
        id: base.MapID,
        name: '测试地图',
        width: W,
        height: H,
        tilesetId: base.TileID,
        path: 'data/map12.json',
        raw: base,
        rawText: JSON.stringify(base),
        layers: (base.md || []).map(decode),
        events: (base.MapEventList || []).map((ev) => ({
            id: ev.Id,
            name: ev.Name || '',
            x: ev.Pos % W,
            y: Math.floor(ev.Pos / W),
            pages: ev.PageList || []
        }))
    };
}

/* ---------------- 1. 未改动 ---------------- */

const cur = makeCur(raw);
const r1 = Save.buildMapJson(cur);
check('未改动 → changed=false', r1.changed === false, 'changed=' + r1.changed);
check('未改动 → md 原样复用', deepEqual(r1.obj.md, raw.md));
check('未改动 → 事件列表一致', deepEqual(r1.obj.MapEventList, raw.MapEventList));
check('未改动 → 顶层键序不变', deepEqual(Object.keys(r1.obj), Object.keys(raw)));
check('未改动 → planSave 返回空', Save.planSave(cur).length === 0);
check('顶层键顺序中 md 在最后', Object.keys(r1.obj)[Object.keys(r1.obj).length - 1] === 'md',
    Object.keys(r1.obj).join(','));

/* ---------------- 2. 改一格 ---------------- */

const cur2 = makeCur(raw);
const idx = 7 * W + 3;
cur2.layers[0][idx] = 42;
const r2 = Save.buildMapJson(cur2);
check('改一格 → changed=true', r2.changed === true);
check('改一格 → 层 0 重新编码后解码一致', decode(r2.obj.md[0])[idx] === 42);
check('改一格 → 层 1 仍复用磁盘 RLE', deepEqual(r2.obj.md[1], raw.md[1]));
const plan = Save.planSave(cur2);
check('planSave 给出 1 个文件', plan.length === 1 && plan[0].path === 'data/map12.json');
check('planSave 的 backupText = 磁盘原文', plan[0].backupText === cur2.rawText);
check('.bak 命名 = 原名 + .bak', Save.backupPath('data/map12.json') === 'data/map12.json.bak');

/* ---------------- 2.5 幂等：保存后再保存不应再产生差异 ---------------- */

const cur2b = {
    id: cur2.id,
    name: cur2.name,
    width: W,
    height: H,
    tilesetId: cur2.tilesetId,
    path: cur2.path,
    raw: r2.obj,
    rawText: r2.text,
    layers: (r2.obj.md || []).map(decode),
    events: cur2.events
};
const r2b = Save.buildMapJson(cur2b);
check('保存后再保存 → changed=false（幂等）', r2b.changed === false, 'changed=' + r2b.changed);
check('保存后再保存 → md 复用', deepEqual(r2b.obj.md, r2.obj.md));

/* ---------------- 3. 未知字段透传 ---------------- */

const rawUnknown = JSON.parse(rawText);
rawUnknown.__custom = { keep: [1, 2, 3] };
rawUnknown.MapEventList[0].Extra = '保留我';
const cur3 = makeCur(rawUnknown);
const r3 = Save.buildMapJson(cur3);
check('顶层未知字段保留', deepEqual(r3.obj.__custom, { keep: [1, 2, 3] }));
check('事件未知字段保留', r3.obj.MapEventList[0].Extra === '保留我');
check('加了未知字段但没改内容 → changed=false', r3.changed === false);

/* ---------------- 4. 事件改动 ---------------- */

const cur4 = makeCur(raw);
cur4.events[0].name = '被改名的事件';
cur4.events[0].x = 5;
cur4.events[0].y = 6;
const r4 = Save.buildMapJson(cur4);
check('事件改名生效', r4.obj.MapEventList[0].Name === '被改名的事件');
check('事件 Pos 按坐标重算', r4.obj.MapEventList[0].Pos === 6 * W + 5);
check('事件 tag/link 保持 -1', r4.obj.MapEventList[0].tag === -1 && r4.obj.MapEventList[0].link === -1);

const cur5 = makeCur(raw);
const before = cur5.events.length;
cur5.events.push({ id: 9001, name: '新事件', x: 3, y: 4, pages: [] });
const r5 = Save.buildMapJson(cur5);
const added = r5.obj.MapEventList[r5.obj.MapEventList.length - 1];
check('新事件追加', r5.obj.MapEventList.length === before + 1);
check('新事件键序 Id,Pos,Name,tag,link,PageList',
    deepEqual(Object.keys(added), ['Id', 'Pos', 'Name', 'tag', 'link', 'PageList']),
    Object.keys(added).join(','));
check('新事件 Pos 正确', added.Pos === 4 * W + 3);

const cur6 = makeCur(raw);
const removedId = cur6.events[0].id;
cur6.events.splice(0, 1);
const r6 = Save.buildMapJson(cur6);
check('删除的事件消失', !r6.obj.MapEventList.some((e) => e.Id === removedId));

/* ---------------- 5. RLE 编解码 ---------------- */

const sample = new Int32Array([1, 1, 1, -1, -1, 5, 5, 0, 0, 0, 0]);
check('encodeRLE 正确', deepEqual(Save.encodeRLE(sample), [1, 3, -1, 2, 5, 2, 0, 4]));
check('RLE 往返一致', deepEqual(Array.from(Save.decodeRLE(Save.encodeRLE(sample), sample.length)), Array.from(sample)));
check('RLE 不足补 -1', Save.decodeRLE([7, 1], 4)[3] === -1);

/* ---------------- 6. ZIP ---------------- */

const zip = Save.zipStore([
    { path: 'data/map12.json', text: r2.text },
    { path: 'data/map12.json.bak', text: rawText }
]);
fs.writeFileSync(path.join(process.env.TEMP || '.', 'seweb-export-test.zip'), zip);

function parseZip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0; i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('找不到 EOCD');
    const count = dv.getUint16(eocd + 10, true);
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOff = dv.getUint32(eocd + 16, true);
    const entries = [];
    let p = cdOff;
    for (let i = 0; i < count; i++) {
        if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('中央目录签名错');
        const flags = dv.getUint16(p + 8, true);
        const method = dv.getUint16(p + 10, true);
        const crc = dv.getUint32(p + 16, true);
        const size = dv.getUint32(p + 20, true);
        const nameLen = dv.getUint16(p + 28, true);
        const extra = dv.getUint16(p + 30, true);
        const comment = dv.getUint16(p + 32, true);
        const localOff = dv.getUint32(p + 42, true);
        const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
        entries.push({ name, flags, method, crc, size, localOff });
        p += 46 + nameLen + extra + comment;
    }
    return { count, cdSize, cdOff, eocd, entries, bytes };
}

const z = parseZip(zip);
check('ZIP 有 2 个条目', z.count === 2, 'count=' + z.count);
check('ZIP 条目名正确', deepEqual(z.entries.map((e) => e.name), ['data/map12.json', 'data/map12.json.bak']));
check('ZIP 用 store（method=0）', z.entries.every((e) => e.method === 0));
check('ZIP UTF-8 标志', z.entries.every((e) => (e.flags & 0x0800) !== 0));
check('ZIP 中央目录大小正确', z.cdSize === zip.length - 22 - z.cdOff, `${z.cdSize}`);

const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
for (const e of z.entries) {
    if (dv.getUint32(e.localOff, true) !== 0x04034b50) { failed++; console.log('❌ 本地头签名错: ' + e.name); continue; }
    const nameLen = dv.getUint16(e.localOff + 26, true);
    const dataStart = e.localOff + 30 + nameLen;
    const data = zip.subarray(dataStart, dataStart + e.size);
    const crc = Save.crc32(data);
    check('CRC 校验通过: ' + e.name, crc === e.crc, `${crc} vs ${e.crc}`);
}

/* ---------------- 6.5 目录写入适配器（用 Node 文件系统模拟目录句柄） ---------------- */

function makeRoot(base) {
    return {
        async getDirectoryHandle(name, opts) {
            const p = path.join(base, name);
            if (!fs.existsSync(p)) {
                if (!opts || !opts.create) throw new Error('目录不存在: ' + name);
                fs.mkdirSync(p, { recursive: true });
            }
            return makeRoot(p);
        },
        async getFileHandle(name, opts) {
            const p = path.join(base, name);
            if (!fs.existsSync(p) && (!opts || !opts.create)) throw new Error('文件不存在: ' + name);
            return {
                async createWritable() {
                    let buf = '';
                    return {
                        async write(t) { buf += t; },
                        async close() { fs.writeFileSync(p, buf); }
                    };
                },
                async getFile() {
                    return { async text() { return fs.readFileSync(p, 'utf8'); } };
                }
            };
        }
    };
}

const tmp = fs.mkdtempSync(path.join(process.env.TEMP || '.', 'seweb-write-'));
fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'data', 'map12.json'), rawText);

const wr = await Save.writeToFolder(makeRoot(tmp), plan);
check('目录写入：写入 1 个文件', wr.written === 1);
check('目录写入：生成 1 个 .bak', wr.backups === 1);
check('目录写入：读回校验通过', wr.verified === true);
check('目录写入：正文已更新', fs.readFileSync(path.join(tmp, 'data', 'map12.json'), 'utf8') === plan[0].text);
check('目录写入：.bak 是原文', fs.readFileSync(path.join(tmp, 'data', 'map12.json.bak'), 'utf8') === rawText);
fs.rmSync(tmp, { recursive: true, force: true });

/* ---------------- 7. 草稿 ---------------- */

const key = Save.draftKey('测试游戏#15', 'data/map12.json');
Save.saveDraft('测试游戏#15', 'data/map12.json', r2.text);
const d = Save.readDraft('测试游戏#15', 'data/map12.json');
check('草稿写入/读出', d && d.text === r2.text && typeof d.at === 'number');
check('草稿 key 带命名空间', key === 'seweb:draft:测试游戏#15/data/map12.json');
Save.clearDraft('测试游戏#15', 'data/map12.json');
check('草稿清除', Save.readDraft('测试游戏#15', 'data/map12.json') === null);

/* ---------------- 汇总 ---------------- */

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
