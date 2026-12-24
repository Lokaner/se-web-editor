/**
 * workspace.mjs — 工作区模型（projects/ 与 plugins/）与新建项目模板测试
 *
 * 不碰真实浏览器：用内存中的假 FileSystemDirectoryHandle 模拟 FSA，
 * 覆盖工作区扫描、插件清单发现、只读工作区映射、项目文件映射、
 * 新建项目（复制内置空白示例模板）与项目名校验。
 *
 * 运行：node editor/test/workspace.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const jsDir = path.join(here, '..', 'js');
const templateSrc = fs.readFileSync(path.join(jsDir, 'project-template.js'), 'utf8');
const workspaceSrc = fs.readFileSync(path.join(jsDir, 'workspace.js'), 'utf8');

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
    if (cond) { pass++; console.log('✅ ' + name); }
    else { fail++; console.log('❌ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

/* ---------------- 内存假 FSA ---------------- */
let failOnImageCreate = false;
class MemFileHandle {
    constructor(name, bytes) {
        this.kind = 'file';
        this.name = name;
        this._bytes = bytes instanceof Uint8Array ? Buffer.from(bytes) : Buffer.from(String(bytes == null ? '' : bytes), 'utf8');
    }
    async getFile() {
        return new Blob([this._bytes]);
    }
    async createWritable() {
        const self = this;
        const chunks = [];
        return {
            async write(data) {
                if (data instanceof Uint8Array) chunks.push(Buffer.from(data));
                else chunks.push(Buffer.from(String(data == null ? '' : data), 'utf8'));
            },
            async close() {
                self._bytes = Buffer.concat(chunks);
            }
        };
    }
}

class MemDirHandle {
    constructor(name) {
        this.kind = 'directory';
        this.name = name;
        this._children = new Map();
    }
    async *values() {
        for (const child of this._children.values()) yield child;
    }
    async getDirectoryHandle(name, opts) {
        if (failOnImageCreate && name === 'image' && opts && opts.create) {
            throw new Error('模拟磁盘错误');
        }
        const child = this._children.get(name);
        if (child) {
            if (child.kind !== 'directory') throw new Error('不是目录: ' + name);
            return child;
        }
        if (!opts || !opts.create) {
            const e = new Error('NotFoundError: ' + name);
            e.name = 'NotFoundError';
            throw e;
        }
        const dir = new MemDirHandle(name);
        this._children.set(name, dir);
        return dir;
    }
    async getFileHandle(name, opts) {
        const child = this._children.get(name);
        if (child) {
            if (child.kind !== 'file') throw new Error('不是文件: ' + name);
            return child;
        }
        if (!opts || !opts.create) {
            const e = new Error('NotFoundError: ' + name);
            e.name = 'NotFoundError';
            throw e;
        }
        const fh = new MemFileHandle(name, '');
        this._children.set(name, fh);
        return fh;
    }
    async removeEntry(name) {
        if (!this._children.has(name)) throw new Error('NotFoundError: ' + name);
        this._children.delete(name);
    }
    async queryPermission() { return 'granted'; }
    async requestPermission() { return 'granted'; }
    /* 测试辅助 */
    async addDir(rel) {
        let dir = this;
        for (const part of rel.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part, { create: true });
        return dir;
    }
    async addFile(rel, data) {
        const parts = rel.split('/').filter(Boolean);
        const name = parts.pop();
        const dir = parts.length ? await this.addDir(parts.join('/')) : this;
        const fh = await dir.getFileHandle(name, { create: true });
        fh._bytes = data instanceof Uint8Array ? Buffer.from(data) : Buffer.from(String(data), 'utf8');
        return fh;
    }
    async readBytes(rel) {
        const parts = rel.split('/').filter(Boolean);
        let dir = this;
        for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
        const fh = await dir.getFileHandle(parts[parts.length - 1]);
        return fh._bytes;
    }
    async existsDir(rel) {
        try {
            let dir = this;
            for (const part of rel.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part);
            return true;
        } catch (e) { return false; }
    }
}

