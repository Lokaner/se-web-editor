/**
 * ops.mjs — Se 指令 ↔ SeWeb 指令 的映射表
 *
 * 设计原则（见 SEWEB_FORMAT.md §九）：
 *   - 已确认语义的指令 → 解码成具名 props（可编辑）
 *   - 未确认/未知的指令 → op = "se:<Type>"，原样保留全部字段（透传，保证无损）
 *   - 块指令（if / loop / choice）由 importer 负责建树，这里只管首尾指令的编解码
 */

// 画面色调（PictureModel）锚点之类都用不到，这里只保留数值语义
const PHOTO_ANCHORS = [
  'topLeft', 'topCenter', 'topRight',
  'middleLeft', 'center', 'middleRight',
  'bottomLeft', 'bottomCenter', 'bottomRight'
];

const DIALOG_MODES = ['bubble', 'top', 'middle', 'bottom'];

/** 叶子指令解码器：Se 对象 → SeWeb props */
export const DECODERS = {
  DialogModel(c) {
    const place = c.place ?? 3;
    return {
      text: c.content ?? '',
      mode: DIALOG_MODES[place % 4] ?? 'bottom',
      target: c.targetID ? `ev:${c.targetID}` : 'player',
      pause: place < 4,
      speed: c.speed ?? 2,
      background: !!c.showBg
    };
  },

  PhotoModel(c) {
    const p = c.parm || [];
    return {
      action: ['show', 'animate', 'hide'][p[0]] ?? 'show',
      id: p[1] ?? 0,
      path: c.path ?? '',
      pos: [p[2] ?? 0, p[3] ?? 0],
      scale: [(p[4] ?? 100) / 100, (p[5] ?? 100) / 100],
      anchor: PHOTO_ANCHORS[p[6]] ?? 'topLeft',
      duration: p[7] ?? 1,
      rotation: p[8] ?? 0,
      useVariable: {
        pos: p[9] === 1,
        scale: p[10] === 1,
        rotation: p[11] === 1,
        id: p[12] === 1
      }
    };
  },

  // 画面色调：parm = [类型, R, G, B, 强度, 时间]
  PictureModel(c) {
    const p = c.parm || [];
    return {
      mode: p[0] ?? 0,
      rgb: [p[1] ?? -100, p[2] ?? -100, p[3] ?? -100],
      strength: p[4] ?? 0,
      duration: p[5] ?? 0
    };
  },

  // 变量/开关操作：parm = [种类, 运算符, 目标id, 值类型, 值, 保留]
  VariableModel(c) {
    const p = c.parm || [];
    return {
      kind: p[0] ?? 0,
      operator: p[1] ?? 0,
      targetIndex: p[2] ?? 0,
      valueType: p[3] ?? 0,
      value: p[4] ?? 0,
      reserved: p[5] ?? 0
    };
  },

  // 空行/占位
  AddModel() {
    return {};
  }
};

/** 叶子指令编码器：SeWeb props → Se 对象（不含 type/layer） */
export const ENCODERS = {
  DialogModel(p) {
    const idx = Math.max(0, DIALOG_MODES.indexOf(p.mode));
    return {
      place: p.pause ? idx : idx + 4,
      targetID: p.target === 'player' || !p.target ? 0 : Number(String(p.target).replace('ev:', '')) || 0,
      showBg: p.background ? 1 : 0,
      speed: p.speed,
      content: p.text ?? ''
    };
  },

  PhotoModel(p) {
    const [x, y] = p.pos || [0, 0];
    const [sx, sy] = p.scale || [1, 1];
    const anchorIdx = Math.max(0, PHOTO_ANCHORS.indexOf(p.anchor));
    const v = p.useVariable || {};
    return {
      parm: [
        Math.max(0, ['show', 'animate', 'hide'].indexOf(p.action)),
        p.id ?? 0,
        x, y,
        Math.round(sx * 100), Math.round(sy * 100),
        anchorIdx,
        p.duration ?? 1,
        p.rotation ?? 0,
        v.pos ? 1 : 0, v.scale ? 1 : 0, v.rotation ? 1 : 0, v.id ? 1 : 0
      ],
      path: p.path ?? ''
    };
  },

  PictureModel(p) {
    const [r, g, b] = p.rgb || [-100, -100, -100];
    return { parm: [p.mode ?? 0, r, g, b, p.strength ?? 0, p.duration ?? 0] };
  },

  VariableModel(p) {
    return {
      parm: [
        p.kind ?? 0, p.operator ?? 0, p.targetIndex ?? 0,
        p.valueType ?? 0, p.value ?? 0, p.reserved ?? 0
      ]
    };
  },

  AddModel() {
    return {};
  }
};

/** 块指令：开始 / 结束 / 分支
 *  - if / loop / choice 由 JudgeEndModel 显式结束
 *  - move 没有结束标记，靠"层级回落"隐式结束（实测）
 */
export const BLOCK_START = {
  DecideModel: 'if',
  LoopModel: 'loop',
  OptionModel: 'choice',
  MoveModel: 'move'
};

/** 需要写 JudgeEndModel 的块（move 不需要） */
export const TERMINATED = new Set(['if', 'loop', 'choice']);

export const BLOCK_END = 'JudgeEndModel';
export const BLOCK_ELSE = 'ElseModel';

/** Se 类型 → 我们的 op 名（叶子） */
export const LEAF_OP = {
  DialogModel: 'dialog',
  PhotoModel: 'photo',
  PictureModel: 'tint',
  VariableModel: 'setVar',
  AddModel: 'blank'
};

export const OP_TO_SE = Object.fromEntries(
  Object.entries(LEAF_OP).map(([se, op]) => [op, se])
);
