/**
 * PictureModel.js
 * 画面指令处理（PictureModel）
 *
 * 七种模式（https://scripteditor.miraheze.org/wiki/画面）：
 *   0 跟随：parm[1] 目标（0 主角 / -1 本事件 / 其他事件 id），parm[2] 时间（帧）
 *   1 特写：parm[1] 级别，parm[2] 时间，parm[3] 等待结束 —— 引擎暂无缩放，给出警告
 *   2 切换：parm[1] 目标，parm[2] X，parm[3] Y，parm[4] 时间，parm[5] 等待结束
 *   3 色调：parm[1..3] 红/绿/蓝（-100..100），parm[4] 灰（0..100），parm[5] 时间（帧）
 *   4 闪烁 / 5 震动 / 6 天气：槽位未确认，暂不处理
 *
 * 槽位 0/1/2 是「部分确认」的推断（只有模式 3 是工程数据确认的）。
 * 暴露：window.SeCommandHandlers.PictureModel
 */
(function() {
    'use strict';

    const handlers = window.SeCommandHandlers = window.SeCommandHandlers || {};

    function warn(msg) {
        console.warn('[PictureModel] ' + msg);
    }

    function resolveTarget(id, ctx) {
        if (id === 0) return window.SePlayer || null;
        if (id === -1) return (ctx && ctx.event) || null;
        if (window.SeEvent && typeof SeEvent.getById === 'function') {
            return SeEvent.getById(id) || null;
        }
        return null;
    }

    function pixelOf(t) {
        if (!t || typeof t.getPixelPosition !== 'function') return null;
        return t.getPixelPosition();
    }

    function framesOf(v) {
        return Math.max(0, Math.min(600, Number(v) || 0));
    }

    async function execute(cmd, ctx) {
        const p = cmd.parm || [];
        const mode = p[0] | 0;

        if (mode === 0) {
            const t = resolveTarget(p[1], ctx);
            if (!t) { warn('跟随：找不到目标 ' + p[1]); return; }
            if (!SeCamera.follow) { warn('摄像机没有 follow，已跳过'); return; }
            SeCamera.follow(t, framesOf(p[2]));
            return;
        }

        if (mode === 1) {
            // 引擎目前是固定 512×320 视口，没有缩放层
            warn('特写（缩放）暂未实现，已跳过：' + JSON.stringify(p));
            return;
        }

        if (mode === 2) {
            const t = resolveTarget(p[1], ctx);
            let px = null;
            let py = null;
            const pos = pixelOf(t);
            if (pos) {
                px = pos.px;
                py = pos.py;
            } else {
                // 直接指定坐标（世界像素）
                px = Number(p[2]) || 0;
                py = Number(p[3]) || 0;
            }
            if (!SeCamera.panTo) { warn('摄像机没有 panTo，已跳过'); return; }
            const frames = framesOf(p[4]);
            const wait = !!p[5];
            const task = SeCamera.panTo(px, py, frames);
            if (wait) await task;
            return;
        }

        if (mode === 3) {
            const t = {
                r: p[1] ?? 0,
                g: p[2] ?? 0,
                b: p[3] ?? 0,
                gray: p[4] ?? 0
            };
            const frames = framesOf(p[5]);
            if (window.SeRenderer && typeof SeRenderer.setTint === 'function') {
                SeRenderer.setTint(t, frames);
            } else {
                warn('渲染器不支持色调，已跳过');
            }
            return;
        }

        warn('模式 ' + mode + ' 的槽位未确认，已跳过：' + JSON.stringify(p));
    }

    handlers.PictureModel = {
        execute: execute
    };
})();
