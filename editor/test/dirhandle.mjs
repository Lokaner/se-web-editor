/**
 * dirhandle.mjs — 验证「目录句柄持久化」模块的纯逻辑
 *
 * 不碰真实浏览器：用假 indexedDB + 假 FileSystemDirectoryHandle，
 * 覆盖递归遍历、IndexedDB 存取、权限查询/申请、路径过滤。
 *
 * 运行：node editor/test/dirhandle.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'js', 'dirhandle.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log('✅ ' + name); }
    else { fail++; console.log('❌ ' + name + (extra ? '  → ' + extra : '')); }
}

/* ---------------- 假 indexedDB ---------------- */
function makeFakeIDB() {
    const stores = new Map();
    function storeOf(name) {
        if (!stores.has(name)) stores.set(name, new Map());
        return stores.get(name);
    }
    function makeDb() {
        return {
            objectStoreNames: { contains: (n) => stores.has(n) },
            createObjectStore: (n) => storeOf(n),
            transaction(name) {
                const data = storeOf(name);
                const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
                tx.objectStore = () => ({
                    get(k) { return { result: data.get(k) }; },
                    put(v, k) { data.set(k, v); return { result: k }; },
                    delete(k) { data.delete(k); return { result: undefined }; }
                });
                setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
                return tx;
            }
        };
    }
    return {
        open() {
            const req = { result: makeDb(), onupgradeneeded: null, onsuccess: null, onerror: null };
            setTimeout(() => {
                if (req.onupgradeneeded) req.onupgradeneeded();
                if (req.onsuccess) req.onsuccess();
            }, 0);
            return req;
        }
    };
}

/* ---------------- 假目录句柄 ---------------- */
function fakeFile(name) {
    return { name, kind: 'file', async getFile() { return new Blob(['x']); } };
}
function fakeDir(name, children) {
    let perm = 'prompt';
    return {
        name,
        kind: 'directory',
        async *values() { for (const c of children) yield c; },
        async queryPermission() { return perm; },
        async requestPermission() { perm = 'granted'; return perm; }
    };
}

function loadModule(withFSA) {
    const sandbox = {
        console,
        setTimeout,
        Blob,
        Map,
        Promise,
        indexedDB: makeFakeIDB(),
        showDirectoryPicker: withFSA ? async () => sandbox.__picked : undefined
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox);
    return sandbox;
}

/* ---------------- 用例 ---------------- */
const tree = fakeDir('theFlowor', [
    fakeFile('readme.txt'),
    fakeFile('.DS_Store'),
    fakeDir('data', [
        fakeFile('system.json'),
        fakeFile('map0.json'),
        fakeFile('.hidden')
    ]),
    fakeDir('image', [
        fakeDir('character', [fakeFile('行走-夏晴-1.png')])
    ]),
    fakeDir('.git', [fakeFile('HEAD')])
]);

const mod = loadModule(true);
const D = mod.DirHandle;
check('supported() 为 true（有 showDirectoryPicker + indexedDB）', D.supported() === true);

const map = await D.walk(tree);
const keys = [...map.keys()].sort();
check('递归遍历得到相对路径', keys.join(',') === 'data/map0.json,data/system.json,image/character/行走-夏晴-1.png,readme.txt', keys.join(','));
check('跳过隐藏文件 .DS_Store / .hidden', !keys.some((k) => k.includes('.DS_Store') || k.includes('.hidden')));
check('跳过隐藏目录 .git', !keys.some((k) => k.startsWith('.git')));
check('文件值是 Blob', map.get('data/system.json') instanceof Blob);

check('初始 queryPermission = prompt', (await D.query(tree)) === 'prompt');
check('requestPermission 后 granted', (await D.request(tree)) === 'granted');
check('再次 queryPermission = granted', (await D.query(tree)) === 'granted');

await D.save(tree);
let rec = await D.load();
check('save/load 取回同一个句柄', rec && rec.handle === tree);
check('记录里带目录名', rec && rec.name === 'theFlowor');

await D.clear();
rec = await D.load();
check('clear 后取不到记录', rec === null);

let picked = null;
mod.__picked = tree;
D.pick = mod.DirHandle.pick;
picked = await D.pick();
check('pick() 返回选择器给的句柄', picked === tree);

const modNoFSA = loadModule(false);
check('无 showDirectoryPicker 时 supported() = false', modNoFSA.DirHandle.supported() === false);
const noSave = await modNoFSA.DirHandle.load();
check('不支持的浏览器 load() 返回 null', noSave === null);

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
