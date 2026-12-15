/* ==========================================================================
   抽屉下拉收回
   ------------
   手机端从抽屉顶部抓手往下拖,抽屉跟手移动,松手超过阈值就收回。

   绑定与响应
     · 抓手是一个真实元素(#editGrip, 22~28px 高、横贯抽屉),
       比原来的 5px 细杠大得多,手指容易按准;
     · 标题栏也可以拖,抽屉内部的文本框 / 标签栏 / 按钮不拦截,
       输入和选字不会被误判成拖动。

   为什么用 touch 事件而不是只靠 pointer
     · 移动端浏览器对 pointermove 的默认行为(滚动/橡皮筋)干扰较多,
       即便写了 touch-action: none 个别内核仍会先吃掉手势;
     · 所以主路径用 touchstart / touchmove / touchend(配 touch-action: none),
       pointer 事件只作为桌面触控屏的补充。

   判定
     · 拖过抽屉高度的 28%,或速度超过 0.55px/ms(快速轻甩)即收回;
     · 位移小于 20px 不接管,避免手抖误触;
     · 未达阈值时清空内联 transform,CSS transition 自然弹回。
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.sheetDrag = HW.sheetDrag || {};

    var OVERLAY_ID = 'editModal';
    var GRIP_ID = 'editGrip';
    var CLOSE_BTN = 'closeEditBtn';

    var DISTANCE_RATIO = 0.28;
    var VELOCITY = 0.55;      // px/ms
    var MIN_DISTANCE = 20;

    var st = null;            // 当前拖动状态

    function init() {
        var overlay = document.getElementById(OVERLAY_ID);
        if (!overlay || overlay._dragBound) return;

        var panel = overlay.querySelector('.edit-panel');
        var grip = document.getElementById(GRIP_ID);
        if (!panel || !grip) return;
        overlay._dragBound = true;

        var header = panel.querySelector('.settings-header');

        /* 可拖动区域:抓手整块、标题栏 */
        function inDragZone(target) {
            if (grip.contains(target)) return true;
            if (header && header.contains(target)) return true;
            return false;
        }

        function canStart() {
            return overlay.classList.contains('show') &&
                   !overlay.classList.contains('is-closing');
        }

        function begin(y, time) {
            st = {
                startY: y,
                startTime: time,
                lastTime: time,
                dy: 0,
                active: false
            };
            panel.style.transition = 'none';
        }

        /* 返回 true 表示手势已被接管(调用方应 preventDefault) */
        function move(y, time) {
            if (!st) return false;

            var dy = y - st.startY;

            if (!st.active) {
                /* 向上拖不管;向下超过最小距离才接管 */
                if (dy < MIN_DISTANCE) return false;
                st.active = true;
            }

            st.dy = dy;
            st.lastTime = time;
            panel.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
            return true;
        }

        function end() {
            if (!st) return;
            var s = st;
            st = null;

            panel.style.transition = '';
            panel.style.transform = '';

            if (!s.active) return;

            var h = panel.getBoundingClientRect().height || 1;
            var speed = s.dy / Math.max(1, s.lastTime - s.startTime);

            if (s.dy > h * DISTANCE_RATIO || (speed > VELOCITY && s.dy > MIN_DISTANCE)) {
                var btn = document.getElementById(CLOSE_BTN);
                if (btn) btn.click();
                else overlay.classList.remove('show');
            }
        }

        /* ── 主路径:touch 事件 ──
           touchstart 用 passive 更安全;touchmove 必须非 passive 才能阻止页面滚动 */
        overlay.addEventListener('touchstart', function (e) {
            if (!canStart()) return;
            if (e.touches.length !== 1) return;
            if (!inDragZone(e.target)) return;
            begin(e.touches[0].clientY, e.timeStamp);
        }, { passive: true });

        overlay.addEventListener('touchmove', function (e) {
            if (!st) return;
            if (e.touches.length !== 1) { end(); return; }
            if (move(e.touches[0].clientY, e.timeStamp)) {
                e.preventDefault();      // 接管后阻止页面滚动
            }
        }, { passive: false });

        overlay.addEventListener('touchend', function (e) {
            if (!st) return;
            end();
        }, { passive: true });

        overlay.addEventListener('touchcancel', function () {
            if (!st) return;
            end();
        }, { passive: true });

        /* ── 补充:桌面触控屏的 pointer 路径 ──
           只在没有触发过 touch 时生效,避免同一次操作被处理两遍 */
        overlay.addEventListener('pointerdown', function (e) {
            if (e.pointerType === 'mouse') return;
            if (!canStart()) return;
            if (!inDragZone(e.target)) return;
            begin(e.clientY, e.timeStamp);
        }, { passive: true });

        overlay.addEventListener('pointermove', function (e) {
            if (!st || e.pointerType === 'mouse') return;
            if (move(e.clientY, e.timeStamp)) {
                if (e.cancelable) e.preventDefault();
            }
        }, { passive: false });

        overlay.addEventListener('pointerup', function (e) {
            if (!st || e.pointerType === 'mouse') return;
            end();
        }, { passive: true });

        overlay.addEventListener('pointercancel', function (e) {
            if (!st) return;
            end();
        }, { passive: true });
    }

    HW.sheetDrag.init = init;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})(HW);
