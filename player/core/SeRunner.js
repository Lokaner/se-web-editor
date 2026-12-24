/**
 * SeRunner — 播放器主循环（播放器与编辑器试玩共用）
 *
 * 固定步长：默认 30 FPS，每帧最多追 5 步；切标签页回来（elapsed > 200ms）不追帧。
 * 只负责「什么时候 update / draw」，不负责加载数据、不碰 DOM。
 *
 * 用法：
 *   SeRunner.start()                         // 播放器：默认更新/绘制顺序
 *   SeRunner.start({ onError(err, phase) })  // 试玩：出错时自己收尾
 *   SeRunner.stop()
 */
(function() {
    'use strict';

    const DEFAULT_UPDATES = ['SeInput', 'SeRuntimeUI', 'SePlayer', 'SeEvent', 'SeCamera', 'SeUI', 'SeTouch'];
    const DEFAULT_DRAWS = ['SeRenderer', 'SeUI', 'SeTouch'];

    let rafId = 0;
    let running = false;
    let last = -1;
    let acc = 0;

    /** 把模块名解析成 window 上真实存在的模块（不存在的跳过，方便单测） */
    function resolve(names) {
        return names.map((n) => window[n]).filter((m) => m && typeof m === 'object');
    }

    function stop() {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        last = -1;
        acc = 0;
    }

    function start(opts) {
        if (running) return;
        const o = opts || {};
        const fps = o.fps > 0 ? o.fps : 30;
        const frameMs = 1000 / fps;
        const maxSteps = o.maxSteps > 0 ? o.maxSteps : 5;
        const updates = resolve(o.updates || DEFAULT_UPDATES);
        const draws = resolve(o.draws || DEFAULT_DRAWS);
        const onError = typeof o.onError === 'function' ? o.onError : null;
        const onFrame = typeof o.onFrame === 'function' ? o.onFrame : null;

        running = true;
        last = -1;
        acc = 0;

        function fail(phase, err) {
            console.error('[SeRunner] ' + phase + '出错', err);
            stop();
            if (onError) onError(err, phase);
        }

        function frame(ts) {
            if (!running) return;
            rafId = requestAnimationFrame(frame);

            if (last < 0) {
                last = ts;
                return;
            }

            let elapsed = ts - last;
            last = ts;
            if (elapsed > 200) elapsed = frameMs;

            acc += elapsed;

            let steps = 0;
            while (acc >= frameMs && steps < maxSteps) {
                try {
                    for (let i = 0; i < updates.length; i++) updates[i].update();
                } catch (e) {
                    fail('更新', e);
                    return;
                }
                acc -= frameMs;
                steps++;
            }
            if (steps >= maxSteps) acc = 0;

            try {
                for (let i = 0; i < draws.length; i++) draws[i].draw();
            } catch (e) {
                fail('绘制', e);
                return;
            }

            if (onFrame) onFrame();
        }

        rafId = requestAnimationFrame(frame);
    }

    window.SeRunner = {
        start,
        stop,
        isRunning() { return running; }
    };
})();
