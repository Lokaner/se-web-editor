/**
 * SeTint.js
 * 画面色调（PictureModel 模式 3）与画面闪烁（模式 4）的像素运算。
 *
 * 公式（来自 https://scripteditor.miraheze.org/wiki/画面#色调，顺序不能换）：
 *   1. 先偏移、暂不裁剪：r += 红 × 2.55（绿/蓝同理）
 *   2. 再按 Rec.601 亮度混灰：Y = 0.299r + 0.587g + 0.114b，三通道按 灰/100 向 Y 靠
 *   3. 最后四舍五入并夹到 0..255
 *
 * 闪烁：RGB 同样按 -100~100 做通道偏移；强度 1~100，越弱衰减越快。
 * 衰减曲线（待实机确认）：峰值 = strength/100，进度 p 时
 *   factor = (strength/100) * (1-p)^(100/strength)
 * 这样强度 100 为线性衰减，强度越小衰减越快。
 *
 * 暴露：window.SeTint = { tintPixel, applyToCanvas, applyToImageData, isIdentity,
 *                         flashNorm, flashFactor, flashPixel, applyFlashToImageData, applyFlashToCanvas }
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

    /** 闪烁参数标准化：RGB -100..100，强度 1..100，帧数 1..600 */
    function flashNorm(f) {
        f = f || {};
        return {
            r: clamp(Number(f.r) || 0, -100, 100),
            g: clamp(Number(f.g) || 0, -100, 100),
            b: clamp(Number(f.b) || 0, -100, 100),
            strength: clamp(Number(f.strength) || 1, 1, 100),
            frames: Math.max(1, Math.min(600, (Number(f.frames) || 1) | 0))
        };
    }

    /** 闪烁在进度 progress（0~1）时的衰减系数 */
    function flashFactor(strength, progress) {
        const s = clamp(Number(strength) || 1, 1, 100);
        const p = clamp(Number(progress) || 0, 0, 1);
        return (s / 100) * Math.pow(1 - p, 100 / s);
    }

    /** 闪烁逐像素（测试用）：返回 [r,g,b] */
    function flashPixel(r, g, b, f, progress) {
        const n = flashNorm(f);
        const k = flashFactor(n.strength, progress);
        return [
            clamp(Math.round(r + n.r * 2.55 * k), 0, 255),
            clamp(Math.round(g + n.g * 2.55 * k), 0, 255),
            clamp(Math.round(b + n.b * 2.55 * k), 0, 255)
        ];
    }

    /** 闪烁就地处理 ImageData */
    function applyFlashToImageData(img, f, progress) {
        if (!img || !img.data) return img;
        const n = flashNorm(f);
        const k = flashFactor(n.strength, progress);
        const dr = n.r * 2.55 * k;
        const dg = n.g * 2.55 * k;
        const db = n.b * 2.55 * k;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
            d[i] = clamp(Math.round(d[i] + dr), 0, 255);
            d[i + 1] = clamp(Math.round(d[i + 1] + dg), 0, 255);
            d[i + 2] = clamp(Math.round(d[i + 2] + db), 0, 255);
        }
        return img;
    }

    /** 对整块画布应用闪烁 */
    function applyFlashToCanvas(ctx, w, h, f, progress) {
        const n = flashNorm(f);
        if (n.r === 0 && n.g === 0 && n.b === 0) return;
        const img = ctx.getImageData(0, 0, w, h);
        applyFlashToImageData(img, n, progress);
        ctx.putImageData(img, 0, 0);
    }

    window.SeTint = {
        tintPixel: tintPixel,
        applyToImageData: applyToImageData,
        applyToCanvas: applyToCanvas,
        isIdentity: isIdentity,
        norm: norm,
        flashNorm: flashNorm,
        flashFactor: flashFactor,
        flashPixel: flashPixel,
        applyFlashToImageData: applyFlashToImageData,
        applyFlashToCanvas: applyFlashToCanvas
    };
})();