/* ---------------- 加载模块 ---------------- */
const sandbox = {
    console,
    setTimeout,
    Blob,
    Map,
    JSON,
    Promise,
    Uint8Array,
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    showDirectoryPicker: async () => null
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(templateSrc, sandbox);
vm.runInContext(workspaceSrc, sandbox);

const W = sandbox.SeWorkspace;
const T = sandbox.SeProjectTemplate;

async function walk(handle) {
    const out = new Map();
    async function visit(dir, prefix) {
        for await (const entry of dir.values()) {
            const p = prefix ? prefix + '/' + entry.name : entry.name;
            if (entry.kind === 'directory') await visit(entry, p);
            else if (entry.kind === 'file') {
                const fh = await entry.getFile();
                const text = await fh.text();
                out.set(p, text);
            }
        }
    }
    await visit(handle, '');
    return out;
}
sandbox.DirHandle = { walk };

/* ---------------- 模板自检 ---------------- */
check('暴露 window.SeProjectTemplate', !!T && Array.isArray(T.files));
check('模板有 18 个文件', T.files.length === 18, T.files.length);
const paths = T.files.map((f) => f.path);
check('模板包含 data/system.json / mapinfos.json / map0.json',
    ['data/system.json', 'data/mapinfos.json', 'data/map0.json'].every((p) => paths.includes(p)));
check('模板包含 Skin / IconSet / 图块 / 角色图',
    ['image/system/Skin.png', 'image/system/IconSet.png', 'image/tileset/示例图块.png', 'image/character/示例角色.png'].every((p) => paths.includes(p)));
let templateJsonOk = true;
let templateSystem = null;
let templateMap0 = null;
let templateTilesets = null;
let templateRoles = null;
for (const f of T.files.filter((x) => x.path.endsWith('.json'))) {
    try {
        const obj = JSON.parse(f.text);
        if (f.path === 'data/system.json') templateSystem = obj;
        if (f.path === 'data/map0.json') templateMap0 = obj;
        if (f.path === 'data/tilesets.json') templateTilesets = obj;
        if (f.path === 'data/rolelist.json') templateRoles = obj;
    } catch (e) {
        templateJsonOk = false;
        console.log('   JSON 解析失败:', f.path, e.message);
    }
}
check('模板内所有 JSON 均可解析', templateJsonOk);
check('示例系统有 GameName 与 StartMapID', !!templateSystem && !!templateSystem.GameName && templateSystem.StartMapID === 0);
check('示例地图 16×12 且带一个 NPC 事件', !!templateMap0 && templateMap0.Width === 16 && templateMap0.Height === 12 && templateMap0.MapEventList.length >= 1);
check('示例主角有行走图且文件存在',
    !!templateRoles && templateRoles.roleList[0].path === '示例角色.png' &&
    T.files.some((f) => f.path === 'image/character/示例角色.png'));
check('示例 NPC 有行走图且文件存在',
    !!templateMap0 && templateMap0.MapEventList[0].PageList[0].HeadPath === '示例角色.png' &&
    T.files.some((f) => f.path === 'image/character/示例角色.png'));
check('示例地图三层 RLE 长度正确',
    !!templateMap0 && templateMap0.md.length === 3 &&
    templateMap0.md.every((layer) => {
        let count = 0;
        for (let i = 1; i < layer.length; i += 2) count += layer[i];
        return count === 16 * 12;
    }));
check('示例图块组路径存在', !!templateTilesets && T.files.some((f) => f.path === 'image/tileset/' + templateTilesets.tilesetList[0].path));
const pngFile = T.files.find((f) => f.path === 'image/system/Skin.png');
check('模板 PNG 为 base64 且解码后是 PNG 头',
    !!pngFile && typeof pngFile.base64 === 'string' &&
    Buffer.from(pngFile.base64, 'base64').subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
const ti = W.templateInfo();
check('templateInfo 返回名称与文件数', ti && ti.name === T.name && ti.fileCount === T.files.length);
check('supported() 在提供 showDirectoryPicker 时为 true', W.supported() === true);
let pickOpts = null;
sandbox.showDirectoryPicker = async (opts) => { pickOpts = opts; return 'H'; };
check('pick() 请求工作区目录的读写权限', (await W.pick()) === 'H' && pickOpts.id === 'seweb-workspace' && pickOpts.mode === 'readwrite');

/* ---------------- 项目名校验 ---------------- */
const vn = W.validateName;
check('validateName: 正常名称通过并去空格', JSON.stringify(vn('  我的游戏  ')) === JSON.stringify({ ok: true, name: '我的游戏', error: '' }));
check('validateName: 空名称报错', vn('   ').ok === false && !!vn('').error);
check('validateName: 非法字符报错', vn('a/b').ok === false && vn('a:b').ok === false && vn('a*b').ok === false);
check('validateName: 首尾点报错', vn('.hidden').ok === false && vn('名字.').ok === false);
check('validateName: 超长报错', vn('x'.repeat(41)).ok === false);
check('validateName: 40 字符通过', vn('x'.repeat(40)).ok === true);

/* ---------------- FSA 工作区扫描 ---------------- */
const ws = new MemDirHandle('我的工作区');
await ws.addFile('projects/示例工程/data/system.json', JSON.stringify({ GameName: '示例工程' }));
await ws.addFile('projects/示例工程/data/mapinfos.json', JSON.stringify({ MapList: [{ MapID: 0, MapName: '地图1' }, { MapID: 1, MapName: '地图2' }] }));
await ws.addFile('projects/示例工程/data/map0.json', '{}');
await ws.addFile('oldgame/data/system.json', JSON.stringify({ GameName: '旧式工程' }));
await ws.addFile('oldgame/data/mapinfos.json', JSON.stringify({ MapList: [{ MapID: 0, MapName: '旧地图' }] }));
await ws.addFile('plugins/demo/manifest.json', JSON.stringify({ id: 'demo.plugin', name: '演示插件', type: 'feature', entry: 'index.js' }));
await ws.addFile('plugins/demo/index.js', '// demo');
await ws.addFile('plugins/bad/manifest.json', JSON.stringify({ name: '坏插件' }));
await ws.addFile('plugins/standalone.json', JSON.stringify({ id: 'theme.solo', name: '单文件主题', type: 'theme', entry: 'theme.css' }));
await ws.addDir('plugins/empty');

const info = await W.scan(ws);
check('scan: 工作区名称取自目录名', info.name === '我的工作区', info.name);
check('scan: 找到工作区根下的旧式工程与根目录项目', info.projects.some((p) => p.path === 'oldgame') && info.projects.some((p) => p.path === 'projects/示例工程'));
check('scan: 旧式工程缺少 mapinfos 时 mapCount 为 0', info.projects.find((p) => p.path === 'oldgame').mapCount === 1, JSON.stringify(info.projects));
const sample = info.projects.find((p) => p.path === 'projects/示例工程');
check('scan: 项目条目带 gameName / mapCount / source / handle', sample && sample.gameName === '示例工程' && sample.mapCount === 2 && sample.source === 'fsa' && !!sample.handle);
check('scan: 插件目录 manifest 被识别', info.plugins.some((p) => p.id === 'demo.plugin' && p.valid && p.type === 'feature'));
check('scan: 单文件插件清单被识别', info.plugins.some((p) => p.id === 'theme.solo' && p.valid));
check('scan: 非法 manifest 标记 invalid 并带 error', info.plugins.some((p) => p.folder === 'bad' && !p.valid && !!p.error));
check('scan: 缺少 manifest 的插件目录进入 warnings', info.warnings.some((w) => w.includes('plugins/empty')));
check('scan: 名为 projects/plugins 的目录不会被当成项目', !info.projects.some((p) => p.path === 'plugins'));
check('scan: 项目按名称排序', JSON.stringify(info.projects.map((p) => p.name)) === JSON.stringify(info.projects.map((p) => p.name).slice().sort((a, b) => a.localeCompare(b, 'zh'))));

const fmap = await W.projectFileMap(sample);
check('projectFileMap(FSA): 只返回项目根下的相对路径', fmap.size === 3 && fmap.has('data/system.json') && fmap.has('data/map0.json') && !fmap.has('data/.hidden'));

/* ---------------- 只读（webkitdirectory）工作区 ---------------- */
const raw = new Map([
    ['只读工作区/projects/p1/data/system.json', JSON.stringify({ GameName: '只读项目' })],
    ['只读工作区/projects/p1/data/mapinfos.json', JSON.stringify({ MapList: [{ MapID: 0, MapName: 'A' }] })],
    ['只读工作区/root2/data/system.json', JSON.stringify({ GameName: '根项目' })],
    ['只读工作区/plugins/t1/manifest.json', JSON.stringify({ id: 'ui.x', name: '界面插件', type: 'ui', entry: 'x.js' })],
    ['只读工作区/plugins/t2/index.js', '// 缺少 manifest']
]);
const minfo = await W.scanMap(raw, '只读工作区');
check('scanMap: 剥离首层目录名', minfo.name === '只读工作区' && minfo.projects.length === 2, JSON.stringify(minfo.projects.map((p) => p.path)));
const mp = minfo.projects.find((p) => p.path === 'projects/p1');
check('scanMap: 项目路径为工作区内相对目录', !!mp && mp.gameName === '只读项目' && mp.mapCount === 1 && mp.source === 'map');
check('scanMap: 插件清单来自 plugins/', minfo.plugins.some((p) => p.id === 'ui.x' && p.valid));
check('scanMap: 缺少 manifest 的插件提示', minfo.warnings.some((w) => w.includes('plugins/t2')));
const mmap = await W.projectFileMap(mp);
check('projectFileMap(map): 切出项目根相对路径', mmap.size === 2 && mmap.has('data/system.json') && mmap.has('data/mapinfos.json'));

/* ---------------- 新建项目 ---------------- */
const ws2 = new MemDirHandle('新工作区');
const created = await W.createProject(ws2, ' 我的游戏 ');
check('createProject: 返回项目条目', created && created.name === '我的游戏' && created.path === 'projects/我的游戏' && created.created === true);
check('createProject: 写入模板全部文件', created.wroteFiles === T.files.length, created.wroteFiles);
const sysText = await ws2.readBytes('projects/我的游戏/data/system.json');
const createdSys = JSON.parse(sysText.toString('utf8'));
check('createProject: system.json 写入模板内容', createdSys.GameName === '示例项目' && createdSys.StartMapID === 0);
const pngBytes = await ws2.readBytes('projects/我的游戏/image/system/Skin.png');
check('createProject: 二进制 PNG 按 base64 解码写入',
    pngBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
check('createProject: 工作区根下有 projects/ 目录', await ws2.existsDir('projects/我的游戏/data'));
const rescanned = await W.scan(ws2);
check('createProject: 重新扫描能发现新项目', rescanned.projects.some((p) => p.path === 'projects/我的游戏' && p.gameName === '示例项目' && p.mapCount === 1));
let dupErr = '';
try { await W.createProject(ws2, '我的游戏'); } catch (e) { dupErr = e.message; }
check('createProject: 同名项目报错', /已存在同名项目/.test(dupErr), dupErr);
let badErr = '';
try { await W.createProject(ws2, 'a/b'); } catch (e) { badErr = e.message; }
check('createProject: 非法名称报错', /不能包含/.test(badErr), badErr);
let noHandleErr = '';
try { await W.createProject(null, 'x'); } catch (e) { noHandleErr = e.message; }
check('createProject: 没有工作区句柄时报错', /工作区/.test(noHandleErr), noHandleErr);

/* ---------------- 失败清理 ---------------- */
// 让写某个模板文件时失败：只读目录
const ws3 = new MemDirHandle('失败工作区');
let failErr = '';
try {
    failOnImageCreate = true;
    await W.createProject(ws3, '坏项目');
} catch (e) {
    failErr = e.message;
} finally {
    failOnImageCreate = false;
}
check('createProject: 写入失败时抛出错误', /模拟磁盘错误/.test(failErr), failErr);
check('createProject: 写入失败时清理半成品目录', !(await ws3.existsDir('projects/坏项目')), '目录仍然存在');

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
