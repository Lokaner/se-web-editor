/**
 * core/test/separse.mjs — 解析层：真实文件往返 + 编辑 + 校验
 * 运行：node core/test/separse.mjs [dataDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import P from '../separse.js';

const DIR = process.argv[2] || 'C:/Users/😊😊😊/Desktop/html1/SE/theFlowor/data';
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

let pass = 0, fail = 0;
const ok = (label, cond) => cond ? (pass++, console.log('  ✅ ' + label)) : (fail++, console.log('  ❌ ' + label));

console.log('RLE');
{
    const arr = new Int32Array([1, 1, 2, 2, 2, -1]);
    const rle = P.encodeRLE(arr);
    ok('encode 成对', JSON.stringify(rle) === JSON.stringify([1, 2, 2, 3, -1, 1]));
    ok('decode 还原', P.sameInt32(P.decodeRLE(rle, 6), arr));
    ok('decode 补 -1', P.decodeRLE([[1, 2]], 4)[3] === -1);
}

console.log('地图往返（字节一致）');
const maps = fs.readdirSync(DIR).filter((f) => /^map\d+\.json$/.test(f));
let bad = [];
for (const f of maps) {
    const text = read(f);
    const doc = P.parseMap(text, { path: 'data/' + f });
    const out = P.serialize(doc, doc.data);
    if (out.text !== text) bad.push(f);
}
ok(`全部 ${maps.length} 张地图原文往返`, bad.length === 0);
if (bad.length) console.log('  bad:', bad);

console.log('改一格');
{
    const f = maps[0];
    const text = read(f);
    const doc = P.parseMap(text, { path: f });
    const d = doc.data;
    const i = 0;
    const before = d.layers[0][i];
    d.layers[0][i] = before === 0 ? 1 : 0;
    const out = P.serialize(doc, d);
    ok('changed=true', out.changed === true);
    ok('只改一层（md[1]/md[2] 原样）', JSON.stringify(out.raw.md[1]) === JSON.stringify(doc.raw.md[1]));
    const re = P.parseMap(out.text, { path: f });
    ok('重新解析取到新值', re.data.layers[0][i] === d.layers[0][i]);
    ok('事件数不变', re.data.events.length === doc.data.events.length);
}

console.log('编辑事件');
{
    const f = maps.find((x) => JSON.parse(read(x)).MapEventList.length) || maps[0];
    const doc = P.parseMap(read(f), { path: f });
    const ev = doc.data.events[0];
    ev.name = '重命名测试';
    const out = P.serialize(doc, doc.data);
    const re = P.parseMap(out.text, { path: f });
    ok('事件名写回', re.data.events[0].name === '重命名测试');
    ok('其他事件不变', re.data.events.length === doc.data.events.length);
}

console.log('数据库');
{
    const dr = P.parseDb(read('weapons.json'), { kind: 'weapons', path: 'data/weapons.json' });
    ok('weapons 列表读出', dr.data.list.length >= 2);
    const out = P.serializeDb(dr, dr.data.list);
    ok('weapons 原文往返', out.text === dr.text);
    const it = P.parseDb(read('items.json'), { kind: 'items' });
    ok('items 列表读出', it.data.list.length >= 3);
    const mm = P.parseDb(read('mapinfos.json'), { kind: 'mapinfos' });
    ok('mapinfos 列表读出', mm.data.list.length >= 10);
}

console.log('校验');
{
    const doc = P.parseMap(read(maps[0]), { path: maps[0] });
    ok('正常数据无 error', P.validate(doc).errors.length === 0);
    doc.data.events.push({ ...doc.data.events[0] });
    ok('重复 Id → E_EVENT_ID', P.validate(doc).errors.some((e) => e.startsWith('E_EVENT_ID')));
}

console.log('差分');
{
    const text = read(maps[0]);
    const a = P.parseMap(text, { path: maps[0] });
    const b = P.parseMap(text, { path: maps[0] });
    ok('未改动无差异', P.diff(a, b).length === 0);
    b.raw.FarImg = 'x.png';
    ok('改 FarImg 有差异', P.diff(a, b).some((d) => d.path === 'FarImg'));
}

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
