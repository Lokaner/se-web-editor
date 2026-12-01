/**
 * index.mjs — Se ↔ SeWeb 桥接（M0）
 *
 * 契约：
 *   正向 importProject()  — 必须无损（不认识的指令/字段一律透传）
 *   逆向 exportProject()  — 允许有损，但结构必须能还原（由 roundtrip 测试保证）
 *
 * 关键结构发现（实测）：
 *   Se 的块是「开始指令 + 子层指令 + 可选分支标记 + 结束指令」：
 *     OptionModel(L)  选项列表
 *     ElseModel(L)    ← 分支开始，content = 选项文字（**不是 if-else 的 else**）
 *     DecideModel(L)  条件
 *     LoopModel(L)    循环
 *     JudgeEndModel(L) 关闭上面任意一个块（与开启者同 layer）
 *   分支体与块体都位于 L+1 层。
 */

import {
  DECODERS, ENCODERS, BLOCK_START, BLOCK_END, BLOCK_ELSE, LEAF_OP, OP_TO_SE, TERMINATED
} from './ops.mjs';

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ============================================================
 * 导入：Se 扁平指令 → SeWeb 树
 * ============================================================ */

function decodeLeaf(cmd) {
  const { type, layer, ...rest } = cmd;
  const dec = DECODERS[type];
  if (dec) return { op: LEAF_OP[type], props: dec(cmd) };
  return { op: `se:${type}`, props: rest }; // 未知指令：整条透传
}

function decodeBlockStart(cmd) {
  const { type, layer, ...rest } = cmd;
  return {
    op: BLOCK_START[type],
    props: { se: type, ...rest },
    children: [],
    alts: []
  };
}

function buildTree(list) {
  const root = [];
  const stack = [{ level: -1, kind: 'root', container: root, node: null }];
  const top = () => stack[stack.length - 1];

  // 弹出所有"深于 level"的帧，以及同层的分支帧（新分支/结束标记到来时）
  const popToBlock = (level) => {
    while (
      stack.length > 1 &&
      (top().level > level || (top().level === level && top().kind === 'alt'))
    ) stack.pop();
  };

  for (const cmd of list) {
    const level = Number.isInteger(cmd.layer) ? cmd.layer : 0;
    const type = cmd.type;

    // ---- 块结束 ----
    if (type === BLOCK_END) {
      popToBlock(level);
      if (stack.length > 1 && top().level === level && top().kind === 'block') {
        stack.pop();
        continue;
      }
      // 孤立的结束标记（没有任何同层块开启）：当普通叶子透传，避免丢失指令
      top().container.push({ op: `se:${type}`, props: {} });
      continue;
    }

    // ---- 分支标记 ----
    if (type === BLOCK_ELSE) {
      popToBlock(level);
      const t = top();
      if (t.kind === 'block' && t.level === level) {
        const alt = { label: has(cmd, 'content') ? cmd.content : undefined, children: [] };
        (t.node.alts ||= []).push(alt);
        stack.push({ level, kind: 'alt', container: alt.children, node: t.node });
        continue;
      }
      // 孤立的分支标记：当普通叶子透传（保真优先）
      top().container.push({ op: `se:${type}`, props: has(cmd, 'content') ? { content: cmd.content } : {} });
      continue;
    }

    // ---- 普通指令 ----
    while (stack.length > 1 && top().level >= level) stack.pop();

    if (BLOCK_START[type]) {
      const node = decodeBlockStart(cmd);
      top().container.push(node);
      stack.push({ level, kind: 'block', container: node.children, node });
      continue;
    }

    top().container.push(decodeLeaf(cmd));
  }
  return root;
}

/* ============================================================
 * 导出：SeWeb 树 → Se 扁平指令
 * ============================================================ */

function encodeLeaf(node, level) {
  if (node.op.startsWith('se:')) {
    return { type: node.op.slice(3), layer: level, ...clone(node.props) };
  }
  const seType = OP_TO_SE[node.op];
  const enc = ENCODERS[seType];
  if (!enc) throw new Error(`[export] 未知 op: ${node.op}`);
  return { type: seType, layer: level, ...enc(node.props) };
}

function encodeBlockStart(node, level) {
  const seType = node.props.se;
  const out = { type: seType, layer: level };
  for (const [k, v] of Object.entries(node.props)) {
    if (k === 'se') continue;
    out[k] = clone(v);
  }
  return out;
}

function flatten(nodes, level, out) {
  for (const n of nodes) {
    const isBlock = n.op === 'if' || n.op === 'loop' || n.op === 'choice' || n.op === 'move';
    if (isBlock) {
      out.push(encodeBlockStart(n, level));
      flatten(n.children || [], level + 1, out);
      for (const alt of n.alts || []) {
        const cmd = { type: BLOCK_ELSE, layer: level };
        if (alt.label !== undefined) cmd.content = alt.label;
        out.push(cmd);
        flatten(alt.children || [], level + 1, out);
      }
      if (TERMINATED.has(n.op)) out.push({ type: BLOCK_END, layer: level });
      continue;
    }
    out.push(encodeLeaf(n, level));
  }
  return out;
}

/* ============================================================
 * 事件页
 * ============================================================ */

const TRIGGERS = ['interact', 'touch', 'auto', 'parallel'];

