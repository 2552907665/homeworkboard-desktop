/* ==========================================================================
   放学倒计时
   -----
   顶部 HH:MM:SS 翻页数字时钟,按北京时间计算到 21:30 放学还剩多久。

   对外暴露:HW.countdown.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.countdown = HW.countdown || {};

// ═══ 时钟数字翻动动画(参考 project_clock/clock.html) ═══
const DIGIT_ANIM_MS = 450;  // 与 CSS --digit-anim-duration 保持一致

// 初始化 HH:MM:SS 的逐位结构:数字位用 .digit-wrapper 包住,冒号是静态分隔符
function setupTimerDigits(el) {
    el.textContent = '';
    el.classList.add('timer-digits');
    el._digitSlots = [];
    ['d', 'd', ':', 'd', 'd', ':', 'd', 'd'].forEach(function(kind) {
        if (kind === ':') {
            var sep = document.createElement('span');
            sep.className = 'digit-sep';
            sep.textContent = ':';
            el.appendChild(sep);
        } else {
            var wrapper = document.createElement('span');
            wrapper.className = 'digit-wrapper';
            var num = document.createElement('span');
            num.className = 'num active';
            num.textContent = '0';
            wrapper.appendChild(num);
            el.appendChild(wrapper);
            el._digitSlots.push(wrapper);
        }
    });
}

// 单个数字位切换:新数字 enter → active,旧数字 active → exit,动画结束后移除
function updateDigit(wrapper, newValue) {
    var currentEl = wrapper.querySelector('.num.active');
    if (currentEl && currentEl.textContent === newValue) return;

    var nextEl = document.createElement('span');
    nextEl.className = 'num enter';
    nextEl.textContent = newValue;
    wrapper.appendChild(nextEl);

    void nextEl.offsetHeight;  // 强制重绘,确保过渡能触发

    nextEl.classList.remove('enter');
    nextEl.classList.add('active');

    if (currentEl) {
        currentEl.classList.remove('active');
        currentEl.classList.add('exit');
        setTimeout(function() {
            if (currentEl.parentNode === wrapper) wrapper.removeChild(currentEl);
        }, DIGIT_ANIM_MS);
    }
}

// 统一入口:时间是 HH:MM:SS 就逐位翻动;「已放学」「昨天作业」等普通文本直接显示
function renderTimerTime(el, text) {
    if (!/^\d{2}:\d{2}:\d{2}$/.test(text)) {
        if (el._digitSlots) {          // 从数字结构切回文本,先清空结构
            el._digitSlots = null;
            el.classList.remove('timer-digits');
            el.textContent = '';
        }
        if (el.textContent !== text) el.textContent = text;
        return;
    }

    if (!el._digitSlots) setupTimerDigits(el);

    var digits = text.replace(/:/g, '');
    el._digitSlots.forEach(function(wrapper, i) {
        updateDigit(wrapper, digits[i]);
    });
}

function initCountdown() {
    const timerElement = document.getElementById('mainCountdownTimer');
    const progressFill = document.getElementById('mainProgressFill');
    const progressContainer = document.getElementById('progressContainer');
    const subtitle = document.getElementById('heroSubtitle');

    const COUNTDOWN_START = { h: 18, m: 20 };  // 18:20
    const COUNTDOWN_END   = { h: 21, m: 30 };  // 21:30
    const START_MS = (COUNTDOWN_START.h * 3600 + COUNTDOWN_START.m * 60) * 1000;
    const END_MS   = (COUNTDOWN_END.h   * 3600 + COUNTDOWN_END.m   * 60) * 1000;
    const TOTAL_MS = END_MS - START_MS;  // 3h10m = 11400000ms

    function updateTimer() {
        if (HW.state.currentView !== 'today') return;

        const now = new Date();
        const nowMs = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();

        // Before 18:20 — show Beijing time, hide progress bar
        if (nowMs < START_MS) {
            timerElement.classList.remove('urgent', 'expired');
            timerElement.classList.add('beijing');
            progressFill.classList.remove('urgent');
            renderTimerTime(timerElement,
                String(now.getHours()).padStart(2, '0') + ':' +
                String(now.getMinutes()).padStart(2, '0') + ':' +
                String(now.getSeconds()).padStart(2, '0'));
            subtitle.style.display = '';
            subtitle.textContent = HW.tr('北京时间');
            progressContainer.style.visibility = 'hidden';
            return;
        }
        timerElement.classList.remove('beijing');

        // After 21:30 — school is out
        if (nowMs >= END_MS) {
            renderTimerTime(timerElement, HW.tr('已放学'));
            timerElement.classList.add('urgent', 'expired');
            progressFill.classList.add('urgent');
            subtitle.style.display = 'none';
            progressContainer.style.visibility = 'hidden';
            return;
        }

        // 18:20–21:30 — countdown active
        timerElement.classList.remove('expired');
        subtitle.style.display = '';
        subtitle.textContent = HW.tr('距离放学（21:30）还有');
        progressContainer.style.visibility = 'visible';

        const remaining = END_MS - nowMs;
        const elapsed = nowMs - START_MS;

        const h = Math.floor(remaining / (1000 * 60 * 60));
        const m = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
        const s = Math.floor((remaining % (1000 * 60)) / 1000);

        renderTimerTime(timerElement, String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'));
        const progressPercent = Math.min(Math.max((elapsed / TOTAL_MS) * 100, 0), 100);
        progressFill.style.width = progressPercent + '%';

        // Urgent < 2 hours remaining
        if (remaining < 2 * 60 * 60 * 1000) {
            timerElement.classList.add('urgent');
            progressFill.classList.add('urgent');
        } else {
            timerElement.classList.remove('urgent');
            progressFill.classList.remove('urgent');
        }
    }
    HW.state.refreshTimerDisplay = updateTimer;
    updateTimer();
    setInterval(updateTimer, 200);
}

function applyVisualCues() {
    document.querySelectorAll('tbody tr').forEach(row => {
        const cell = row.querySelectorAll('td')[1];
        if (!cell) return;

        const text = cell.textContent.trim();

        cell.classList.remove('empty-state', 'highlight-state');

        if (text === '') {
            cell.classList.add('empty-state');
        } else if (text === '无' || text === '无作业') {
            cell.classList.add('empty-state');
        } else if (text.includes('考试')) {
            // 「考试」仍是整格染橙;感叹号改为按行处理(见 renderTagsInCell 的 .line-alert)
            cell.classList.add('highlight-state');
        }
    });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.countdown, {
        DIGIT_ANIM_MS: DIGIT_ANIM_MS,
        setupTimerDigits: setupTimerDigits,
        updateDigit: updateDigit,
        renderTimerTime: renderTimerTime,
        initCountdown: initCountdown,
        applyVisualCues: applyVisualCues
    });

})(HW);
