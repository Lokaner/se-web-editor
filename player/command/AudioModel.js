/**
 * AudioModel.js
 * 声音指令（AudioModel）
 *
 * 三种模式（https://scripteditor.miraheze.org/wiki/声音）：
 *   0 背景音乐（BGM，循环）
 *   1 环境音（ENV）
 *   2 音效（SE）
 *
 * JSON 形态：{ path, loop, optiontype, type, layer }
 *   path        音频文件名（不含目录；目录由 optiontype 决定）
 *   loop        是否循环（1 是）
 *   optiontype  0 背景 / 1 环境 / 2 音效（「疑为」，工程数据只出现过 1）
 *
 * 操作（继续播放 / 停止播放 / 从头播放）落在哪个字段尚未确认：
 * 这里约定 path 为空 = 停止该类型；loop = 0 时从头播放一次；loop = 1 时循环。
 *
 * 暴露：window.SeCommandHandlers.AudioModel、window.SeAudio
 */
(function() {
    'use strict';

    const handlers = window.SeCommandHandlers = window.SeCommandHandlers || {};
    const CFG = window.SeConfig || {};
    const PATH = CFG.PATH || {};

    // optiontype → 目录 / 默认循环
    const KINDS = {
        0: { dir: PATH.bgm || 'audio/BGM/', loop: true, name: 'BGM' },
        1: { dir: PATH.env || 'audio/ENV/', loop: false, name: 'ENV' },
        2: { dir: PATH.se || 'audio/SE/', loop: false, name: 'SE' }
    };

    // 每类里正在播放的音频：key = path
    const pools = { 0: new Map(), 1: new Map(), 2: new Map() };

    function kindOf(optiontype) {
        return KINDS[optiontype | 0] || KINDS[1];
    }

    function stopType(optiontype) {
        const pool = pools[optiontype | 0];
        if (!pool) return;
        for (const [, audio] of pool) {
            try {
                audio.pause();
                audio.currentTime = 0;
            } catch (e) { /* 忽略 */ }
        }
        pool.clear();
    }

    function stopAll() {
        stopType(0);
        stopType(1);
        stopType(2);
    }

    function play(path, optiontype, loop) {
        const kind = kindOf(optiontype);
        const pool = pools[optiontype | 0];

        // 背景音乐天然是「同时只放一首」，换曲时停掉旧的
        if ((optiontype | 0) === 0) stopType(0);

        if (typeof Audio !== 'function') return null;   // 无 Audio 环境

        const src = kind.dir + path;
        let audio = pool.get(src);
        if (!audio) {
            audio = new Audio(src);
            pool.set(src, audio);
            audio.addEventListener('ended', () => {
                if (!audio.loop) pool.delete(src);
            });
        }
        audio.loop = !!loop;
        try {
            audio.currentTime = 0;
            const p = audio.play();
            if (p && typeof p.catch === 'function') p.catch(() => { /* 用户未交互时浏览器会拒绝 */ });
        } catch (e) { /* 忽略 */ }
        return audio;
    }

    function stop(path, optiontype) {
        const pool = pools[optiontype | 0];
        if (!pool) return;
        if (!path) {
            stopType(optiontype | 0);
            return;
        }
        const kind = kindOf(optiontype);
        const src = kind.dir + path;
        const audio = pool.get(src);
        if (audio) {
            try {
                audio.pause();
                audio.currentTime = 0;
            } catch (e) { /* 忽略 */ }
            pool.delete(src);
        }
    }

    async function execute(cmd) {
        const p = cmd || {};
        const optiontype = p.optiontype | 0;
        const path = String(p.path || '').trim();
        const loop = p.loop === 1 || p.loop === true;

        if (!path) {
            stop('', optiontype);
            return;
        }
        if (!kindOf(optiontype)) {
            console.warn('[AudioModel] 未知 optiontype=' + optiontype);
            return;
        }
        play(path, optiontype, loop);
    }

    handlers.AudioModel = {
        execute: execute
    };

    // 给试玩关闭时清理用
    window.SeAudio = {
        stopAll: stopAll,
        stopType: stopType,
        stop: stop,
        play: play
    };
})();
