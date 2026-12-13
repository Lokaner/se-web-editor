/**
 * core/move.js —— 移动指令模型（MoveModel / MoveItemModel / JumpItemModel）
 *
 * 事实来源：docs/spec/MODELS.md §移动（2026-12-13 作者口述补全）。
 *
 * 只做“数据 ↔ 模型”的转换与校验，不依赖 DOM、不执行移动：
 *   - palette()  取 5×5 调色板 25 格（19 动作 + 速度 + 频率 + 4 坐标）
 *   - parse()    MoveModel 原始对象 → 规范化步骤列表
 *   - build()    步骤列表 → 原始对象 + 紧随其后的镜像行
 *   - mirror()   只生成镜像行
 *   - validate() 结构 / code / parm 校验
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SeCore = root.SeCore || {};
  root.SeCore.move = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const T = {
    MOVE: 'MoveModel',
    ITEM: 'MoveItemModel',
    JUMP: 'JumpItemModel',
    ADD: 'AddModel'
  };

  // code -> 定义。kind 决定编辑器给不给 parm、解释器怎么走。
  // 19–23 是“速度”格，24–28 是“频率”格，各占一格、弹窗选档。
  const DEFS = {
    0: { kind: 'walk', dir: 'down', label: '向下走一步' },
    1: { kind: 'walk', dir: 'left', label: '向左走一步' },
    2: { kind: 'walk', dir: 'right', label: '向右走一步' },
    3: { kind: 'walk', dir: 'up', label: '向上走一步' },
    4: { kind: 'turn', dir: 'down', label: '转向下' },
    5: { kind: 'turn', dir: 'left', label: '转向左' },
    6: { kind: 'turn', dir: 'right', label: '转向右' },
    7: { kind: 'turn', dir: 'up', label: '转向上' },
    8: { kind: 'rotate', deg: -90, label: '左转 90°' },
    9: { kind: 'rotate', deg: 90, label: '右转 90°' },
    10: { kind: 'rotate', deg: 180, label: '转 180°' },
    11: { kind: 'rotate', deg: 'random', label: '随机转' },
    12: { kind: 'seek', toward: true, label: '靠近主角' },
    13: { kind: 'seek', toward: false, label: '远离主角' },
    14: { kind: 'face', toward: true, label: '朝向主角' },
    15: { kind: 'face', toward: false, label: '背向主角' },
    16: { kind: 'step', forward: true, label: '前进一步' },
    17: { kind: 'step', forward: false, label: '后退一步' },
    18: { kind: 'random', label: '随机移动' },
    19: { kind: 'speed', level: 0, label: '速度：最慢' },
    20: { kind: 'speed', level: 1, label: '速度：慢' },
    21: { kind: 'speed', level: 2, label: '速度：普通' },
    22: { kind: 'speed', level: 3, label: '速度：快' },
    23: { kind: 'speed', level: 4, label: '速度：最快' },
    24: { kind: 'freq', level: 0, label: '频率：最低' },
    25: { kind: 'freq', level: 1, label: '频率：低' },
    26: { kind: 'freq', level: 2, label: '频率：普通' },
    27: { kind: 'freq', level: 3, label: '频率：高' },
    28: { kind: 'freq', level: 4, label: '频率：最高' },
    29: { kind: 'jump', relative: true, label: '跳 (相对偏移)' },
    32: { kind: 'jump', absolute: true, label: '移动至 (绝对坐标)' },
    35: { kind: 'jump', absolute: true, label: '跳至 (绝对坐标)' },
    38: { kind: 'wait', unit: 'frame', label: '等待帧数' }
  };

  const COORD_CODES = [29, 32, 35, 38];

  // 5×5 调色板：25 格。速度 / 频率是“一格多档”，selected 用于弹窗。
  const PALETTE = [
    { cell: 1, code: 0, group: 'action' },
    { cell: 2, code: 1, group: 'action' },
    { cell: 3, code: 2, group: 'action' },
    { cell: 4, code: 3, group: 'action' },
    { cell: 5, code: 4, group: 'action' },
    { cell: 6, code: 5, group: 'action' },
    { cell: 7, code: 6, group: 'action' },
    { cell: 8, code: 7, group: 'action' },
    { cell: 9, code: 8, group: 'action' },
    { cell: 10, code: 9, group: 'action' },
    { cell: 11, code: 10, group: 'action' },
    { cell: 12, code: 11, group: 'action' },
    { cell: 13, code: 12, group: 'action' },
    { cell: 14, code: 13, group: 'action' },
    { cell: 15, code: 14, group: 'action' },
    { cell: 16, code: 15, group: 'action' },
    { cell: 17, code: 16, group: 'action' },
    { cell: 18, code: 17, group: 'action' },
    { cell: 19, code: 18, group: 'action' },
    { cell: 20, codes: [19, 20, 21, 22, 23], group: 'speed', code: 21 },
    { cell: 21, codes: [24, 25, 26, 27, 28], group: 'freq', code: 26 },
    { cell: 22, code: 29, group: 'coord' },
    { cell: 23, code: 32, group: 'coord' },
    { cell: 24, code: 35, group: 'coord' },
    { cell: 25, code: 38, group: 'coord' }
  ];

  function def(code) {
    return DEFS[code] || null;
  }

  function isCoord(code) {
    return COORD_CODES.indexOf(code) >= 0;
  }

  function palette() {
    return PALETTE.map(function (p) {
      const c = p.code;
      const d = DEFS[c] || {};
      const out = {
        cell: p.cell,
        group: p.group,
        code: c,
        kind: d.kind,
        label: d.label,
        codes: p.codes ? p.codes.slice() : null,
        options: p.codes
          ? p.codes.map(function (x) { return { code: x, label: (DEFS[x] || {}).label || String(x) }; })
          : null
      };
      if (d.kind === 'speed' || d.kind === 'freq') out.level = d.level;
      return out;
    });
  }

  function isAdd(x) {
    return x === T.ADD || (x && (x.type === T.ADD || x.kind === 'add'));
  }

  function itemCode(x) {
    if (typeof x === 'number') return x;
    return x && typeof x.code === 'number' ? x.code : null;
  }

  /** 原始 MoveItemModel / JumpItemModel / AddModel → 步骤模型 */
  function toStep(raw) {
    if (!raw || typeof raw !== 'object') return { kind: 'unknown', raw: raw };
    if (raw.type === T.ADD) return { kind: 'add', raw: raw };
    const code = raw.code;
    const d = DEFS[code] || null;
    const step = {
      kind: d ? d.kind : 'unknown',
      code: code,
      layer: typeof raw.layer === 'number' ? raw.layer : 0,
      label: d ? d.label : '未知动作 ' + code,
      parm: Array.isArray(raw.parm) ? raw.parm.slice() : null,
      raw: raw
    };
    if (!d) step.unknown = true;
    return step;
  }

  /** MoveModel → { targetID, loop, wait, must, layer, steps } */
  function parse(move) {
    if (!move || move.type !== T.MOVE) throw new Error('不是 MoveModel');
    return {
      targetID: move.targetID,
      loop: move.loop,
      wait: move.wait,
      must: move.must,
      layer: move.layer,
      steps: (move.moveList || []).map(toStep),
      raw: move
    };
  }

  function makeItem(code, layer, parm) {
    const out = {};
    if (isCoord(code)) {
      out.parm = Array.isArray(parm) ? [Number(parm[0]) || 0, Number(parm[1]) || 0] : [0, 0];
    }
    out.code = code;
    out.layer = layer;
    out.type = isCoord(code) ? T.JUMP : T.ITEM;
    return out;
  }

  function makeAdd(layer) {
    return { layer: layer, type: T.ADD };
  }

  /**
   * 步骤列表 → 原始对象。
   * opts: { targetID=0, loop=0, wait=0, must=0, layer=0, addTail=true }
   * steps 可以是 {kind:'add'} | {code,parm} | 数字 code。
   */
  function build(steps, opts) {
    opts = opts || {};
    const layer = opts.layer == null ? 0 : opts.layer;
    const list = (steps || []).map(function (s) {
      // moveList 内的步骤层号在原版里恒为 0（与块的 layer 无关）；
      // 若显式传入 layer（例如从 raw 解析回来）则原样保留。
      const l = s && typeof s.layer === 'number' ? s.layer : 0;
      if (isAdd(s)) return makeAdd(l);
      const code = itemCode(s);
      if (code == null) throw new Error('步骤缺少 code');
      return makeItem(code, l, s && s.parm);
    });
    if (opts.addTail !== false && !list.length) list.push(makeAdd(0));

    const block = {
      targetID: opts.targetID == null ? 0 : opts.targetID,
      loop: opts.loop ? 1 : 0,
      wait: opts.wait ? 1 : 0,
      must: opts.must ? 1 : 0,
      moveList: list,
      layer: layer,
      type: T.MOVE
    };
    return block;
  }

  /** 只生成镜像行（layer+1，跳过 AddModel） */
  function mirror(block) {
    const layer = (block.layer || 0) + 1;
    return (block.moveList || [])
      .filter(function (x) { return x.type !== T.ADD; })
      .map(function (x) { return makeItem(x.code, layer, x.parm); });
  }

  /** 结构校验：返回 { ok, errors: [{path, message}], warnings: [] } */
  function validate(move) {
    const errors = [];
    const warnings = [];
    if (!move || move.type !== T.MOVE) {
      errors.push({ path: '', message: '根节点不是 MoveModel' });
      return { ok: false, errors: errors, warnings: warnings };
    }
    ['targetID', 'loop', 'wait', 'must', 'layer'].forEach(function (k) {
      if (typeof move[k] !== 'number') errors.push({ path: k, message: '应为数字' });
    });
    if (!Array.isArray(move.moveList)) errors.push({ path: 'moveList', message: '应为数组' });
    (move.moveList || []).forEach(function (s, i) {
      const p = 'moveList[' + i + ']';
      if (s.type === T.ADD) return;
      if (s.type !== T.ITEM && s.type !== T.JUMP) {
        errors.push({ path: p, message: '未知步骤类型 ' + s.type });
        return;
      }
      if (typeof s.code !== 'number') errors.push({ path: p + '.code', message: '缺少 code' });
      const d = DEFS[s.code];
      if (!d) errors.push({ path: p + '.code', message: '未知 code ' + s.code });
      if (isCoord(s.code)) {
        if (!Array.isArray(s.parm) || s.parm.length < 2) {
          errors.push({ path: p + '.parm', message: '坐标步骤需要 parm:[x,y]' });
        } else if (!s.parm.every(function (v) { return typeof v === 'number'; })) {
          errors.push({ path: p + '.parm', message: 'parm 必须是两个数字' });
        }
        if (s.type !== T.JUMP) errors.push({ path: p + '.type', message: '坐标步骤应为 JumpItemModel' });
      } else if (s.type !== T.ITEM) {
        errors.push({ path: p + '.type', message: '普通步骤应为 MoveItemModel' });
      }
      if (!isCoord(s.code) && s.parm) warnings.push({ path: p + '.parm', message: '普通步骤通常不带 parm' });
    });
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  return {
    T: T,
    DEFS: DEFS,
    COORD_CODES: COORD_CODES,
    PALETTE: PALETTE,
    def: def,
    isCoord: isCoord,
    palette: palette,
    parse: parse,
    build: build,
    mirror: mirror,
    validate: validate,
    toStep: toStep,
    makeItem: makeItem,
    makeAdd: makeAdd
  };
});