function importPage(pg) {
  const code = pg.Execute ?? 0;
  return {
    trigger: { kind: TRIGGERS[code] ?? 'other', code },
    condition: {
      switch: pg.TriggerSwitch === -1 ? null : pg.TriggerSwitch,
      variable: pg.TriggerVarate === -1 ? null : pg.TriggerVarate,
      value: pg.Value,
      inward: pg.TriggerInward === -1 ? null : pg.TriggerInward
    },
    passable: pg.Pass === 1,
    freezeDirection: pg.FreezeDir === 1,
    topLayer: pg.TopLayer === 1,
    walkAnim: { moving: pg.run === 1, idle: pg.idle === 1 },
    autoMove: { type: pg.MoveType, speed: pg.MoveSpeed, frequency: pg.MoveFrequency },
    // HeadPath 在原始数据里可能整个缺失 → 用 null 表示"没有这个键"
    graphic: { image: has(pg, 'HeadPath') ? pg.HeadPath : null, index: pg.HeadIndex },
    route: pg.MoveRout === undefined ? undefined : clone(pg.MoveRout),
    commands: buildTree(pg.CommandList || [])
  };
}

function exportPage(p) {
  const out = {
    Execute: p.trigger.kind === 'other' ? p.trigger.code : TRIGGERS.indexOf(p.trigger.kind),
    TriggerSwitch: p.condition.switch === null ? -1 : p.condition.switch,
    TriggerVarate: p.condition.variable === null ? -1 : p.condition.variable,
    Value: p.condition.value,
    TriggerInward: p.condition.inward === null ? -1 : p.condition.inward,
    Pass: p.passable ? 1 : 0,
    FreezeDir: p.freezeDirection ? 1 : 0,
    TopLayer: p.topLayer ? 1 : 0,
    run: p.walkAnim.moving ? 1 : 0,
    idle: p.walkAnim.idle ? 1 : 0,
    MoveType: p.autoMove.type,
    MoveSpeed: p.autoMove.speed,
    MoveFrequency: p.autoMove.frequency,
    HeadIndex: p.graphic.index
  };
  if (p.graphic.image !== null) out.HeadPath = p.graphic.image;
  out.CommandList = flatten(p.commands || [], 0, []);
  if (p.route !== undefined) out.MoveRout = clone(p.route);
  return out;
}

/* ============================================================
 * 地图 / 工程
 * ============================================================ */

function importMap(raw, info) {
  const layers = (raw.md || []).map((rle, z) => ({ z, rle: clone(rle) }));
  return {
    id: raw.MapID,
    name: info ? info.MapName : '',
    order: info ? info.Order : 0,
    width: raw.Width,
    height: raw.Height,
    tileset: raw.TileID,
    farImage: raw.FarImg || '',
    bgm: raw.music || '',
    env: raw.env || '',
    layers,
    events: (raw.MapEventList || []).map((ev) => ({
      id: ev.Id,
      name: ev.Name,
      pos: { x: ev.Pos % raw.Width, y: Math.floor(ev.Pos / raw.Width) },
      tag: has(ev, 'tag') ? ev.tag : null,
      link: has(ev, 'link') ? ev.link : null,
      pages: (ev.PageList || []).map(importPage)
    }))
  };
}

function exportMap(m) {
  const out = {
    MapID: m.id,
    Width: m.width,
    Height: m.height,
    TileID: m.tileset,
    FarImg: m.farImage,
    music: m.bgm,
    env: m.env,
    MapEventList: m.events.map((ev) => {
      const e = {
        Id: ev.id,
        Pos: ev.pos.y * m.width + ev.pos.x,
        Name: ev.name
      };
      if (ev.tag !== null) e.tag = ev.tag;
      if (ev.link !== null) e.link = ev.link;
      e.PageList = ev.pages.map(exportPage);
      return e;
    }),
    md: m.layers.map((l) => l.rle)
  };
  return out;
}

/** 工程级导入 */
export function importProject(files) {
  const sys = clone(files['system.json']) || {};
  const version = files['version.json'] || {};
  const mapInfos = clone(files['mapinfos.json']) || { MapList: [] };
  const infoById = new Map((mapInfos.MapList || []).map((m) => [m.MapID, m]));

  const { Switches, Variables, ...systemRest } = sys;

  const db = {};
  for (const [name, val] of Object.entries(files)) {
    if (/^map\d+\.json$/.test(name)) continue;
    if (['system.json', 'version.json', 'mapinfos.json', 'tilesets.json'].includes(name)) continue;
    db[name] = clone(val);
  }

  const maps = Object.keys(files)
    .filter((n) => /^map\d+\.json$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10))
    .map((n) => importMap(files[n], infoById.get(files[n].MapID)));

  return {
    format: 'seweb/1',
    compat: { engine: 'se', vn: sys.vn, vc: sys.vc, dataVersion: version.version },
    meta: { name: sys.GameName || '' },
    system: systemRest,
    variables: (Variables || []).map((name, i) => ({
      id: name, type: 'int', init: 0, scope: 'global', group: null, order: i
    })),
    switches: (Switches || []).map((name, i) => ({
      id: name, init: false, group: null, order: i
    })),
    mapinfos: mapInfos,
    tilesets: clone(files['tilesets.json']),
    database: db,
    maps
  };
}

/** 工程级导出 */
export function exportProject(doc) {
  const files = {};

  files['system.json'] = {
    ...clone(doc.system),
    Switches: doc.switches.map((s) => s.id),
    Variables: doc.variables.map((v) => v.id)
  };

  files['version.json'] = { version: doc.compat.dataVersion };
  files['mapinfos.json'] = clone(doc.mapinfos);
  files['tilesets.json'] = clone(doc.tilesets);

  for (const [name, val] of Object.entries(doc.database || {})) files[name] = clone(val);
  for (const m of doc.maps || []) files[`map${m.id}.json`] = exportMap(m);

  return files;
}
