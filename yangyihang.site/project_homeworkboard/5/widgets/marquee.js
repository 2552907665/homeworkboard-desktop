/* ==========================================================================
   滚动横幅
   ----
   顶部滚动公告条:内容与速度由后台配置,凭更新时间戳决定是否需要重绘。

   对外暴露:HW.marquee.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.marquee = HW.marquee || {};

// ═══ 滚动横幅:切换栏与作业表之间,内容可在通知后台编辑 ═══
// 速度:跟随后台设定的速度(滚动一圈所需秒数,5~60)
var backendMarqueeSpeed = 20;

var marqueeHasContent = false;  // 后台是否配置了横幅内容

var marqueeVisible = true;      // 本地偏好:是否显示横幅(偏好设置里可关)

var marqueeVersion = null;      // 后台横幅版本(由 meta 心跳带回),null = 尚未建立基线

function applyMarqueeSpeed() {
    var track = document.getElementById('marqueeTrack');
    if (track) track.style.animationDuration = backendMarqueeSpeed + 's';
}

// 横幅最终是否显示 = 后台确实有内容 且 本机没有关掉
function updateMarqueeVisibility() {
    var banner = document.getElementById('marqueeBanner');
    if (banner) banner.hidden = !marqueeHasContent || !marqueeVisible;
}

function setMarqueeContent(text) {
    var banner = document.getElementById('marqueeBanner');
    if (!banner) return;
    var trimmed = (text || '').trim();
    marqueeHasContent = !!trimmed;
    if (!trimmed) { updateMarqueeVisibility(); return; }
    // 必须先取消隐藏再测量:元素隐藏时 clientWidth/offsetWidth 都是 0,
    // 会导致下面算出的重复份数错误(构建完成后按偏好再决定是否隐藏)
    banner.hidden = false;
    var track = document.getElementById('marqueeTrack');
    var safe = HW.notification.escHtml(trimmed);
    var item = '<span class="marquee-text">' + safe + '</span>';

    // 先渲染一份测出完整步长(含右侧间距),再按容器宽度重复填充,
    // 让内容始终铺满横幅、从右到左连贯滚动,不再等宽度足够才显示。
    track.innerHTML = item;
    var first = track.firstElementChild;
    var itemWidth = first ? first.offsetWidth : 0;
    var containerWidth = banner.clientWidth;

    if (itemWidth > 0 && containerWidth > 0) {
        var repeat = Math.ceil(containerWidth / itemWidth) + 1;
        var html = '';
        for (var i = 0; i < repeat; i++) html += item;
        track.innerHTML = html;
        track.style.setProperty('--marquee-shift', '-' + itemWidth + 'px');
    } else {
        // 测量失败(如字体未加载/元素隐藏)时退化为两份,靠 -50% 兜底
        track.innerHTML = item + item;
        track.style.removeProperty('--marquee-shift');
    }

    applyMarqueeSpeed();
    updateMarqueeVisibility();
}

function loadMarquee() {
    fetch('api/get_marquee.php')
        .then(function(r) { return r.json(); })
        .then(function(data) {
            if (data.success) {
                setMarqueeContent(data.content || '');
                backendMarqueeSpeed = data.speed || 20;
                applyMarqueeSpeed();
            }
        })
        .catch(function() { /* 静默失败,横幅可选 */ });
}

// 心跳带回的横幅版本:与本地记录不一致 = 后台改过内容或速度,立即重拉
function syncMarqueeVersion(v) {
    if (v === undefined || v === null) return;
    if (marqueeVersion === null) { marqueeVersion = v; return; }  // 首次只建立基线(页面加载时已拉过)
    if (v !== marqueeVersion) {
        marqueeVersion = v;
        loadMarquee();
    }
}

    // ── 导出到命名空间 ──
    Object.assign(HW.marquee, {
        backendMarqueeSpeed: backendMarqueeSpeed,
        marqueeHasContent: marqueeHasContent,
        marqueeVisible: marqueeVisible,
        marqueeVersion: marqueeVersion,
        applyMarqueeSpeed: applyMarqueeSpeed,
        updateMarqueeVisibility: updateMarqueeVisibility,
        setMarqueeContent: setMarqueeContent,
        loadMarquee: loadMarquee,
        syncMarqueeVersion: syncMarqueeVersion
    });

})(HW);
