/* ==========================================================================
   通知与提示音
   ------
   按 id 增量轮询后台通知、提示音播放与自动播放解锁、铃铛未读徽标、历史通知弹窗。

   对外暴露:HW.notification.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.notification = HW.notification || {};

// ═══ 通知轮询（增量拉取：按 id 游标计数，不依赖自增 id 连续） ═══
// 打开页面立即检查一次，之后每 15 秒检查增量。
function startNotifPolling() {
    checkNotifications();
    setInterval(checkNotifications, 15000);
}

function checkNotifications() {
    var first = nfFirstPoll;
    var url = 'api/get_notifications.php';
    if (first) {
        // 首次优先用本机已读游标，补上之前没看过的通知；
        // 从没打开过网站时没有游标，只拉最近 50 条，挑最新一条当公告，不把全部历史算未读
        if (nfSeenId > 0) url += '?after=' + nfSeenId;
    } else {
        url += '?after=' + nfLatestId;
    }

    fetch(url)
        .then(function(r) { return r.json(); })
        .then(function(data) {
            if (!data.success) return;
            nfFirstPoll = false;

            var news = data.notifications || [];
            var latest = data.latest_id || 0;

            if (first && nfSeenId === 0) {
                // 首次访问：把最新一条当作公告展示一次，并记下已读游标
                if (news.length > 0) {
                    var newest = news[news.length - 1];
                    HW.view.showAdminNotification(newest.content, newest.time);
                    nfLatestId = newest.id;
                }
                nfSeenId = latest;
                saveNotifSeenId();
                return;
            }

            if (news.length > 0) {
                nfUnreadCount += news.length;
                updateBellBadge(nfUnreadCount);
                var latestNews = news[news.length - 1];
                HW.view.showAdminNotification(latestNews.content, latestNews.time);
            }

            if (latest > nfLatestId) nfLatestId = latest;
            // after 查询在没有新数据时 latest_id 为 0，用已读游标兜底
            if (nfLatestId < nfSeenId) nfLatestId = nfSeenId;
        })
        .catch(function() { /* 静默失败 */ });
}

// ═══ Notification System ═══
let nfLatestId = 0;       // 本页会话已经拉到的最新通知 id

let nfFirstPoll = true;   // 首次检查用已读游标补齐未读，之后只拉增量

let nfBannerTimer = null;

let nfUnreadCount = 0;

// 本机已读游标：打开「通知历史」或首次访问时推进，用来计算铃铛红点
const NF_SEEN_KEY = 'hw_notifications_seen_id';

let nfSeenId = 0;

try { nfSeenId = parseInt(localStorage.getItem(NF_SEEN_KEY), 10) || 0; } catch (e) {}

function saveNotifSeenId() {
    try { localStorage.setItem(NF_SEEN_KEY, String(nfSeenId)); } catch (e) {}
}

// 提示音:成功 / 失败 / 通知 三类场景各用一个音频文件
// 版本号用于换音效后绕开浏览器缓存;以后替换音频时同步改这里
var SOUND_FILES = {
    success: 'assets/audio/audio-success.wav?v=1',
    error:   'assets/audio/audio-error.wav?v=1',
    notify:  'assets/audio/audio-notify.wav?v=1'
};

var soundPlayers = {};      // kind -> Audio

var soundPlayCounts = {};   // kind -> 正式播放次数,用于让解锁收尾让位给正在播的提示音

var audioUnlocked = false;  // 是否已借用户手势解锁播放权限

function getSound(kind) {
    if (!soundPlayers[kind]) {
        var a = new Audio(SOUND_FILES[kind]);
        a.preload = 'metadata';   // 先只取头,首次手势时再完整加载
        soundPlayers[kind] = a;
        soundPlayCounts[kind] = 0;
    }
    return soundPlayers[kind];
}

// 手机浏览器(尤其 iOS Safari)只放行「在用户手势内真实播放过」的媒体元素,
// 所以首次点击/触摸时把三类音效都静音播一下完成解锁,播起来后立刻暂停复位。
function unlockNotificationAudio() {
    if (audioUnlocked) return;
    var kinds = Object.keys(SOUND_FILES);
    var remaining = kinds.length;
    var anyOk = false;

    kinds.forEach(function (kind) {
        var a = getSound(kind);
        var keepVolume = a.volume;
        var mark = soundPlayCounts[kind];
        a.volume = 0;

        function settle(ok) {
            if (ok) {
                // 期间已有正式提示音接管时,不能把它暂停掉
                if (soundPlayCounts[kind] === mark) {
                    try { a.pause(); a.currentTime = 0; } catch (e) {}
                }
                anyOk = true;
            }
            a.volume = keepVolume;
            if (--remaining === 0) audioUnlocked = anyOk;
        }

        try {
            var p = a.play();
            if (p && typeof p.then === 'function') {
                p.then(function () { settle(true); }, function () { settle(false); });
            } else {
                settle(true);
            }
        } catch (e) { settle(false); }
    });
}

