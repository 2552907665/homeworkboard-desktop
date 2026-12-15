/* ==========================================================================
   启动入口
   ----
   DOM 就绪后的首屏处理,以及 window.onload 里依次调用各模块的初始化函数。
    * 必须最后加载:它调用的 init / setup 来自前面所有模块。

   对外暴露:HW.boot.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.boot = HW.boot || {};

window.onload = async () => {
    // 首次用户手势时解锁 audio.wav 的播放权限(浏览器自动播放策略要求)
    // 不挂 once:万一手势里没解锁成功,下次点击还能再试
    function grantAudio() {
        HW.notification.unlockNotificationAudio();
    }
    document.addEventListener('click', grantAudio);
    document.addEventListener('touchstart', grantAudio);
    // 所有快捷标签统一从 tags.json 加载;失败时沿用内置默认值
    await HW.tags.loadTagGroups();

    HW.countdown.initCountdown();
    HW.table.setupEditableCells();
    HW.table.setupRowReorder();     // 按住科目前的三个杠拖拽调序(顺序保存在本机)
    HW.view.setupViewSwitcher();
    HW.prefs.setupSettings();
    HW.authmodal.setupAuthModal();
    HW.misc.setupHelpGuide();
    // 先把功能菜单放到当前断点对应的容器里,再绑移动端抽屉的“点条目自动收起”,
    // 否则手机端后移进侧栏的按钮会漏掉收起监听
    HW.modules.setupToolsPlacement();
    HW.misc.setupMobileNav();
    HW.modules.setupSidebarTools();
    HW.stickers.setupStickers();       // 贴纸系统:样式/大小选择、张贴、保存到本机
    HW.misc.setupDonateAd();       // 今日视图右上角捐助广告(刷新即重现)
    HW.misc.setupDonateModal();
    HW.board.setupPersonSheet();
    HW.modules.setupSideModules();          // 侧栏模块展开状态:默认收起,按上次记忆恢复
    HW.board.setupContribBoard();   // 不 await:榜单是附属信息,不该拖慢作业数据首屏
    HW.revisions.refreshRevisionModule();     // 不 await:修订摘要同样是附属信息
    HW.soundmeter.setupSoundMeter();     // 自习声场:默认不申请麦克风,点击后才启动

    // ── 清空操作：滑动确认式（松手即触发，数据移入回收站） ──
    const confirmClearModal = document.getElementById('confirmClearModal');
    const slideClear = HW.slideconfirm.setupSlideConfirm(document.getElementById('slideClearConfirm'), HW.trash.handleTrashClear);
    document.getElementById('clearBtn').addEventListener('click', () => {
        if (HW.state.currentView !== 'today') return;
        confirmClearModal.classList.add('show');
        // 等待模态框可见后再重置滑块位置（需要正确的 clientWidth）
        setTimeout(() => slideClear.reset(), 50);
    });
    // 弹窗可通过 × 或点遮罩空白处退出(遮罩逻辑统一在 ui/dismiss.js)
    document.getElementById('closeClearBtn').addEventListener('click', () => {
        confirmClearModal.classList.remove('show');
        slideClear.reset();
    });
    // ── 回收站 ──
    const trashModal = document.getElementById('trashModal');
    document.getElementById('openTrashBtn').addEventListener('click', () => {
        trashModal.classList.add('show');
        HW.trash.loadTrashList();
    });
    document.getElementById('closeTrashBtn').addEventListener('click', () => trashModal.classList.remove('show'));
    // 页面启动时预加载回收站数量徽章
    HW.trash.updateTrashBadge();

    // ── 历史记录日历 ──
    const calendarModal = document.getElementById('calendarModal');
    document.getElementById('openCalendarBtn').addEventListener('click', HW.calendar.openCalendarModal);
    document.getElementById('closeCalendarBtn').addEventListener('click', () => calendarModal.classList.remove('show'));
    document.getElementById('calPrev').addEventListener('click', () => {
        HW.calendar.calMonth--; if (HW.calendar.calMonth < 0) { HW.calendar.calMonth = 11; HW.calendar.calYear--; }
        HW.calendar.renderCalendar();
    });
    document.getElementById('calNext').addEventListener('click', () => {
        HW.calendar.calMonth++; if (HW.calendar.calMonth > 11) { HW.calendar.calMonth = 0; HW.calendar.calYear++; }
        HW.calendar.renderCalendar();
    });

    // ── 修订记录 ──
    // 不直接传函数:openRevisionsModal 的第一个参数是日期,直接绑会把事件对象当日期
    document.getElementById('openRevisionsBtn').addEventListener('click', function () {
        HW.revisions.openRevisionsModal();
    });
    document.getElementById('closeRevisionsBtn').addEventListener('click', () => {
        document.getElementById('revisionsModal').classList.remove('show');
    });

    // ── 作业分享图 ──
    document.getElementById('shareHomeworkBtn').addEventListener('click', HW.image.handleShareImage);

    // ── 长轮询同步 ──
    HW.data.startPolling();
    HW.notification.startNotifPolling();
    HW.data.startPresence();   // 在线人数心跳(独立于轮询,所有视图都有效)

    // ── 滚动横幅:加载一次 + 每 60s 刷新(内容不常变) ──
    HW.marquee.loadMarquee();
    setInterval(HW.marquee.loadMarquee, 60000);

    HW.notification.setupNotificationSystem();
    // 侧边栏日期:先用本机日期兜底显示(离线/接口失败时也可见),
    // 服务器数据返回后会用 result.data.date 覆盖为服务器日期
    var dateEl = document.getElementById('dateDisplay');
    if (dateEl && !dateEl.textContent) dateEl.textContent = HW.calendar.toDateStr(new Date());
    await HW.data.loadHomeworkData('today');
    HW.state.pollVersion = HW.state.currentDataVersion;

    // ── 隐藏入口：3 秒内连击侧边栏标题 5 次 → 开发者面板 ──
    (function setupDevEntry() {
        var titleEl = document.querySelector('.sidebar-brand');
        if (!titleEl) return;
        var clickCount = 0;
        var clickTimer = null;
        titleEl.style.cursor = 'default';
        titleEl.addEventListener('click', function(e) {
            e.preventDefault();  // 阻止 <a> 默认跳转刷新,确保连击计数不被重置
            clickCount++;
            if (clickCount === 1) {
                clickTimer = setTimeout(function() { clickCount = 0; }, 3000);
            }
            if (clickCount >= 5) {
                clearTimeout(clickTimer);
                clickCount = 0;
                document.getElementById('devModal').classList.add('show');
            }
        });
        document.getElementById('closeDevBtn').addEventListener('click', function() {
            document.getElementById('devModal').classList.remove('show');
        });
        // 进入管理后台前需通过管理员密码验证
        document.getElementById('adminEntryLink').addEventListener('click', function(e) {
            e.preventDefault();
            document.getElementById('devModal').classList.remove('show');
            HW.authmodal.withAdminPassword(HW.tr('进入通知管理后台需要管理员密码'), function(password, retry) {
                fetch('api/auth.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password: password })
                })
                .then(function(r) { return r.json(); })
                .then(function(result) {
                    if (result.success) {
                        // 仅交给当前标签页会话，后台页据此免二次输入；不写入 localStorage
                        try { sessionStorage.setItem('hw_admin_pass', password); } catch (err) {}
                        window.location.href = 'admin.html';
                    } else {
                        HW.view.showToast(result.message || HW.tr('管理员密码错误'), 'error', 3000);
                        if (result.code === 401) retry();
                    }
                })
                .catch(function() { HW.view.showToast(HW.tr('验证失败，请检查网络'), 'error', 3000); });
            });
        });
    })();

    // 首屏今日视图也播放入场:趁入口遮罩淡出的同时让科目行依次滑入
    HW.view.restartTodayEntrance();

    const entryLoader = document.getElementById('pageEntryLoader');
    if (entryLoader) {
        entryLoader.classList.add('hidden');
        setTimeout(() => entryLoader.remove(), 600);
    }
};

// 脚本在 </body> 前执行,表格已在 DOM 中:页面首屏就套用本机保存的行顺序,
// 避免先按默认顺序渲染再跳动一次
HW.table.applySavedRowOrder();

// 贴纸也直接按本机数据渲染,不等 window.onload 与网络请求
HW.stickers.renderStickers();

// 兜底:若 window.onload 被外部慢资源(字体/CDN)拖住迟迟未触发,4 秒后强制淡出入口加载遮罩,避免卡死在加载页
setTimeout(() => {
    const el = document.getElementById('pageEntryLoader');
    if (el && el.parentNode) {
        el.classList.add('hidden');
        setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 600);
    }
}, 4000);

})(HW);
