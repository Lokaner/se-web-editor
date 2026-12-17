(function() {
    'use strict';

    let running = false;       // 阻塞式事件（交互 / 接触 / 自动）正在执行
    let parallelRuns = 0;      // 并行事件执行数
    let waitFlag = false;      // 阻塞事件是否正处于「等待帧」 并行事件执行数

    /**
     * @param {Array} list 指令列表
     * @param {Object} ctx 上下文（event 等）
     * @param {{blocking?: boolean}} [opts] blocking=false 表示并行触发，不阻塞玩家
     */
    async function run(list, ctx, opts) {
        const blocking = !(opts && opts.blocking === false);
        if (blocking) {
            if (running) {
                console.warn('[SeCommand] 已在执行');
                return;
            }
            running = true;
        } else {
            parallelRuns++;
        }
        ctx = ctx || {};
        // 并行事件标记：解释器会分帧执行，避免一帧跑完整段长指令把画面卡住
        ctx = Object.assign({}, ctx, {
            parallel: !blocking,
            // 阻塞事件停在等待帧时通知玩家层；并行事件不参与
            onWait: blocking ? (on) => { waitFlag = !!on; } : null,
        });

        try {
            await SeInterpreter.run(list, ctx);
        } catch (e) {
            console.error('[SeCommand] 执行失败:', e);
        } finally {
            if (blocking) running = false;
            else parallelRuns--;
        }
    }

    function isRunning() {
        return running;
    }

    /** 阻塞事件是否正停在「等待帧」上 */
    function isWaiting() {
        return running && waitFlag;
    }

    function isParallelRunning() {
        return parallelRuns > 0;
    }

    function update() {}

    /**
     * 强制清掉执行状态（试玩关闭/重开时用，避免上一局卡在 running 里）
     */
    function reset() {
        running = false;
        parallelRuns = 0;
    }

    window.SeCommand = {
        run,
        isRunning,
        isWaiting,
        isParallelRunning,
        update,
        reset
    };
})();