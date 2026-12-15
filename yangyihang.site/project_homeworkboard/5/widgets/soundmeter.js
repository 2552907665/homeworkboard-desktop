/* ==========================================================================
   自习声场
   ----
   麦克风实时音量折线(点击后才申请权限)。

   对外暴露:HW.soundmeter.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.soundmeter = HW.soundmeter || {};

// 音量监测的停止句柄:偏好设置里隐藏模块时用它关掉麦克风,避免后台继续占用
var stopSoundMeter = null;

// ══ 自习声场:麦克风音量实时折线 ══
// 只在点击「开启」后申请麦克风;音频流只进 AnalyserNode,不接 destination,不录音不上传。
// 音量映射到 30–90 的相对 dB 刻度,越安静越绿、越吵越红(与行情图的涨红跌绿一致)。
function setupSoundMeter() {
    var panel = document.getElementById('soundPanel');
    if (!panel) return;

    var canvas = document.getElementById('soundChart');
    var startBtn = document.getElementById('soundStartBtn');
    var stopBtn = document.getElementById('soundStopBtn');
    var stateEl = document.getElementById('soundState');
    var valueEl = document.getElementById('soundValue');
    var deltaEl = document.getElementById('soundDelta');
    var minEl = document.getElementById('soundMin');
    var avgEl = document.getElementById('soundAvg');
    var maxEl = document.getElementById('soundMax');
    var warningEl = document.getElementById('soundWarning');
    var errorEl = document.getElementById('soundError');
    var calibEl = document.getElementById('soundCalib');
    var calibBtn = document.getElementById('soundCalibBtn');
    var miniValueEl = document.getElementById('soundMiniValue');
    var ctx = canvas.getContext('2d');
    var startLabel = startBtn.querySelector('span');

    var SAMPLE_MS = 100;        // 每秒 10 个采样点
    var WINDOW = 100;           // 10 秒滚动窗口
    var DB_MIN = 26, DB_MAX = 85;   // 显示量程:安静房间约 30,正常交谈 55–65
    var QUIET_MAX = 52;             // ≤52:安静
    var LOUD_MIN = 65;              // >65:偏吵
    var WARN_DELAY = 1200;      // 持续偏吵 1.2 秒才出警告,避免一两次咳嗽就报警
    var CALM_DELAY = 800;       // 回到正常 0.8 秒后收起警告
    var CALIBRATE_MS = 3000;    // 启动时采集环境底噪的时长
    var CALIBRATE_BASE = 32;    // 校准后当前底噪显示为 32 dB,与真实安静房间大致相当
    var OFFSET_KEY = 'hw_sound_offset_v2';
    var SILENCE_DBFS = -100;        // 低于 -100 dBFS:麦克风被静音/物理关闭,输出全零
    var SILENCE_DELAY = 1500;       // 持续无信号 1.5 秒后提示,避免偶发丢帧误报

    var running = false;
    var starting = false;   // 防止连点「开启」重复申请麦克风
    var startSeq = 0;       // 启动序号:等待麦克风授权期间被 stop() 取消时,丢弃这次启动
    var stream = null, audioCtx = null, analyser = null, source = null, filter = null;
    var timeData = null;
    var rafId = 0, lastSample = 0, smoothed = null;
    var samples = [];
    var loudSince = 0, calmSince = 0, warningOn = false;

    // 底噪校准:校准偏移 = 底噪读数 − 32,后续读数统一减去它,
    // 让安静环境落在 32 dB(真实安静房间的大致水平),而不是一律抬到 40。
    // 优先复用上次保存在本机的偏移;没有则启动时现场校准。
    var calibrationOffset = 0;
    var savedOffset = (function () {
        try {
            var v = parseFloat(localStorage.getItem(OFFSET_KEY));
            return isFinite(v) && Math.abs(v) <= 60 ? v : null;
        } catch (e) { return null; }
    })();
    var calibrating = false, calibStart = 0, calibValues = [];
    var silentSince = 0, noSignal = false;
    var colors = { quiet: '#2FA35C', mid: '#E0A100', loud: '#E5484D', grid: 'rgba(0,0,0,.08)' };

    function cssVar(name) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    }
    // 主题切换时重读图表配色
    function readColors() {
        colors.quiet = cssVar('--sound-quiet-line') || '#2FA35C';
        colors.mid = cssVar('--sound-mid-line') || '#E0A100';
        colors.loud = cssVar('--sound-loud-line') || '#E5484D';
        colors.grid = cssVar('--color-hairline') || 'rgba(0,0,0,.08)';
    }
    // 画布渐变需要带 alpha 的颜色,把 #RRGGBB / #RGB 转成 rgba()
    function withAlpha(color, alpha) {
        var c = String(color).trim();
        var m = /^#([0-9a-f]{6})$/i.exec(c);
        if (m) {
            var n = parseInt(m[1], 16);
            return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
        }
        m = /^#([0-9a-f]{3})$/i.exec(c);
        if (m) {
            var s = m[1];
            return 'rgba(' + parseInt(s[0] + s[0], 16) + ',' + parseInt(s[1] + s[1], 16) + ',' + parseInt(s[2] + s[2], 16) + ',' + alpha + ')';
        }
        return c;
    }

    function resizeCanvas() {
        var dpr = window.devicePixelRatio || 1;
        var w = canvas.clientWidth || 0;
        var h = canvas.clientHeight || 0;
        if (!w || !h) return;
        var pw = Math.round(w * dpr);
        var ph = Math.round(h * dpr);
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // 把 dB 映射到画布 y 轴(上=吵,下=安静)
    function yFor(value, h, pad) {
        var t = (value - DB_MIN) / (DB_MAX - DB_MIN);
        t = Math.max(0, Math.min(1, t));
        return h - pad - t * (h - pad * 2);
    }

    function colorForLevel(level) {
        if (level === 'quiet') return colors.quiet;
        if (level === 'mid') return colors.mid;
        return colors.loud;
    }

    function draw() {
        var w = canvas.clientWidth || 0;
        var h = canvas.clientHeight || 0;
        if (!w || !h) return;
        var pad = 8;
        ctx.clearRect(0, 0, w, h);

        // 横向网格:行情图的节奏线
        ctx.save();
        ctx.strokeStyle = colors.grid;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        [0.25, 0.5, 0.75].forEach(function (p) {
            var y = Math.round(pad + (h - pad * 2) * p) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
        });
        // 偏吵阈值参考线
        var ty = Math.round(yFor(LOUD_MIN, h, pad)) + 0.5;
        ctx.strokeStyle = withAlpha(colors.loud, 0.35);
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(0, ty);
        ctx.lineTo(w, ty);
        ctx.stroke();
        ctx.restore();

        var n = samples.length;
        if (n < 2) return;

        // 最新采样固定在右边缘,数据不足时从右侧向左生长
        var step = w / (WINDOW - 1);
        var pts = [];
        for (var i = 0; i < n; i++) {
            pts.push({
                x: w - (n - 1 - i) * step,
                y: yFor(samples[i], h, pad)
            });
        }

        // 面积填充:同一套绿→黄→红纵向渐变,压低透明度
        var fillGrad = ctx.createLinearGradient(0, pad, 0, h - pad);
        fillGrad.addColorStop(0, withAlpha(colors.loud, 0.20));
        fillGrad.addColorStop(0.5, withAlpha(colors.mid, 0.14));
        fillGrad.addColorStop(1, withAlpha(colors.quiet, 0.10));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, h);
        for (var j = 0; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
        ctx.lineTo(pts[pts.length - 1].x, h);
        ctx.closePath();
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // 折线:纵向渐变描边,低处绿、高处红
        var lineGrad = ctx.createLinearGradient(0, pad, 0, h - pad);
        lineGrad.addColorStop(0, colors.loud);
        lineGrad.addColorStop(0.5, colors.mid);
        lineGrad.addColorStop(1, colors.quiet);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = lineGrad;
        ctx.stroke();

        // 最新点:同色光晕,像行情图里的实时价
        var last = pts[pts.length - 1];
        var dotColor = colorForLevel(levelOf(samples[n - 1]));
        ctx.save();
        ctx.shadowColor = withAlpha(dotColor, 0.65);
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(last.x, last.y, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();
        ctx.restore();
    }

    function levelOf(value) {
        if (value > LOUD_MIN) return 'loud';
        if (value > QUIET_MAX) return 'mid';
        return 'quiet';
    }

    function setState(kind) {
        var text = {
            idle: '未开启', starting: '连接中', calibrating: '校准中',
            quiet: '安静', mid: '稍吵',
            loud: '偏吵', nosignal: '无信号',
            error: '不可用', stopped: '已停止'
        };
        var label = HW.tr(text[kind] || text.idle);
        if (stateEl.textContent !== label) stateEl.textContent = label;
        stateEl.classList.toggle('is-live', kind === 'quiet');
        stateEl.classList.toggle('is-mid', kind === 'mid');
        stateEl.classList.toggle('is-loud', kind === 'loud');
    }

    function setLevel(level) {
        panel.classList.toggle('is-quiet', level === 'quiet' && !warningOn);
        panel.classList.toggle('is-mid', level === 'mid' && !warningOn);
        panel.classList.toggle('is-loud', level === 'loud' || warningOn);
    }

    function setWarning(on) {
        if (warningOn === on) return;
        warningOn = on;
        warningEl.hidden = !on;
        if (on) setState('loud');
    }

    // 进入校准:清空读数,3 秒内只采集底噪,不做等级判断
    function beginCalibration() {
        calibrating = true;
        calibStart = 0;
        calibValues = [];
        silentSince = 0;
        smoothed = null;
        samples = [];
        loudSince = 0; calmSince = 0;
        setWarning(false);
        panel.classList.remove('is-quiet', 'is-mid', 'is-loud');
        if (calibBtn) calibBtn.hidden = true;
        resetReadouts();
        draw();
        // 麦克风此时没有输入:先保持「无信号」提示,
        // 等有声音后再显示校准遮罩并重新计满 3 秒
        if (noSignal) {
            if (calibEl) calibEl.hidden = true;
            setState('nosignal');
            return;
        }
        setState('calibrating');
        if (calibEl) calibEl.hidden = false;
    }

    // 取校准样本的中位数作为底噪,映射成 32 的安静基线
    function finishCalibration() {
        calibrating = false;
        var sorted = calibValues.slice().sort(function (a, b) { return a - b; });
        var baseline = sorted[Math.floor(sorted.length / 2)];
        if (!isFinite(baseline)) baseline = CALIBRATE_BASE;
        calibrationOffset = baseline - CALIBRATE_BASE;
        savedOffset = calibrationOffset;
        try {
            localStorage.setItem(OFFSET_KEY, calibrationOffset.toFixed(1));
        } catch (e) {}
        calibValues = [];
        if (calibEl) calibEl.hidden = true;
        if (calibBtn) calibBtn.hidden = false;
        smoothed = null;
        samples = [];
        setState('quiet');
        draw();
    }

    function showError(message) {
        errorEl.textContent = message;
        errorEl.hidden = false;
    }
    function clearError() {
        errorEl.textContent = '';
        errorEl.hidden = true;
    }

    // 麦克风被物理关闭或系统静音时,采样数据会全是 0,
    // 换算后贴住量程下限(35),看起来像「安静」其实没有输入。
    // 持续 1.5 秒判定为无信号,避免把死数据当成有效读数。
    function enterNoSignal() {
        if (noSignal) return;
        noSignal = true;
        loudSince = 0; calmSince = 0;
        setWarning(false);
        smoothed = null; samples = [];
        panel.classList.remove('is-quiet', 'is-mid', 'is-loud');
        setState('nosignal');
        if (calibEl) calibEl.hidden = true;   // 遮罩让位给无信号提示
        resetReadouts();
        showError(HW.tr('未检测到麦克风信号,请检查麦克风静音开关是否打开'));
        draw();
    }

    // 恢复输入:清掉提示;如果处在校准阶段,从零重新计时
    function leaveNoSignal() {
        noSignal = false;
        silentSince = 0;
        clearError();
        smoothed = null; samples = [];
        if (calibrating) {
            calibStart = 0;
            calibValues = [];
            if (calibEl) calibEl.hidden = false;
            setState('calibrating');
        } else {
            setState('quiet');
        }
    }

    function resetReadouts() {
        valueEl.textContent = '--';
        deltaEl.textContent = '—';
        deltaEl.className = 'sound-delta';
        minEl.textContent = '--';
        avgEl.textContent = '--';
        maxEl.textContent = '--';
        if (miniValueEl) miniValueEl.textContent = '-- dB';
    }

    function updateReadouts() {
        if (smoothed == null || samples.length < 2) { resetReadouts(); return; }
        var min = Infinity, max = -Infinity, sum = 0;
        for (var i = 0; i < samples.length; i++) {
            var v = samples[i];
            if (v < min) min = v;
            if (v > max) max = v;
            sum += v;
        }
        var avg = sum / samples.length;
        valueEl.textContent = Math.round(smoothed);
        if (miniValueEl) miniValueEl.textContent = Math.round(smoothed) + ' dB';
        minEl.textContent = Math.round(min);
        avgEl.textContent = Math.round(avg);
        maxEl.textContent = Math.round(max);

        var diff = smoothed - avg;
        if (Math.abs(diff) < 0.3) {
            deltaEl.textContent = '—';
            deltaEl.className = 'sound-delta';
        } else if (diff > 0) {
            deltaEl.textContent = '▲ ' + Math.abs(diff).toFixed(1);
            deltaEl.className = 'sound-delta up';
        } else {
            deltaEl.textContent = '▼ ' + Math.abs(diff).toFixed(1);
            deltaEl.className = 'sound-delta down';
        }
    }

    function sample(now) {
        analyser.getFloatTimeDomainData(timeData);
        var sum = 0;
        for (var i = 0; i < timeData.length; i++) {
            sum += timeData[i] * timeData[i];
        }
        var rms = Math.sqrt(sum / timeData.length);
        var dbfs = 20 * Math.log10(Math.max(rms, 1e-8));   // -160 … 0 dBFS

        // 数字静音直接看 dBFS:麦克风被静音时输出全零。这里不能用钳制后的
        // 显示值判断,否则增益较低的设备,正常底噪被压到量程下限也会误报「无信号」。
        if (dbfs <= SILENCE_DBFS) {
            if (!silentSince) silentSince = now;
            // 兜底:校准窗口已经超时,却几乎收不到有效样本(只有零星几声),
            // 说明设备实际处于静音状态,不要一直停在「校准中」
            var starved = calibrating && calibStart && calibValues.length < 10 &&
                now - calibStart >= CALIBRATE_MS;
            // 只在「确认无信号」时打断校准;短促的静音间隙直接跳过即可,
            // 否则某些设备(如浏览器虚拟麦克风的间歇提示音)永远凑不满窗口
            if (starved || (!noSignal && now - silentSince >= SILENCE_DELAY)) {
                if (calibrating) {
                    // 静音期间采到的无效样本不作为底噪,恢复后重新校准
                    calibStart = 0;
                    calibValues = [];
                }
                enterNoSignal();
            }
            return;
        }
        silentSince = 0;
        if (noSignal) leaveNoSignal();

        // dBFS 按近似 1:1 换算成显示刻度:安静底噪约 -68 dBFS → 32,
        // 正常交谈约 -40 dBFS → 60。原来 0.6 的斜率把动态范围压扁了,
        // 说话与翻书差别很小;绝对零点再由校准偏移对齐到当前环境。
        var rawDb = 100 + dbfs;

        // 校准时只收集底噪,不进入平滑与等级判断
        if (calibrating) {
            if (!calibStart) calibStart = now;
            calibValues.push(rawDb);
            if (now - calibStart >= CALIBRATE_MS && calibValues.length >= 10) {
                finishCalibration();
            }
            return;
        }

        var db = rawDb - calibrationOffset;                // 扣掉风扇等稳态底噪
        db = Math.max(DB_MIN, Math.min(DB_MAX, db));

        // 上升快、回落慢,读数不抖但能及时反映变吵
        if (smoothed == null) smoothed = db;
        else smoothed += (db - smoothed) * (db > smoothed ? 0.35 : 0.12);

        samples.push(smoothed);
        if (samples.length > WINDOW) samples.shift();

        var level = levelOf(smoothed);
        setLevel(level);
        if (!warningOn) setState(level === 'quiet' ? 'quiet' : (level === 'mid' ? 'mid' : 'loud'));

        if (level === 'loud') {
            if (!loudSince) loudSince = now;
            calmSince = 0;
            if (!warningOn && now - loudSince >= WARN_DELAY) setWarning(true);
        } else {
            loudSince = 0;
            if (warningOn) {
                if (!calmSince) calmSince = now;
                if (now - calmSince >= CALM_DELAY) setWarning(false);
            }
        }
    }

    function loop(now) {
        if (!running) return;
        if (now - lastSample >= SAMPLE_MS) {
            lastSample = now;
            sample(now);
            updateReadouts();
        }
        draw();
        rafId = requestAnimationFrame(loop);
    }

    function stop() {
        running = false;
        startSeq++;         // 让仍在等待授权的 start() 作废
        starting = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (source) { try { source.disconnect(); } catch (e) {} }
        if (filter) { try { filter.disconnect(); } catch (e) {} }
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        if (audioCtx && audioCtx.state !== 'closed') {
            audioCtx.close().catch(function () {});
        }
        source = null; filter = null; analyser = null; audioCtx = null; stream = null; timeData = null;
        smoothed = null; samples = []; loudSince = 0; calmSince = 0;
        calibrating = false; calibStart = 0; calibValues = [];
        silentSince = 0; noSignal = false;
        clearError();
        if (calibEl) calibEl.hidden = true;
        if (calibBtn) calibBtn.hidden = true;
        setWarning(false);
        panel.classList.remove('is-running', 'is-quiet', 'is-mid', 'is-loud');
        stopBtn.hidden = true;
        if (startLabel) startLabel.textContent = HW.tr('重新开启检测');
        setState('stopped');
        resetReadouts();
        draw();
    }
    // 暴露给偏好设置:隐藏模块时立即停止检测并释放麦克风
    stopSoundMeter = stop;

    async function start() {
        if (running || starting) return;
        starting = true;
        var seq = ++startSeq;
        clearError();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            showError(HW.tr('当前浏览器不支持麦克风检测(需要 HTTPS 或 localhost)'));
            setState('error');
            starting = false;
            return;
        }
        setState('starting');
        try {
            // 关闭回声消除 / 降噪 / 自动增益,否则测到的是处理后的音量
            stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });
        } catch (err) {
            var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
            showError(denied
                ? HW.tr('麦克风权限被拒绝,请在浏览器地址栏重新允许后重试')
                : HW.tr('无法访问麦克风,请检查设备是否被其他程序占用'));
            setState('error');
            starting = false;
            return;
        }

        // 等待授权期间用户把模块隐藏或点了停止:释放刚拿到的麦克风,不再启动
        if (seq !== startSeq) {
            if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
            stream = null;
            starting = false;
            setState('stopped');
            return;
        }

        try {
            var AC = window.AudioContext || window.webkitAudioContext;
            audioCtx = new AC();
            if (audioCtx.state === 'suspended') await audioCtx.resume();
            source = audioCtx.createMediaStreamSource(stream);
            // 高通滤波:风扇轰鸣主要是 100–500Hz 低频,200Hz 以下直接滤掉
            filter = audioCtx.createBiquadFilter();
            filter.type = 'highpass';
            filter.frequency.value = 200;
            filter.Q.value = 0.7;
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 2048;
            analyser.smoothingTimeConstant = 0.3;
            timeData = new Float32Array(analyser.fftSize);
            source.connect(filter);
            filter.connect(analyser);   // 只分析,不接扬声器,避免啸叫
        } catch (err) {
            stop();
            showError(HW.tr('音频初始化失败,请刷新页面后重试'));
            setState('error');
            starting = false;
            return;
        }

        starting = false;
        running = true;
        silentSince = 0; noSignal = false;
        panel.classList.add('is-running');
        stopBtn.hidden = false;
        if (startLabel) startLabel.textContent = HW.tr('重新开启检测');
        setState('quiet');
        resetReadouts();
        readColors();
        resizeCanvas();
        lastSample = 0;
        if (savedOffset != null) {
            // 本机校准过:直接复用上次的底噪偏移,省去 3 秒等待
            calibrationOffset = savedOffset;
            if (calibBtn) calibBtn.hidden = false;
        } else {
            beginCalibration();
        }
        rafId = requestAnimationFrame(loop);
    }

    startBtn.addEventListener('click', start);
    stopBtn.addEventListener('click', stop);
    calibBtn.addEventListener('click', function () {
        if (!running || calibrating) return;
        beginCalibration();
    });
    window.addEventListener('pagehide', function () { if (running) stop(); });

    if (window.ResizeObserver) {
        new ResizeObserver(function () {
            resizeCanvas();
            draw();
        }).observe(canvas);
    } else {
        window.addEventListener('resize', function () {
            resizeCanvas();
            draw();
        });
    }

    new MutationObserver(function () {
        readColors();
        draw();
    }).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'data-skin']
    });

    readColors();
    resizeCanvas();
    draw();
}

    // ── 导出到命名空间 ──
    Object.assign(HW.soundmeter, {
        stopSoundMeter: stopSoundMeter,
        setupSoundMeter: setupSoundMeter
    });

})(HW);
