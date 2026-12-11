/**
 * core/test/serialize.mjs — 文本层
 * 运行：node core/test/serialize.mjs
 */
import S from '../serialize.js';

let pass = 0, fail = 0;
const ok = (label, cond) => cond ? (pass++, console.log('  ✅ ' + label)) : (fail++, console.log('  ❌ ' + label));

console.log('dump / detect');
ok('紧凑模式单行', S.dump({ a: 1, b: [1, 2] }, { pretty: false }) === '{"a":1,"b":[1,2]}');
ok('detect 紧凑', S.detect('{"a":1}').pretty === false);
ok('detect 美观 + CRLF', S.detect('{\r\n    "a": 1\r\n}').pretty === true && S.detect('{\r\n    "a": 1\r\n}').crlf === true);
ok('detect LF', S.detect('{\n    "a": 1\n}').crlf === false);

console.log('pretty');
const pretty = S.dump({ a: 1, list: [1, 2, 3], obj: { k: 'v' } }, { pretty: true, crlf: false });
ok('4 空格缩进', pretty.includes('    "a": 1'));
ok('嵌套对象缩进', pretty.includes('        "k": "v"'));
ok('无尾换行', !pretty.endsWith('\n'));
ok('CRLF 选项', S.dump({ a: 1 }, { pretty: true, crlf: true }).includes('\r\n'));

console.log('长数组折行');
const long = { Variables: Array.from({ length: 40 }, (_, i) => 'v' + i) };
const text = S.dump(long, { pretty: true, crlf: false });
const lines = text.split('\n');
ok('超过 120 列会折行', lines.length > 3);
ok('闭括号单独一行', lines[lines.length - 2].trim() === ']');
ok('每行不超过 ~122', lines.every((l) => l.length <= 122));
ok('取值可还原', JSON.stringify(JSON.parse(text)) === JSON.stringify(long));

console.log('sameContent');
ok('同内容不同空白 → true', S.sameContent('{"a": 1}', { a: 1 }) === true);
ok('不同内容 → false', S.sameContent('{"a": 1}', { a: 2 }) === false);
ok('坏 JSON → false', S.sameContent('{oops', {}) === false);

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
