/* ==========================================================================
   弹窗点击遮罩关闭
   ---------------
   让所有弹窗都能「点空白处随时退出」,不必非要去点右上角的 ×。

   做法:点遮罩时,直接触发该弹窗关闭按钮的 click 事件。
   这样各模块原有的关闭逻辑(退场动画、状态清理、滑块复位)原样执行,
   不需要改动任何既有代码,也不会因为两套关闭路径产生状态不一致。

   三条防误触规则:
     1. 只有按在遮罩空白处、也在遮罩空白处松开,才算点击(从卡片里按下再拖出去不算);
     2. 点在卡片内部任何位置都不关;
     3. 弹窗没有 show 类时不响应。
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.dismiss = HW.dismiss || {};

    /* 遮罩 id → 关闭按钮 id
       找不到关闭按钮时,退化为「移除 show 类」 */
    var REGISTRY = [
        ['settingsModal',      'closeSettingsBtn'],
        ['confirmClearModal',  'closeClearBtn'],
        ['authModal',          'closeAuthBtn'],
        ['historyModal',       'closeHistoryBtn'],
        ['historyDetailModal', 'closeHistoryDetailBtn'],
        ['editModal',          'closeEditBtn'],
        ['trashModal',         'closeTrashBtn'],
        ['calendarModal',      'closeCalendarBtn'],
        ['revisionsModal',     'closeRevisionsBtn'],
        ['donateModal',        'closeDonateBtn'],
        ['contribModal',       'closeContribBtn'],
        ['devModal',           'closeDevBtn'],
        ['helpModal',          'closeHelpBtn'],
        ['guideModal',         'closeGuideBtn']
    ];

    /* 「按下」发生在哪个遮罩上。
       必须按下和松开都在遮罩,才关 —— 从卡片里拖选文字拖到外面松手不算 */
    var pressOn = null;

    function bindOne(overlayId, closeBtnId) {
        var overlay = document.getElementById(overlayId);
        if (!overlay || overlay._dismissBound) return;
        overlay._dismissBound = true;

        overlay.addEventListener('pointerdown', function (e) {
            pressOn = (e.target === overlay) ? overlay : null;
        }, true);

        overlay.addEventListener('click', function (e) {
            var startedOnOverlay = (pressOn === overlay);
            pressOn = null;

            if (!startedOnOverlay) return;                  // 不是从空白处按下的
            if (e.target !== overlay) return;               // 点在卡片内部
            if (!overlay.classList.contains('show')) return; // 本来就没开

            e.stopPropagation();

            var btn = closeBtnId ? document.getElementById(closeBtnId) : null;
            if (btn) {
                btn.click();          // 走原来的关闭流程
            } else {
                overlay.classList.remove('show');
            }
        });
    }

    /* 启动:绑定所有已存在的遮罩。
       页面脚本在 </body> 前执行,DOM 已就绪,可以立即绑 */
    function init() {
        REGISTRY.forEach(function (pair) {
            bindOne(pair[0], pair[1]);
        });
    }

    /* 给不在登记表里的遮罩临时绑定(如 3D 卡片弹出的详情) */
    function register(overlayId, closeBtnId) {
        bindOne(overlayId, closeBtnId);
    }

    HW.dismiss.init = init;
    HW.dismiss.register = register;

    /* 本模块在 DOM 就绪后立即生效,不必等 window.onload */
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})(HW);
