'use strict';

/**
 * 桌面版补丁定义
 *
 * 每项补丁 = 把源项目文件里的一段原文，替换成桌面版需要的版本。
 *   寻找 anchor（必须唯一），替换为 replacement。
 *
 * 为什么这么做：源项目（服务器那份）要维持原样，桌面版的额外改动
 * 只在打包时叠加。同步脚本每次从源项目重新拷贝文件，再应用这些补丁，
 * 所以你在源项目里怎么改都不会丢，补丁也不会被覆盖。
 */

module.exports = [
  {
    file: 'admin.html',
    name: '页头加返回按钮样式',
    anchor: `.header {
    width: 100%; padding: 14px 24px;
    background: var(--color-canvas);
    border-bottom: 1px solid var(--color-hairline);
    text-align: center;
}`,
    replacement: `.header {
    width: 100%; padding: 14px 24px;
    background: var(--color-canvas);
    border-bottom: 1px solid var(--color-hairline);
    text-align: center;
    position: relative;
}

/* 返回作业板：绝对定位在头部左侧，不破坏原有居中的标题排版 */
.header-back {
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    font-size: 13px;
    font-weight: 500;
    color: var(--color-ink-muted);
    background: transparent;
    border: 1px solid var(--color-hairline);
    border-radius: 8px;
    cursor: pointer;
    text-decoration: none;
    transition: background .16s, color .16s, border-color .16s;
    white-space: nowrap;
}
.header-back:hover {
    background: var(--color-hover, rgba(0,0,0,.045));
    color: var(--color-ink);
    border-color: var(--color-ink-muted);
}
.header-back:active { transform: translateY(-50%) scale(.97); }
.header-back .arrow { font-size: 15px; line-height: 1; }

/* 窄屏时收成只剩箭头，避免挤掉标题 */
@media (max-width: 640px) {
    .header-back { left: 10px; padding: 7px 10px; }
    .header-back .label { display: none; }
}`,
  },
  {
    file: 'admin.html',
    name: '密码遮罩内的返回按钮样式',
    anchor: `.auth-gate.show { display: flex; }`,
    replacement: `.auth-gate.show { display: flex; }

/* 验证遮罩是 fixed 全屏且 z-index:900，会盖住头部的返回按钮，
   所以遮罩内部单独放一个返回入口，保证没进后台也能退回作业板 */
.auth-gate-back {
    position: absolute;
    top: 20px;
    left: 20px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 16px;
    font-size: 13px;
    font-weight: 500;
    color: var(--color-ink-muted);
    background: var(--color-canvas);
    border: 1px solid var(--color-hairline);
    border-radius: 8px;
    text-decoration: none;
    transition: background .16s, color .16s, border-color .16s, transform .12s;
}
.auth-gate-back:hover {
    color: var(--color-ink);
    border-color: var(--color-ink-muted);
}
.auth-gate-back:active { transform: scale(.97); }
.auth-gate-back .arrow { font-size: 15px; line-height: 1; }`,
  },
  {
    file: 'admin.html',
    name: '页头返回按钮',
    anchor: `<div class="header">
    <h1>通知管理后台</h1>`,
    replacement: `<div class="header">
    <a class="header-back" href="homeworkClass5.html" title="返回作业板主页" id="backHomeBtn">
        <span class="arrow">←</span><span class="label">返回作业板</span>
    </a>
    <h1>通知管理后台</h1>`,
  },
  {
    file: 'admin.html',
    name: '密码遮罩返回按钮',
    anchor: `<div class="auth-gate show" id="authGate">
    <div class="auth-gate-card">`,
    replacement: `<div class="auth-gate show" id="authGate">
    <a class="auth-gate-back" href="homeworkClass5.html" title="返回作业板主页">
        <span class="arrow">←</span> 返回作业板
    </a>
    <div class="auth-gate-card">`,
  },
  // 注：桌面版此前有两条把 8GB 机器强制判低配的补丁（lowMem<=8、DPR 1.25），
  // 实测画质明显发糊（关抗锯齿 + 贴图减半），而对帧率几乎没有增益，已移除；
  // 现沿用源码的 <=4 低配阈值，8GB 机器走全质量渲染（deviceHints 上报真实内存）。
  {
    file: 'widgets/soundmeter.js',
    name: '音量卡死看门狗（变量声明）',
    anchor: `    var calibrating = false, calibStart = 0, calibValues = [];
    var silentSince = 0, noSignal = false;`,
    replacement: `    var calibrating = false, calibStart = 0, calibValues = [];
    var silentSince = 0, noSignal = false;

    // ── 卡死看门狗 ─────────────────────────────────────────────
    // 旧偏移（存在 localStorage 里）如果是在比现在更吵的环境校出来的，
    // 换到安静环境后 rawDb - offset 会长期停在下限，读数就"永远 30 不动"。
    // 同理，第一次校准如果恰好赶上静音/极安静的瞬间，也会锁死。
    // 这里持续观察：如果连续一段时间读数几乎不动 AND 长期贴着下限，
    // 就判定偏移失效，自动重新校准一次（并覆盖 localStorage）。
    var stuckSince = 0, stuckLast = null, recalibCount = 0;
    var STUCK_WINDOW_MS = 6000;   // 连续 6 秒读数几乎不变 → 判为卡死
    var STUCK_EPSILON = 0.8;      // 变化小于 0.8 dB 视为"没动"
    var STUCK_NEAR_MIN = 3;       // 距下限 3 dB 以内视为"贴底"
    var MAX_RECALIB = 3;          // 自动重校准最多触发 3 次，避免无限循环`,
  },
  {
    file: 'widgets/soundmeter.js',
    name: '音量卡死看门狗（采样内检测）',
    anchor: `        // 上升快、回落慢,读数不抖但能及时反映变吵
        if (smoothed == null) smoothed = db;
        else smoothed += (db - smoothed) * (db > smoothed ? 0.35 : 0.12);`,
    replacement: `        // 上升快、回落慢,读数不抖但能及时反映变吵
        if (smoothed == null) smoothed = db;
        else smoothed += (db - smoothed) * (db > smoothed ? 0.35 : 0.12);

        // 卡死看门狗:读数长期不动且贴底 → 偏移失效,自动重校准
        if (smoothed <= DB_MIN + STUCK_NEAR_MIN) {
            if (stuckLast == null || Math.abs(smoothed - stuckLast) > STUCK_EPSILON) {
                stuckLast = smoothed;
                stuckSince = now;
            } else if (stuckSince && now - stuckSince >= STUCK_WINDOW_MS &&
                       recalibCount < MAX_RECALIB && !calibrating) {
                recalibCount++;
                stuckSince = 0;
                stuckLast = null;
                // 丢掉旧偏移,重新采集当前环境底噪
                try { localStorage.removeItem(OFFSET_KEY); } catch (e) {}
                beginCalibration();
                return;
            }
        } else {
            stuckSince = 0;
            stuckLast = null;
        }`,
  },
  {
    file: 'widgets/soundmeter.js',
    name: '启动时丢弃失效偏移 + 重置看门狗',
    anchor: `        lastSample = 0;
        if (savedOffset != null) {
            // 本机校准过:直接复用上次的底噪偏移,省去 3 秒等待
            calibrationOffset = savedOffset;
            if (calibBtn) calibBtn.hidden = false;
        } else {
            beginCalibration();
        }`,
    replacement: `        lastSample = 0;
        stuckSince = 0; stuckLast = null; recalibCount = 0;
        if (savedOffset != null) {
            // 本机校准过:直接复用上次的底噪偏移,省去 3 秒等待。
            // 但如果这个偏移大到会让读数长期贴底,说明环境早已变化,
            // 直接丢弃它重新校准,免得一开机就卡在下限。
            if (savedOffset > 25) {
                savedOffset = null;
                try { localStorage.removeItem(OFFSET_KEY); } catch (e) {}
                beginCalibration();
            } else {
                calibrationOffset = savedOffset;
                if (calibBtn) calibBtn.hidden = false;
            }
        } else {
            beginCalibration();
        }`,
  },
  {
    file: 'homeworkClass5.html',
    name: '移除外部字体 CDN(改用 Windows 系统字体)',
    anchor: `<link rel="preconnect" href="https://fonts.loli.net">
<link rel="preconnect" href="https://gstatic.loli.net" crossorigin>
<link href="https://fonts.loli.net/css2?family=Inter:wght@300;400;600;700&family=Noto+Sans+SC:wght@300;400;500;600;700;800;900&family=Quicksand:wght@500;600;700&display=swap" rel="stylesheet">`,
    replacement: `<!-- 桌面版:去掉外部字体 CDN(断网/镜像抖动会闪字体并拖慢首屏),
     改用 Windows 系统字体 --font-body 已含 Microsoft YaHei 兜底 -->`,
  },
  {
    file: 'homeworkClass5.html',
    name: 'history3d.js 加 defer 延后加载(不阻塞首屏)',
    anchor: `<script src="homeworkClass5.history3d.js`,
    replacement: `<script defer src="homeworkClass5.history3d.js`,
  },
  {
    file: 'admin.html',
    name: '移除外部字体 CDN(改用 Windows 系统字体)',
    anchor: `<link rel="preconnect" href="https://fonts.loli.net">
<link rel="preconnect" href="https://gstatic.loli.net" crossorigin>
<link href="https://fonts.loli.net/css2?family=Inter:wght@300;400;600;700&family=Noto+Sans+SC:wght@300;400;500;600;700&display=swap" rel="stylesheet">`,
    replacement: `<!-- 桌面版:去掉外部字体 CDN,改用 Windows 系统字体(system-ui → Segoe UI / 微软雅黑) -->`,
  },
  // ── 桌面端「偏好设置」更名为「设置」（仅桌面版生效，源站保持原样）──
  {
    file: 'homeworkClass5.html',
    name: '「偏好设置」更名为「设置」(工具栏入口)',
    anchor: `                <button id="openSettingsBtn" class="sidebar-action">
                    <svg class="ic"><use href="#icon-setting"/></svg>
                    <span>偏好设置</span>
                </button>`,
    replacement: `                <button id="openSettingsBtn" class="sidebar-action">
                    <svg class="ic"><use href="#icon-setting"/></svg>
                    <span>设置</span>
                </button>`,
  },
  {
    file: 'homeworkClass5.html',
    name: '「偏好设置」更名为「设置」(弹窗标题)',
    anchor: `            <h3>偏好设置</h3>
            <button class="close-btn" id="closeSettingsBtn">&times;</button>`,
    replacement: `            <h3>设置</h3>
            <button class="close-btn" id="closeSettingsBtn">&times;</button>`,
  },
  {
    file: 'homeworkClass5.html',
    name: '「偏好设置」更名为「设置」(使用说明卡片)',
    anchor: `<div class="guide-card-head"><svg class="ic"><use href="#icon-setting"/></svg><h2>偏好设置</h2></div>`,
    replacement: `<div class="guide-card-head"><svg class="ic"><use href="#icon-setting"/></svg><h2>设置</h2></div>`,
  },
  {
    file: 'homeworkClass5.i18n.js',
    name: '英文词典同步:设置 / Settings',
    anchor: `        '偏好设置': 'Preferences',`,
    replacement: `        '设置': 'Settings',`,
  },
  {
    file: 'homeworkClass5.i18n.js',
    name: '英文使用说明同步:Preferences → Settings',
    anchor: `The bell shows admin notices. Preferences adjust font size`,
    replacement: `The bell shows admin notices. Settings adjust font size`,
  },
  {
    file: 'boot.js',
    name: '移除客户端连点侧栏标题进后台的隐藏入口(后台仅浏览器可访问)',
    anchor: `        titleEl.addEventListener('click', function(e) {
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
        });`,
    replacement: `        // 桌面版：移除连点 5 次进开发者面板的隐藏入口（管理后台只能到浏览器操作）
        titleEl.addEventListener('click', function(e) {
            e.preventDefault();  // 阻止 <a> 默认跳转刷新
        });`,
  },
];
