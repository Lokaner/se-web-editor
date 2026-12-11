/**
 * core/serialize.js — 文本层：把 JS 对象写成 Se 风格的 JSON 文本
 *
 * 两种真实风格：
 *   紧凑：单行 `{"a":1}`（careers / bullets / animations / commonevent）
 *   美观：CRLF + 4 空格缩进 + 文件末尾无换行；原始数组内联，
 *         超长的一维数组按列宽折行，闭括号单独一行。
 *
 * 折行宽度是「每份文件」的一个属性：地图（md 的 RLE 行）实测 116 列，
 * 数据库（system.json 的字符串数组）实测 120 列，因此通过 style.limit 传入。
 *
 * 无 DOM 依赖；Node: require('./serialize')；浏览器: window.SeCore.serialize
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) {
        root.SeCore = root.SeCore || {};
        root.SeCore.serialize = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const INDENT = '    ';
    const LIMIT = 120;

    function pad(n) { return INDENT.repeat(n); }
    function isPrimitive(v) { return v === null || typeof v !== 'object'; }
    function prim(v) { return typeof v === 'string' ? JSON.stringify(v) : String(v); }

    function renderValue(v, lvl, limit) {
        if (v === null) return 'null';
        if (typeof v !== 'object') return prim(v);
        if (Array.isArray(v)) return renderNestedArray(v, lvl, limit);
        const keys = Object.keys(v);
        if (!keys.length) return '{}';
        return '{\n' + keys.map((k) => renderKey(k, v[k], lvl, limit)).join(',\n') + '\n' + pad(lvl) + '}';
    }

    function renderNestedArray(v, lvl, limit) {
        if (!v.length) return '[]';
        return '[' + v.map((x) => renderValue(x, lvl, limit)).join(', ') + ']';
    }

    function renderKey(key, val, lvl, limit) {
        const head = pad(lvl + 1) + JSON.stringify(key) + ': ';
        if (Array.isArray(val)) {
            const keyLevel = lvl + 1;
            if (val.length && val.every(isPrimitive)) return head + renderPrimArray(val, keyLevel, head.length, limit);
            if (val.length && val.every((x) => Array.isArray(x) && x.every(isPrimitive))) {
                return head + renderMatrixArray(val, keyLevel, limit);
            }
            return head + renderNestedArray(val, keyLevel, limit);
        }
        if (val === null || typeof val !== 'object') return head + prim(val);
        return head + renderValue(val, lvl + 1, limit);
    }

    /** 一维原始值数组：能塞进 limit 列就一行，否则贪心折行 */
    function renderPrimArray(v, keyLevel, headLen, limit) {
        const items = v.map(prim);
        const one = '[' + items.join(', ') + ']';
        if (headLen + one.length <= limit) return one;

        const cont = pad(keyLevel + 1);
        let line = '[';
        let lineLen = headLen + 1;
        let out = '';
        let first = true;
        const rest = items.slice();
        while (rest.length) {
            const it = rest[0];
            const sep = first ? '' : ', ';
            if (lineLen + sep.length + it.length + 1 <= limit) {
                line += sep + it;
                lineLen += sep.length + it.length;
                rest.shift();
                first = false;
            } else if (first) {
                line += it;
                lineLen += it.length;
                rest.shift();
                first = false;
            } else {
                out += line + ',\n';
                line = cont;
                lineLen = cont.length;
                first = true;
            }
        }
        return out + line + '\n' + pad(keyLevel) + ']';
    }

    /** 二维原始数组（如地图 md）：每个子数组一行，行内按 limit 折行 */
    function renderMatrixArray(v, lvl, limit) {
        const headLen = pad(lvl + 1).length;
        const rows = v.map((a) => pad(lvl + 1) + renderPrimArray(a, lvl + 1, headLen, limit));
        return '[\n' + rows.join(',\n') + '\n' + pad(lvl) + ']';
    }

    function dump(value, style) {
        const s = style || {};
        const pretty = s.pretty !== false;
        if (!pretty) return JSON.stringify(value);
        const limit = s.limit || LIMIT;
        let text = renderValue(value, 0, limit);
        if (s.crlf !== false) text = text.replace(/\n/g, '\r\n');
        return text;
    }

    function detect(rawText) {
        const t = rawText || '';
        return { pretty: t.indexOf('\n') >= 0, crlf: t.indexOf('\r\n') >= 0 };
    }

    function dumpLike(rawText, value) { return dump(value, detect(rawText)); }

    function sameContent(rawText, value) {
        try { return JSON.stringify(JSON.parse(rawText)) === JSON.stringify(value); }
        catch (e) { return false; }
    }

    return { dump, detect, dumpLike, sameContent, renderValue, INDENT, LIMIT };
});
