/* ==========================================================================
   偏好设置
   ----
   界面主题、深色模式、语言、字号与各类开关的读写与即时应用。

   对外暴露:HW.prefs.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.prefs = HW.prefs || {};

function setupSettings() {
    const modal = document.getElementById('settingsModal');
    const root = document.documentElement;
    const inputs = {
        font: document.getElementById('fontInput'),
        weight: document.getElementById('weightInput'),
        line: document.getElementById('lineInput'),
        language: document.getElementById('languageInput'),
        themeStyle: document.getElementById('themeStyleInput'),
        dark: document.getElementById('darkInput'),
        marquee: document.getElementById('marqueeInput'),
        sidebarTime: document.getElementById('sidebarTimeInput'),
        contrib: document.getElementById('contribInput'),
        soundPanel: document.getElementById('soundPanelInput')
    };
    const displays = {
        font: document.getElementById('fontValDisplay'),
        weight: document.getElementById('weightValDisplay'),
        line: document.getElementById('lineValDisplay')
    };

    const getDefaultSettings = () => {
        const w = window.innerWidth;
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        // 语言不随「恢复默认」重置,避免用户按重置按钮时界面突然换语言
        const base = { language: HW.i18n.language(), fontWeight: '800', themeStyle: 'default', darkMode: prefersDark, marqueeVisible: true, sidebarTime: true, contribVisible: true, soundPanelVisible: true };
        if (w <= 419) return { ...base, fontSize: '17', lineHeight: '1.8' };
        else if (w <= 640) return { ...base, fontSize: '18', lineHeight: '1.8' };
        else if (w <= 834) return { ...base, fontSize: '20', lineHeight: '1.6' };
        else return { ...base, fontSize: '20', lineHeight: '1.8' };
    };

    // 界面主题:默认主题不挂 data-skin(沿用原版配色与晨光封面);
    // 冬日限定写 data-skin="winter",纯色轻量写 data-skin="flat",
    // 均由对应皮肤 CSS 接管(深色模式仍可叠加)
    const applyThemeStyle = (style) => {
        if (style === 'flat') {
            document.documentElement.setAttribute('data-skin', 'flat');
        } else if (style === 'winter') {
            document.documentElement.setAttribute('data-skin', 'winter');
        } else {
            document.documentElement.removeAttribute('data-skin');
        }
    };

    const applyDarkMode = (enabled) => {
        if (enabled) {
            document.documentElement.setAttribute('data-theme', 'dark');
        } else {
            document.documentElement.removeAttribute('data-theme');
        }
        // Reposition segment indicator after theme switch
        setTimeout(HW.view.moveSegmentIndicator, 50);
    };

    // 侧栏时间开关:关闭时在 <html> 打 data-sidebar-time="off" 标记,CSS 依此隐藏倒计时
    const applySidebarTime = (enabled) => {
        if (enabled) {
            document.documentElement.removeAttribute('data-sidebar-time');
        } else {
            document.documentElement.setAttribute('data-sidebar-time', 'off');
        }
    };

    // 贡献榜开关:关闭时在 <html> 打 data-contrib="off" 标记,CSS 依此隐藏侧栏贡献榜
    const applyContribVisible = (enabled) => {
        if (enabled) {
            document.documentElement.removeAttribute('data-contrib');
        } else {
            document.documentElement.setAttribute('data-contrib', 'off');
        }
    };

    // 音量监测开关:隐藏面板的同时停止麦克风检测,避免后台继续占用麦克风。
    // 只在「从显示切到隐藏」时停一次,避免拖动其他设置时重复调用 stop()。
    const applySoundPanelVisible = (enabled) => {
        if (enabled) {
            document.documentElement.removeAttribute('data-sound-panel');
            return;
        }
        if (document.documentElement.getAttribute('data-sound-panel') === 'off') return;
        document.documentElement.setAttribute('data-sound-panel', 'off');
        if (typeof HW.soundmeter.stopSoundMeter === 'function') HW.soundmeter.stopSoundMeter();
    };

    // 滑动条已填充段跟随圆钮:WebKit 无原生 progress 伪元素,靠 CSS 渐变 + 这个百分比
    const paintRange = (el) => {
        if (!el) return;
        const min = parseFloat(el.min) || 0;
        const max = parseFloat(el.max);
        const val = parseFloat(el.value);
        const span = (isNaN(max) ? min + 100 : max) - min;
        const pct = span > 0 ? ((val - min) / span) * 100 : 0;
        el.style.setProperty('--fill', pct.toFixed(2) + '%');
    };

    const applySettings = (settings) => {
        root.style.setProperty('--user-font-size', settings.fontSize + 'px');
        root.style.setProperty('--user-font-weight', settings.fontWeight);
        root.style.setProperty('--user-line-height', settings.lineHeight);

        inputs.font.value = settings.fontSize; displays.font.textContent = settings.fontSize + 'px';
        inputs.weight.value = settings.fontWeight; displays.weight.textContent = settings.fontWeight;
        inputs.line.value = settings.lineHeight; displays.line.textContent = settings.lineHeight;
        [inputs.font, inputs.weight, inputs.line].forEach(paintRange);
        inputs.language.value = settings.language === 'en' ? 'en' : 'zh';
        inputs.themeStyle.value = settings.themeStyle || 'default';
        inputs.dark.checked = settings.darkMode;
        inputs.marquee.checked = settings.marqueeVisible !== false;
        inputs.sidebarTime.checked = settings.sidebarTime !== false;
        inputs.contrib.checked = settings.contribVisible !== false;
        inputs.soundPanel.checked = settings.soundPanelVisible !== false;

        applyThemeStyle(settings.themeStyle || 'default');
        applyDarkMode(settings.darkMode);
        applySidebarTime(settings.sidebarTime !== false);
        applyContribVisible(settings.contribVisible !== false);
        applySoundPanelVisible(settings.soundPanelVisible !== false);
        HW.marquee.marqueeVisible = settings.marqueeVisible !== false;
        HW.marquee.updateMarqueeVisibility();

        localStorage.setItem('hw_preferences', JSON.stringify(settings));
    };

    const defaultSettings = getDefaultSettings();
    let savedSettings = null;
    try { savedSettings = JSON.parse(localStorage.getItem('hw_preferences')); } catch (e) {}

    const activeSettings = {
        fontSize: savedSettings?.fontSize || defaultSettings.fontSize,
        fontWeight: savedSettings?.fontWeight || defaultSettings.fontWeight,
        lineHeight: savedSettings?.lineHeight || defaultSettings.lineHeight,
        language: savedSettings?.language === 'en' ? 'en' : 'zh',
        // 只认这三种主题;旧版本存过 mono 或把冬日当默认主题的用户,升级后回落到默认主题
        themeStyle: ['default', 'winter', 'flat'].includes(savedSettings?.themeStyle)
            ? savedSettings.themeStyle
            : 'default',
        darkMode: savedSettings?.darkMode ?? defaultSettings.darkMode,
        marqueeVisible: savedSettings?.marqueeVisible ?? true,
        sidebarTime: savedSettings?.sidebarTime ?? true,
        contribVisible: savedSettings?.contribVisible ?? true,
        soundPanelVisible: savedSettings?.soundPanelVisible ?? true
    };
    applySettings(activeSettings);

    const updateFromInputs = () => applySettings({
        fontSize: inputs.font.value,
        fontWeight: inputs.weight.value,
        lineHeight: inputs.line.value,
        language: inputs.language.value === 'en' ? 'en' : 'zh',
        themeStyle: inputs.themeStyle.value,
        darkMode: inputs.dark.checked,
        marqueeVisible: inputs.marquee.checked,
        sidebarTime: inputs.sidebarTime.checked,
        contribVisible: inputs.contrib.checked,
        soundPanelVisible: inputs.soundPanel.checked
    });
    // 语言单独处理(见下),避免只触发 input 的浏览器先把 en 写进本地却不刷新
    Object.values(inputs).forEach(input => {
        if (input === inputs.language) return;
        input.addEventListener('input', updateFromInputs);
    });
    // 语言切换必须整页刷新:3D 卡面、分享图 Canvas 与大量动态文案都在渲染时取词
    inputs.language.addEventListener('change', function() {
        const next = inputs.language.value === 'en' ? 'en' : 'zh';
        if (next === HW.i18n.language()) return;
        updateFromInputs();   // 先把语言和其他偏好一起写入 localStorage
        window.location.reload();
    });
    // select 在部分浏览器上只保证触发 change,补一个监听
    inputs.themeStyle.addEventListener('change', updateFromInputs);

    document.getElementById('openSettingsBtn').onclick = () => modal.classList.add('show');
    document.getElementById('closeSettingsBtn').onclick = () => modal.classList.remove('show');
    document.getElementById('resetSettingsBtn').onclick = () => applySettings(getDefaultSettings());
}

    // ── 导出到命名空间 ──
    Object.assign(HW.prefs, {
        setupSettings: setupSettings
    });

})(HW);
