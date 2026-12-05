/**
 * history.js — 通用撤销/重做栈（绘制、事件、指令结构共用）
 * 暴露：window.History.create({ limit, coalesceMs, onChange })
 *
 * 每个操作是一条 { label, applyUndo(), applyRedo(), coalesceKey }：
 *  - applyUndo / applyRedo 由调用方提供，负责真正回滚/重放数据；
 *  - coalesceKey 相同且间隔小于 coalesceMs 的连续操作会合并成一条
 *    （用于输入框逐字修改，避免一次输入产生几十条历史）。
 */
(function () {
    'use strict';

    function create(opts) {
        const o = opts || {};
        const limit = o.limit || 120;
        const coalesceMs = o.coalesceMs || 800;
        const onChange = typeof o.onChange === 'function' ? o.onChange : function () {};
        const undoStack = [];
        const redoStack = [];
        let lastAt = 0;

        function notify() {
            try { onChange(); } catch (e) { /* 仅用于刷新按钮，忽略 */ }
        }

        function push(entry) {
            if (!entry || typeof entry.applyUndo !== 'function' || typeof entry.applyRedo !== 'function') {
                throw new Error('[History] 需要 applyUndo / applyRedo');
            }
            const now = Date.now();
            const top = undoStack[undoStack.length - 1];
            const canMerge = top && entry.coalesceKey && top.coalesceKey === entry.coalesceKey &&
                now - lastAt < coalesceMs;
            if (canMerge) {
                top.applyRedo = entry.applyRedo;
                top.label = entry.label;
            } else {
                undoStack.push(entry);
                if (undoStack.length > limit) undoStack.shift();
            }
            redoStack.length = 0;
            lastAt = now;
            notify();
        }

        function undo() {
            const e = undoStack.pop();
            if (!e) return null;
            e.applyUndo();
            redoStack.push(e);
            lastAt = 0;
            notify();
            return e.label;
        }

        function redo() {
            const e = redoStack.pop();
            if (!e) return null;
            e.applyRedo();
            undoStack.push(e);
            lastAt = 0;
            notify();
            return e.label;
        }

        function reset() {
            undoStack.length = 0;
            redoStack.length = 0;
            lastAt = 0;
            notify();
        }

        return {
            push,
            undo,
            redo,
            reset,
            canUndo: () => undoStack.length > 0,
            canRedo: () => redoStack.length > 0,
            depth: () => undoStack.length,
            redoDepth: () => redoStack.length,
            peekLabel: () => (undoStack.length ? undoStack[undoStack.length - 1].label : '')
        };
    }

    window.History = { create };
})();
