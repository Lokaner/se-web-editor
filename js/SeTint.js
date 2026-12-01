/**
 * SeTint.js
 * 画面色调（PictureModel 模式 3）的精确像素运算。
 *
 * 公式（来自 https://scripteditor.miraheze.org/wiki/画面#色调，顺序不能换）：
 *   1. 先偏移、暂不裁剪：r += 红 × 2.55（绿/蓝同理）
 *   2. 再按 Rec.601 亮度混灰：Y = 0.299r + 0.587g + 0.114b，三通道按 灰/100 向 Y 靠
 *   3. 最后四舍五入并夹到 0..255
 *
 * 暴露：window.SeTint = { tintPixel, applyToCanvas, applyToImageData, isIdentity }
 */
(function() {
    'use strict';

    function clamp(v, min, max) {
        return v < min ? min : (v > max ? max : v);
    }

    /** 参数标准化：红绿蓝 -100..100，灰 0..100 */
    function norm(t) {
        t = t || {};
        return {
            r: clamp(Number(t.r) || 0, -100, 100),
            g: clamp(Number(t.g) || 0, -100, 100),
            b: clamp(Number(t.b) || 0, -100, 100),
            gray: clamp(Number(t.gray) || 0, 0, 100)
        };
    }

    function isIdentity(t) {
        const n = norm(t);
        return n.r === 0 && n.g === 0 && n.b === 0 && n.gray === 0;
    }

    /** 单像素（测试用）：返回 [r,g,b] */
    function tintPixel(r, g, b, t) {
        const n = norm(t);
        const k = n.gray / 100;

        // 1. 偏移（不裁剪）
        const r1 = r + n.r * 2.55;
        const g1 = g + n.g * 2.55;
        const b1 = b + n.b * 2.55;

        // 2. Rec.601 亮度混灰（用未裁剪的值）
        const y = 0.299 * r1 + 0.587 * g1 + 0.114 * b1;

        // 3. 四舍五入 + 裁剪
        return [
            clamp(Math.round(r1 * (1 - k) + y * k), 0, 255),
            clamp(Math.round(g1 * (1 - k) + y * k), 0, 255),
            clamp(Math.round(b1 * (1 - k) + y * k), 0, 255)
        ];
    }

    /** 就地处理 ImageData（渲染器每帧调用） */
    function applyToImageData(img, t) {
        if (!img || !img.data) return img;
        const n = norm(t);
        if (isIdentity(n)) return img;

        const k = n.gray / 100;
        const dr = n.r * 2.55;
        const dg = n.g * 2.55;
        const db = n.b * 2.55;

        // 展开成线性式：out = r*RR + g*RG + b*RB + CR
        const RR = 1 - k + 0.299 * k;
        const RG = 0.587 * k;
        const RB = 0.114 * k;
        const GR = 0.299 * k;
        const GG = 1 - k + 0.587 * k;
        const GB = 0.114 * k;
        const BR = 0.299 * k;
        const BG = 0.587 * k;
        const BB = 1 - k + 0.114 * k;
        const mixed = 0.299 * dr + 0.587 * dg + 0.114 * db;
        const CR = dr * (1 - k) + k * mixed;
        const CG = dg * (1 - k) + k * mixed;
        const CB = db * (1 - k) + k * mixed;

        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
            const r = d[i];
            const g = d[i + 1];
            const b = d[i + 2];
            d[i] = clamp(Math.round(r * RR + g * RG + b * RB + CR), 0, 255);
            d[i + 1] = clamp(Math.round(r * GR + g * GG + b * GB + CG), 0, 255);
            d[i + 2] = clamp(Math.round(r * BR + g * BG + b * BB + CB), 0, 255);
        }
        return img;
    }

    /** 对整块画布应用（渲染器用） */
    function applyToCanvas(ctx, w, h, t) {
        if (isIdentity(t)) return;
        const img = ctx.getImageData(0, 0, w, h);
        applyToImageData(img, t);
        ctx.putImageData(img, 0, 0);
    }

    window.SeTint = {
        tintPixel: tintPixel,
        applyToImageData: applyToImageData,
        applyToCanvas: applyToCanvas,
        isIdentity: isIdentity,
        norm: norm
    };
})();
