/**
 * PictureModel.js
 * 画面指令处理（PictureModel）
 *
 * 七种模式（https://scripteditor.miraheze.org/wiki/画面）：
 *   0 跟随：parm[1] 目标（0 主角 / -1 本事件 / 其他事件 id），parm[2] 时间（帧）
 *   1 特写：parm[1] 级别(0 近/1 中/2 远)，parm[4] 等待结束，parm[5] 时间（帧）
 *   2 切换：parm[1] 目标，parm[2] X，parm[3] Y，parm[4] 时间，parm[5] 等待结束
 *   3 色调：parm[1..3] 红/绿/蓝（-100..100），parm[4] 灰（0..100），parm[5] 时间（帧）
 *   4 闪烁：parm[1..3] 红/绿/蓝（-100..100），parm[4] 强度（1..100，越弱衰减越快），
 *           parm[5] 时间（帧）；衰减曲线为按口述的暂定模型，待实机确认
 *   5 震动：parm[1] 固定 0，parm[2] 速度（1..9），parm[3] 强度（1..9），
 *           parm[4] 平滑（0..3），parm[5] 时间（帧）；仅世界层横向位移，UI 不动
 *   6 天气：槽位未确认，暂不处理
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
        if (id === -1) {
            const self = ctx && (ctx.selfEvent || ctx.event);
            if (self && typeof self === 'object') return self;
            if (self != null && window.SeEvent && typeof SeEvent.getById === 'function') {
                return SeEvent.getById(self) || null;
            }
            return null;
        }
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
            const level = p[1] | 0;
            // 原版近/中/远的具体倍数尚未从数据中确认，这里按 2× / 1.5× / 1× 暂定
            const scale = level === 0 ? 2 : (level === 1 ? 1.5 : 1);
            if (!SeCamera.zoomTo) { warn('摄像机没有缩放接口，已跳过'); return; }
            const frames = framesOf(p[5]);
            const wait = !!p[4];
            const task = SeCamera.zoomTo(scale, frames);
            if (wait) await task;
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

        if (mode === 4) {
            const f = {
                r: p[1] ?? 0,
                g: p[2] ?? 0,
                b: p[3] ?? 0,
                strength: p[4] ?? 100
            };
            const frames = framesOf(p[5]);
            if (window.SeRenderer && typeof SeRenderer.setFlash === 'function') {
                SeRenderer.setFlash(f, frames);
            } else {
                warn('渲染器不支持闪烁，已跳过');
            }
            return;
        }

        if (mode === 5) {
            const s = {
                speed: p[2] ?? 5,
                strength: p[3] ?? 4,
                smooth: p[4] ?? 2
            };
            const frames = framesOf(p[5]);
            if (window.SeRenderer && typeof SeRenderer.setShake === 'function') {
                SeRenderer.setShake(s, frames);
            } else {
                warn('渲染器不支持震动，已跳过');
            }
            return;
        }

        warn('模式 ' + mode + ' 的槽位未确认，已跳过：' + JSON.stringify(p));
    }

    handlers.PictureModel = {
        execute: execute
    };
})();
