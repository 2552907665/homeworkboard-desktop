/* ==========================================================================
   使用说明 / 移动端导航 / 捐助
   -----------------
   使用说明弹窗与首次引导、手机端汉堡菜单、捐助广告与捐助弹窗。

   对外暴露:HW.misc.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.misc = HW.misc || {};

// ═══ 使用说明:完整说明已内嵌为弹窗,不再跳转 guide.html;首次进入自动弹出引导 ═══
function setupHelpGuide() {
    var GUIDE_KEY = 'hw_seen_help';
    var helpModal = document.getElementById('helpModal');
    var guideModal = document.getElementById('guideModal');

    function openFullGuide() {
        guideModal.classList.add('show');
    }
    function closeFullGuide() {
        guideModal.classList.remove('show');
    }

    // 侧边栏「使用说明」:打开完整说明弹窗
    document.getElementById('openHelpBtn').addEventListener('click', openFullGuide);
    document.getElementById('closeGuideBtn').addEventListener('click', closeFullGuide);
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && guideModal.classList.contains('show')) closeFullGuide();
    });

    function markSeen() {
        try { localStorage.setItem(GUIDE_KEY, '1'); } catch (e) {}
    }
    function closeHelp() {
        helpModal.classList.remove('show');
        markSeen();
    }

    document.getElementById('closeHelpBtn').addEventListener('click', closeHelp);
    document.getElementById('startUseBtn').addEventListener('click', closeHelp);
    document.getElementById('openFullHelpBtn').addEventListener('click', function() {
        closeHelp();
        openFullGuide();
    });

    // 首次进入自动弹出(关闭/点开说明后不再弹)
    var seen = false;
    try { seen = localStorage.getItem(GUIDE_KEY) === '1'; } catch (e) {}
    if (!seen) helpModal.classList.add('show');
}

// ═══ 手机端顶部导航栏:汉堡按钮展开/收起侧边栏工具面板 ═══
function setupMobileNav() {
    var toggleBtn = document.getElementById('menuToggleBtn');
    var toggleIcon = document.getElementById('menuToggleIcon');
    var sidebar = document.querySelector('.app-sidebar');
    if (!toggleBtn || !toggleIcon || !sidebar) return;

    function setOpen(open) {
        sidebar.classList.toggle('open', open);
        toggleIcon.querySelector('use').setAttribute('href', open ? '#icon-close' : '#icon-hamburger');
        toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    toggleBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        // 贴纸模式下抽屉只允许收起(进入模式时也走这里),避免它盖住张贴画布
        if (document.body.classList.contains('sticker-mode')) {
            setOpen(false);
            return;
        }
        setOpen(!sidebar.classList.contains('open'));
    });

    // 点击面板里的任意功能条目(图标+文字)后收起面板,弹窗由各自处理器打开
    sidebar.querySelectorAll('.sidebar-action').forEach(function(btn) {
        btn.addEventListener('click', function() {
            setOpen(false);
        });
    });

    // 点击面板之外(日期切换、卡片空白区等)自动收起
    document.addEventListener('click', function(e) {
        if (!sidebar.classList.contains('open')) return;
        if (sidebar.contains(e.target) || toggleBtn.contains(e.target)) return;
        setOpen(false);
    });
}

// ══ 捐助广告 + 捐助弹窗 ══
// 今日视图右上角的小广告:每次刷新/重进页面都会重新出现,
// 关闭只加一个 class,不写 localStorage,所以不需要"记住已关闭"的逻辑
function setupDonateAd() {
    const ad = document.getElementById('donateAd');
    if (!ad) return;
    const qr = document.getElementById('donateAdQr');
    // 广告一进页面就要显示,二维码直接加载(约 51KB,之后走浏览器缓存)
    if (qr && qr.dataset.src) qr.setAttribute('src', qr.dataset.src);
    const closeBtn = document.getElementById('closeDonateAd');
    if (closeBtn) {
        closeBtn.addEventListener('click', function () {
            ad.classList.add('is-hidden');
        });
    }
}

// 二维码只在第一次打开大弹窗时才真正下载(51KB),首屏不为它买单
function openDonateModal() {
    const modal = document.getElementById('donateModal');
    const qr = document.getElementById('donateQr');
    if (!modal) return;
    if (qr && !qr.getAttribute('src') && qr.dataset.src) {
        qr.setAttribute('src', qr.dataset.src);
    }
    modal.classList.add('show');
}

function setupDonateModal() {
    const modal = document.getElementById('donateModal');
    if (!modal) return;
    const closeBtn = document.getElementById('closeDonateBtn');
    if (closeBtn) {
        closeBtn.addEventListener('click', function () {
            modal.classList.remove('show');
        });
    }
}

    // ── 导出到命名空间 ──
    Object.assign(HW.misc, {
        setupHelpGuide: setupHelpGuide,
        setupMobileNav: setupMobileNav,
        setupDonateAd: setupDonateAd,
        openDonateModal: openDonateModal,
        setupDonateModal: setupDonateModal
    });

})(HW);
