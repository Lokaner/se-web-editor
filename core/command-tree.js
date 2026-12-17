/**
 * core/command-tree.js — 结构层：Se 扁平指令数组 ↔ 指令树
 *
 * 规则（与 tools/seweb/bridge 的实测一致）：
 *   1. cmd.layer 小于当前层 → 关闭当前块；
 *   2. LoopModel / DecideModel / OptionModel 开块，JudgeEndModel 关闭最近的块（同层）；
 *   3. ElseModel 是共享标记：前面最近的块是 OptionModel → 选项分支（content=选项文字）；
 *      是 DecideModel → 否则分支（content=标签）；
 *   4. MoveModel 没有结束标记，moveList 是内联子数组（MoveItemModel / AddModel）；
 *   5. 无主的 JudgeEndModel / ElseModel 作为普通叶子保留，保证 100% 往返。
 *
 * 每个节点保留 raw（原始对象引用），未识别的字段自然透传。
 * 无 DOM 依赖；Node: require('./command-tree')；浏览器: window.SeCore.tree
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) {
        root.SeCore = root.SeCore || {};
        root.SeCore.tree = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const END = 'JudgeEndModel';
    const ELSE = 'ElseModel';
    const MOVE = 'MoveModel';
    const BLOCKS = new Set(['LoopModel', 'DecideModel', 'OptionModel']);
    const TERMINATED = new Set(['LoopModel', 'DecideModel', 'OptionModel']);

    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

    function isBlock(type) { return BLOCKS.has(type) || type === MOVE; }

    function makeNode(cmd) {
        const node = {
            type: cmd.type,
            layer: Number.isInteger(cmd.layer) ? cmd.layer : 0,
            parm: Array.isArray(cmd.parm) ? cmd.parm : null,
            raw: cmd,
            props: cmd
        };
        if (isBlock(cmd.type)) { node.children = []; node.alts = []; }
        return node;
    }

    function buildMoveChildren(cmd) {
        const list = Array.isArray(cmd.moveList) ? cmd.moveList : [];
        return build(list);
    }

    function build(list) {
        const root = [];
        const stack = [{ level: -1, kind: 'root', container: root, node: null }];
        const top = () => stack[stack.length - 1];

        const popToBlock = (level) => {
            while (stack.length > 1 && (top().level > level || (top().level === level && top().kind === 'alt'))) {
                stack.pop();
            }
        };

        for (const cmd of list || []) {
            const level = Number.isInteger(cmd.layer) ? cmd.layer : 0;
            const type = cmd.type;

            if (type === END) {
                popToBlock(level);
                if (stack.length > 1 && top().level === level && top().kind === 'block') {
                    top().node.endRaw = cmd;
                    stack.pop();
                    continue;
                }
                top().container.push(makeNode(cmd));
                continue;
            }

            if (type === ELSE) {
                popToBlock(level);
                const t = top();
                if (t.kind === 'block' && t.level === level && t.node.alts) {
                    const alt = {
                        label: Object.prototype.hasOwnProperty.call(cmd, 'content') ? cmd.content : undefined,
                        children: [],
                        raw: cmd
                    };
                    t.node.alts.push(alt);
                    stack.push({ level, kind: 'alt', container: alt.children, node: t.node });
                    continue;
                }
                top().container.push(makeNode(cmd));
                continue;
            }

            while (stack.length > 1 && top().level >= level) stack.pop();

            if (type === MOVE) {
                const node = makeNode(cmd);
                node.children = buildMoveChildren(cmd);
                top().container.push(node);
                continue;
            }

            if (BLOCKS.has(type)) {
                const node = makeNode(cmd);
                top().container.push(node);
                stack.push({ level, kind: 'block', container: node.children, node });
                continue;
            }

            top().container.push(makeNode(cmd));
        }
        return root;
    }

    function emitLeaf(node) {
        const out = clone(node.raw);
        out.layer = node.layer;
        return out;
    }

    function flatten(nodes, level) {
        const out = [];
        for (const n of nodes || []) {
            if (n.type === MOVE) {
                const cmd = clone(n.raw);
                cmd.layer = level;
                cmd.moveList = flatten(n.children, level + 1);
                out.push(cmd);
                continue;
            }
            if (BLOCKS.has(n.type)) {
                const cmd = clone(n.raw);
                cmd.layer = level;
                out.push(cmd);
                out.push(...flatten(n.children, level + 1));
                for (const alt of n.alts || []) {
                    const elseCmd = alt.raw ? clone(alt.raw) : { type: ELSE, layer: level };
                    elseCmd.type = ELSE;
                    elseCmd.layer = level;
                    if (alt.label !== undefined) elseCmd.content = alt.label;
                    out.push(elseCmd);
                    out.push(...flatten(alt.children, level + 1));
                }
                if (TERMINATED.has(n.type)) {
                    const endCmd = n.endRaw ? clone(n.endRaw) : { type: END, layer: level };
                    endCmd.type = END;
                    endCmd.layer = level;
                    out.push(endCmd);
                }
                continue;
            }
            out.push(emitLeaf(n));
        }
        return out;
    }

    /** 便于 UI 展示：把树压成 [{depth, text?}]，text 由调用方给 */
    function walk(nodes, visit, depth) {
        const d = depth || 0;
        for (const n of nodes || []) {
            visit(n, d);
            if (n.children) walk(n.children, visit, d + 1);
            for (const alt of n.alts || []) walk(alt.children, visit, d + (n.type === 'OptionModel' ? 0 : 1));
        }
    }

    function count(nodes) {
        let n = 0;
        walk(nodes, () => { n++; });
        return n;
    }

    return { build, flatten, walk, count, isBlock, BLOCKS, TERMINATED, END, ELSE, MOVE };
});
