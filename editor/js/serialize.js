/**
 * serialize.js — 把 JS 对象写回 Se 的 JSON 文本，尽量逐字节还原原文件风格
 *
 * 真实工程里两种风格：
 *   紧凑：一行，`{"a":1}`（careers / bullets / animations / commonevent）
 *   美观：CRLF + 4 空格缩进 + 文件末尾无换行；原始数组内联；
 *         超长的一维数组按 ~120 列折行，闭括号单独一行。
 *
 * 暴露：window.SeSerialize
 */
(function() {
    'use strict';

    const INDENT = '    ';
    const LIMIT = 120;

    function pad(n) { return INDENT.repeat(n); }

    function isPrimitive(v) {
        return v === null || typeof v !== 'object';
    }

    function prim(v) {
        if (typeof v === 'string') return JSON.stringify(v);
        return String(v);
    }

    /**
     * 值本身（不带 key）：对象、数组都在这里递归
     * @param {*} v
     * @param {number} lvl 该值所处的缩进层级（对象的左花括号位置）
     */
    function renderValue(v, lvl) {
        if (v === null) return 'null';
        if (typeof v !== 'object') return prim(v);
        if (Array.isArray(v)) return renderNestedArray(v, lvl);
        const keys = Object.keys(v);
        if (!keys.length) return '{}';
        const parts = keys.map((k) => renderKey(k, v[k], lvl));
        return '{\n' + parts.join(',\n') + '\n' + pad(lvl) + '}';
    }

    /** 数组作为「值」出现（嵌套数组：[[1,2],[3,4]]），一律内联 */
    function renderNestedArray(v, lvl) {
        if (!v.length) return '[]';
        return '[' + v.map((x) => renderValue(x, lvl)).join(', ') + ']';
    }

    /** key 在 lvl+1 缩进层，值跟在其后 */
    function renderKey(key, val, lvl) {
        const head = pad(lvl + 1) + JSON.stringify(key) + ': ';
        if (Array.isArray(val)) {
            const keyLevel = lvl + 1;
            if (val.length && val.every(isPrimitive)) return head + renderPrimArray(val, keyLevel, head.length);
            return head + renderNestedArray(val, keyLevel);
        }
        if (val === null || typeof val !== 'object') return head + prim(val);
        return head + renderValue(val, keyLevelOf(lvl));
    }

    function keyLevelOf(lvl) { return lvl + 1; }

    /**
     * 一维原始值数组：能塞进 120 列就一行，否则贪心折行
     * 折行时续行缩进 = keyLevel+1，闭括号单独一行、缩进 = keyLevel
     */
    function renderPrimArray(v, keyLevel, headLen) {
        const items = v.map(prim);
        const one = '[' + items.join(', ') + ']';
        if (headLen + one.length <= LIMIT) return one;

        const cont = pad(keyLevel + 1);
        let line = '[';
        // 首行实际宽度 = key 前缀 + "[..."，续行只算自身缩进
        let lineLen = headLen + 1;
        let out = '';
        let first = true;
        const rest = items.slice();
        while (rest.length) {
            const it = rest[0];
            const sep = first ? '' : ', ';
            // 预留 1 列给行尾逗号/闭括号
            if (lineLen + sep.length + it.length + 1 <= LIMIT) {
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

    /**
     * 序列化整个文件
     * @param {*} value
     * @param {{pretty:boolean, crlf:boolean}} style
     * @returns {string}
     */
    function dump(value, style) {
        const s = style || { pretty: true, crlf: true };
        if (!s.pretty) return JSON.stringify(value);
        let text = renderValue(value, 0);
        if (s.crlf) text = text.replace(/\n/g, '\r\n');
        return text;
    }

    /**
     * 从原始文本推断风格
     * @param {string} rawText
     */
    function detect(rawText) {
        const t = rawText || '';
        return { pretty: t.indexOf('\n') >= 0, crlf: t.indexOf('\r\n') >= 0 };
    }

    function dumpLike(rawText, value) {
        return dump(value, detect(rawText));
    }

    /** 内容是否与原始文本语义一致（不比较空白） */
    function sameContent(rawText, value) {
        try {
            return JSON.stringify(JSON.parse(rawText)) === JSON.stringify(value);
        } catch (e) {
            return false;
        }
    }

    window.SeSerialize = { dump, detect, dumpLike, sameContent, renderValue };
})();
