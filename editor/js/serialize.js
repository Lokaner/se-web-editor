/**
 * serialize.js — 兼容层
 *
 * 真正的实现在 core/serialize.js（文本层），这里只把它挂到旧名字上，
 * 让编辑器里既有的 SeSerialize 调用继续可用。
 *
 * 依赖：core/serialize.js 必须先加载。
 */
(function (root) {
    'use strict';
    const core = root.SeCore && root.SeCore.serialize;
    if (!core) throw new Error('缺少 core/serialize.js（请先加载它）');
    root.SeSerialize = core;
})(typeof globalThis !== 'undefined' ? globalThis : this);