// 横幅类型 → 音效:error 用低沉失败音,admin 用通知铃音,其余(成功)用清脆成功音
function soundForBannerType(type) {
    if (type === 'error') return 'error';
    if (type === 'admin') return 'notify';
    return 'success';
}

function playSound(kind) {
    var a = getSound(kind);
    soundPlayCounts[kind]++;
    try {
        a.currentTime = 0;   // 连续触发时从头重播,不叠加
        a.volume = 1;
        var p = a.play();
        // 被自动播放策略拦截或文件缺失时静默跳过,不影响提示本身
        if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) { /* audio not supported */ }
}

function updateBellBadge(count) {
    const badge = document.getElementById('bellBadge');
    nfUnreadCount = count;
    badge.textContent = count > 99 ? '99+' : count;
    if (count > 0) badge.classList.add('show');
    else badge.classList.remove('show');
}

// 通知列表通过 get_notifications.php 拉取，新通知由 startNotifPolling 检测

async function loadHistoryModal() {
    const list = document.getElementById('nfHistoryList');
    list.innerHTML = '<li class="nf-history-empty">' + HW.tr('加载中...') + '</li>';
    try {
        const res = await fetch('api/get_notifications.php');
        const data = await res.json();
        // 全量接口带回最新 id，顺手推进已读游标
        if (data.latest_id && data.latest_id > nfSeenId) {
            nfSeenId = data.latest_id;
            saveNotifSeenId();
        }
        const all = data.all || [];
        if (all.length === 0) {
            list.innerHTML = '<li class="nf-history-empty">' + HW.tr('暂无通知记录') + '</li>';
            return;
        }
        list.innerHTML = all.slice().reverse().map(n => {
            const safe = escHtml(n.content);
            return `<li class="nf-history-item"><span class="nf-history-time">${n.time}</span><span class="nf-history-text">${safe}</span></li>`;
        }).join('');
    } catch(e) {
        list.innerHTML = '<li class="nf-history-empty">' + HW.tr('加载失败') + '</li>';
    }
}

function escHtml(s) {
    const d = document.createElement('div');
    d.textContent = s;
    // 额外转义双引号：输出还会被放进 HTML 属性值（data-restore/data-delete 等）
    return d.innerHTML.replace(/"/g, '&quot;');
}

function setupNotificationSystem() {
    // Close banner
    document.getElementById('nfClose').addEventListener('click', () => {
        const banner = document.getElementById('notificationBanner');
        banner.classList.remove('show');
        banner.style.background = '';
        if (nfBannerTimer) clearTimeout(nfBannerTimer);
    });

    // History modal
    const historyModal = document.getElementById('historyModal');
    document.getElementById('openHistoryBtn').addEventListener('click', () => {
        historyModal.classList.add('show');
        nfUnreadCount = 0;
        updateBellBadge(0);
        // 打开历史视为全部已读，刷新后不再重复弹同一条通知
        nfSeenId = Math.max(nfSeenId, nfLatestId);
        saveNotifSeenId();
        loadHistoryModal();
    });
    document.getElementById('closeHistoryBtn').addEventListener('click', () => {
        historyModal.classList.remove('show');
    });

    // 通知推送由 startNotifPolling 轮询承载
}

    // ── 导出到命名空间 ──
    Object.assign(HW.notification, {
        startNotifPolling: startNotifPolling,
        checkNotifications: checkNotifications,
        nfLatestId: nfLatestId,
        nfFirstPoll: nfFirstPoll,
        nfBannerTimer: nfBannerTimer,
        nfUnreadCount: nfUnreadCount,
        NF_SEEN_KEY: NF_SEEN_KEY,
        nfSeenId: nfSeenId,
        saveNotifSeenId: saveNotifSeenId,
        SOUND_FILES: SOUND_FILES,
        soundPlayers: soundPlayers,
        soundPlayCounts: soundPlayCounts,
        audioUnlocked: audioUnlocked,
        getSound: getSound,
        unlockNotificationAudio: unlockNotificationAudio,
        soundForBannerType: soundForBannerType,
        playSound: playSound,
        updateBellBadge: updateBellBadge,
        loadHistoryModal: loadHistoryModal,
        escHtml: escHtml,
        setupNotificationSystem: setupNotificationSystem
    });

})(HW);
