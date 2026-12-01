/**
 * command/PhotoModel.js
 * 图片指令：显示 / 动画 / 隐藏
 * 依赖：SeUI、SeLoader、SeConfig
 */
(function() {
    'use strict';

    const CFG = window.SeConfig;
    const PICTURE_DIR = CFG.PATH.picture;

    /** @type {Map<number, Object>} 编号 → 图片元素 */
    const photos = new Map();

    // ========== 入口 ==========

    function execute(cmd, context) {
        const parm = cmd.parm;
        const mode = parm[0];

        if (mode === 0) showPhoto(parm, cmd.path);
        else if (mode === 1) animatePhoto(parm);
        else if (mode === 2) hidePhoto(parm);
    }

    // ========== 显示 ==========

    function showPhoto(parm, path) {
        const id = parm[1];
        const x = parm[2];
        const y = parm[3];
        const scaleX = parm[4] / 100;
        const scaleY = parm[5] / 100;
        const anchor = parm[6];
        const angle = parm[8];

        // 移除旧的同 id
        const old = photos.get(id);
        if (old) SeUI.removeElement(old);

        const photo = {
            id,
            image: null,
            loading: true,
            x,
            y,
            scaleX,
            scaleY,
            anchor,
            angle,
            anim: null,

            layer: 50,

            update: function() {
                if (!this.anim) return;
                const a = this.anim;
                a.elapsed++;
                const t = Math.min(1, a.elapsed / a.duration);
                this.x = lerp(a.from.x, a.to.x, t);
                this.y = lerp(a.from.y, a.to.y, t);
                this.scaleX = lerp(a.from.scaleX, a.to.scaleX, t);
                this.scaleY = lerp(a.from.scaleY, a.to.scaleY, t);
                this.angle = lerp(a.from.angle, a.to.angle, t);
                this.anchor = a.to.anchor;
                if (t >= 1) this.anim = null;
            },

            draw: function(ctx) {
                if (!this.image || this.loading) return;
                drawOnePhoto(ctx, this);
            }
        };

        photos.set(id, photo);
        SeUI.addElement(photo);

        SeLoader.loadImage(PICTURE_DIR + path)
            .then(img => {
                if (photos.get(id) === photo) {
                    photo.image = img;
                    photo.loading = false;
                }
            })
            .catch(e => {
                console.error('[PhotoModel] 图片加载失败:', path, e);
                if (photos.get(id) === photo) {
                    SeUI.removeElement(photo);
                    photos.delete(id);
                }
            });
    }

    // ========== 动画 ==========

    function animatePhoto(parm) {
        const id = parm[1];
        const duration = parm[7];

        const photo = photos.get(id);
        if (!photo) {
            console.warn('[PhotoModel] 动画目标不存在, id=' + id);
            return;
        }

        photo.anim = {
            from: {
                x: photo.x,
                y: photo.y,
                scaleX: photo.scaleX,
                scaleY: photo.scaleY,
                anchor: photo.anchor,
                angle: photo.angle
            },
            to: {
                x: parm[2],
                y: parm[3],
                scaleX: parm[4] / 100,
                scaleY: parm[5] / 100,
                anchor: parm[6],
                angle: parm[8]
            },
            duration: duration || 1,
            elapsed: 0
        };
    }

    // ========== 隐藏 ==========

    function hidePhoto(parm) {
        const id = parm[1];
        const photo = photos.get(id);
        if (photo) {
            SeUI.removeElement(photo);
            photos.delete(id);
        }
    }

    // ========== 绘制 ==========

    function drawOnePhoto(ctx, photo) {
        const img = photo.image;
        const baseW = img.width * photo.scaleX;
        const baseH = img.height * photo.scaleY;

        // 锚点偏移
        const col = photo.anchor % 3;
        const row = Math.floor(photo.anchor / 3);
        const ox = [0, baseW / 2, baseW][col];
        const oy = [0, baseH / 2, baseH][row];

        ctx.save();
        ctx.translate(photo.x, photo.y);
        if (photo.angle) ctx.rotate(photo.angle * Math.PI / 180);
        ctx.drawImage(img, -ox, -oy, baseW, baseH);
        ctx.restore();
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    // ========== 注册 ==========

    window.SeCommandHandlers = window.SeCommandHandlers || {};
    window.SeCommandHandlers.PhotoModel = {
        execute
    };
})();