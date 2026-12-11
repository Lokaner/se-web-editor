/**
 * core/test/command-tree.mjs — 结构层：真实数据的树往返
 * 运行：node core/test/command-tree.mjs [dataDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import T from '../command-tree.js';

const DIR = process.argv[2] || 'C:/Users/😊😊😊/Desktop/html1/SE/theFlowor/data';

let pass = 0, fail = 0;
const ok = (label, cond) => cond ? (pass++, console.log('  ✅ ' + label)) : (fail++, console.log('  ❌ ' + label));

const files = fs.readdirSync(DIR).filter((f) => /^map\d+\.json$/.test(f));
ok('找到地图文件', files.length > 0);
console.log('  maps:', files.length);

let cmds = 0, nodes = 0, blocks = 0, alts = 0, bad = [];

for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    for (const ev of raw.MapEventList || []) {
        for (const pg of ev.PageList || []) {
            const list = pg.CommandList || [];
            cmds += list.length;
            const built = T.build(list);
            nodes += T.count(built);
            const flat = T.flatten(built, 0);
            if (JSON.stringify(flat) !== JSON.stringify(list)) bad.push(`${f}#${ev.Id}`);
            const walk = (ns) => {
                for (const n of ns) {
                    if (n.alts && n.alts.length) alts += n.alts.length;
                    if (T.BLOCKS.has(n.type)) blocks++;
                    if (n.children) walk(n.children);
                    for (const a of n.alts || []) walk(a.children);
                }
            };
            walk(built);
        }
    }
}

ok(`指令总数 ${cmds}`, cmds > 2000);
ok(`节点总数 ${nodes}`, nodes >= cmds);
ok(`块 ${blocks} / 分支 ${alts}`, blocks > 0 && alts > 0);
ok('所有事件页 100% 往返', bad.length === 0);
if (bad.length) console.log('  bad:', bad.slice(0, 10));

console.log('synthetic');
{
    const list = [
        { type: 'DecideModel', layer: 0, parm: [0, 0, 0, 1, 0, 0] },
        { type: 'DialogModel', layer: 1, content: 'a', place: 0, targetID: 0, showBg: 0, speed: 2 },
        { type: 'ElseModel', layer: 0, content: '否则' },
        { type: 'DialogModel', layer: 1, content: 'b', place: 0, targetID: 0, showBg: 0, speed: 2 },
        { type: 'JudgeEndModel', layer: 0 }
    ];
    const built = T.build(list);
    ok('Decide 有 children 与 alts', built.length === 1 && built[0].children.length === 1 && built[0].alts.length === 1);
    ok('否则标签保留', built[0].alts[0].label === '否则');
    ok('往返一致', JSON.stringify(T.flatten(built, 0)) === JSON.stringify(list));

    const move = [{ type: 'MoveModel', layer: 0, targetID: -1, loop: 0, wait: 0, must: 0, moveList: [{ code: 5, layer: 0, type: 'MoveItemModel' }, { layer: 0, type: 'AddModel' }] }];
    const mb = T.build(move);
    ok('Move 子项成树', mb[0].children.length === 2);
    ok('Move 往返一致', JSON.stringify(T.flatten(mb, 0)) === JSON.stringify(move));

    const unknown = [{ type: 'ZzUnknown', layer: 0, foo: 1 }];
    ok('未知指令透传', JSON.stringify(T.flatten(T.build(unknown), 0)) === JSON.stringify(unknown));

    const orphan = [{ type: 'JudgeEndModel', layer: 0 }];
    ok('孤立 JudgeEnd 保留', JSON.stringify(T.flatten(T.build(orphan), 0)) === JSON.stringify(orphan));
}

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
