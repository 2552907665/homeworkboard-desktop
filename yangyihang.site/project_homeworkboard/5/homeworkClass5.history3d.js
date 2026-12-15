/* ==========================================================================
   历史作业 · Three.js 文件卡匣
   --------------------------------------------------------------------------
   · 卡片像文件柜里的档案一样侧立,卡面朝左右(±X),沿 X 轴一张张排开;
   · 当前卡片从卡匣里朝镜头(+Z)抽出并转向正面,左右邻卡只露出纸边;
   · 滚轮 / 拖动 / 方向键切换日期,弹簧驱动的非线性过渡,随时可以打断、连续快翻;
   · 贴图按「激活 / 普通」两种样式缓存,翻页瞬间只换材质,不在动画帧里重绘;
   · 点击当前卡片打开 DOM 详情弹窗,正文由主脚本渲染(可选中、可滚动);
   · 舞台固定为深色展示厅风格,卡片用 CanvasTexture 绘制;
   · 无 WebGL / three.js 加载失败 / 上下文丢失 / 纯色皮肤 / 低端设备时,
     静默退回主脚本已经渲染好的 DOM 折叠卡片。

   与主脚本只通过 window.History3D 通信,不改写其内部状态。
   暴露 API:onRecords / setVisible / openDate / dispose / debugState / debugLoseContext
   ========================================================================== */

(function () {
    'use strict';

    // 界面多语言:卡面由 Canvas 绘制,语言切换时整页刷新后重新上色
    var I18N = window.HWI18n;
    function it(text) { return I18N ? I18N.t(text) : text; }

    // ── 卡片尺寸与叠放排布(世界单位)──
    var CARD_W = 3.2;              // 卡片宽(窄竖版,接近档案馆卡片)
    var CARD_H = 5.0;              // 卡片高
    var CARD_T = 0.05;             // 卡片厚
    var CARD_R = 0.22;             // 圆角
    var ROW_STEP = 0.56;           // 相邻“文件”卡沿 X 轴的卡位间距
    var ROW_SIDE = 1.85;           // 未抽出的卡向两侧让开的距离,避免被当前卡挡住
    var ROW_TIP = 0.10;            // 立卡朝镜头微转,露出一条纸面(弧度)
    var ROW_Z = -1.15;             // 整排文件卡的纵深位置(在原点后方)
    var PULL_TRAVEL = 2.05;        // 抽出时朝镜头(+Z)滑动的距离,要越过整排卡的近边
    var PULL_LIFT = 0.06;          // 抽出时轻轻抬起
    var ACTIVE_SCALE = 1.05;       // 当前卡片放大比例
    var HOVER_FORWARD = 0.10;      // 悬停时再往镜头方向抽一点
    var HOVER_LIFT = 0.04;         // 悬停抬高
    var HOVER_SCALE = 0.012;       // 悬停放大

    // 贴图宽度:激活卡最高清;普通卡一次绘制后缓存,翻页时直接换材质
    var TOP_TEX_W = 1024;
    var NORMAL_TEX_W = 640;
    var LOW_TOP_TEX_W = 768;
    var LOW_NORMAL_TEX_W = 512;

    // 弹簧:略欠阻尼,收尾带一点回弹;新输入随时可以打断重定向
    var SPRING_STIFF = 190;
    var SPRING_DAMP = 21;
    var WHEEL_STEP = 120;          // 滚轮累计多少像素翻一天
    var WHEEL_SNAP_MS = 150;       // 停止滚动后吸附到最近的日期
    var MIN_DRAG_PX = 44;          // 拖动一天所需的屏幕像素下限
    var FONT_STACK = '"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif';

    // 深色舞台上的固定卡片配色(不跟随页面深浅色,保证展示厅质感)
    var STYLE = {
        normal: {
            bgTop: '#F8FBF8',
            bgMid: '#EEF4EF',
            bgBottom: '#DFE8E1',
            ink: '#16231A',
            muted: '#58665C',
            faint: '#8B998F',
            line: 'rgba(22,35,26,0.14)',
            rowLine: 'rgba(22,35,26,0.105)',
            border: 'rgba(22,35,26,0.14)',
            pillBg: 'rgba(47,196,107,0.13)',
            pillInk: '#127A42',
            dotAlpha: 1,
            side: 0xC5D1C7
        },
        active: {
            bgTop: '#4BE28D',
            bgMid: '#2BC46C',
            bgBottom: '#158E49',
            ink: '#FFFFFF',
            muted: 'rgba(255,255,255,0.84)',
            faint: 'rgba(255,255,255,0.58)',
            line: 'rgba(255,255,255,0.3)',
            rowLine: 'rgba(255,255,255,0.18)',
            border: 'rgba(255,255,255,0.6)',
            pillBg: 'rgba(255,255,255,0.2)',
            pillInk: '#FFFFFF',
            dotAlpha: 0.92,
            side: 0x178A49
        }
    };

    // ── 运行状态 ──
    var state = {
        mode: 'idle',              // idle | loading | ready | fallback | disposed
        fallbackReason: '',
        records: [],
        signature: '',
        activeIndex: 0,            // 当前视觉激活卡(决定详情/悬停)
        visualIndex: 0,            // 决定贴图与高亮样式的卡片,翻页过半时切换
        keepDate: '',
        viewVisible: false,
        initializing: false,
        fanLimit: 8,               // 当前卡片左右各显示多少张
        rowTip: ROW_TIP,           // 立卡朝镜头的微转角,窄屏会调大
        pos: 0,                    // 连续播放头,可以停在两张卡之间
        vel: 0,                    // 弹簧速度(卡片/秒)
        target: 0,                 // 目标位置;滚轮/拖动时允许小数
        settled: true,
        tilt: 0,                   // 跟随速度的整体侧倾
        drag: false,
        hoverTarget: 0,
        hoverAmount: 0,
        frames: 0,
        lowMem: false,
        lastFrameAt: 0,
        pxPerCard: 90              // 拖动一天对应的屏幕像素,resize 时按镜头重算
    };

    // ── 模块 / 场景引用 ──
    var THREE = null;
    var threeModule = null;
    var threePromise = null;
    var renderer = null;
    var scene = null;
    var camera = null;
    var cardGroup = null;
    var cards = [];
    var sharedGeometry = null;
    var sharedPaperMat = null;
    var paperTexture = null;
    var glowMesh = null;
    var glowTexture = null;
    var camDir = null;
    var raycaster = null;
    var pointerNdc = null;
    var cameraDistance = 12;
    var refs = {};
    var rafId = 0;
    var detailOpen = false;
    var lastFocus = null;
    var resizeObserver = null;
    var themeObserver = null;
    var reduceMotionQuery = null;
    var totalController = null;
    var sceneController = null;
    var fontTimer = 0;
    var wheelSnapTimer = 0;
    var prefetchToken = 0;
    var prefetchTimer = 0;
    var disposed = false;
    var domReady = false;
    var mod = Math;

    var FALLBACK_SUBJECT_COLORS = ['#2F6FDB', '#7A5AF8', '#0E8F5B', '#C77700', '#0B8A7A', '#C0453E', '#0A7EA4', '#B14A0B', '#9A5B00'];

    // ══════════════════════════════════════════════════════════════════
    // 小工具
    // ══════════════════════════════════════════════════════════════════

    function clamp(v, min, max) { return v < min ? min : v > max ? max : v; }

    function easeOutCubic(t) { var u = 1 - t; return 1 - u * u * u; }

    function parseDate(dateStr) {
        var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(dateStr || '');
        return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    }

    function dateCn(dateStr) {
        return I18N ? I18N.formatDate(dateStr) : (dateStr || '');
    }

    function weekdayCn(dateStr) {
        return I18N ? I18N.weekday(dateStr) : '';
    }

    function updatedClock(updatedAt) {
        var m = /(\d{1,2}):(\d{2})/.exec(String(updatedAt || ''));
        return m ? (m[1].length < 2 ? '0' + m[1] : m[1]) + ':' + m[2] : '';
    }

    // 与主脚本完全相同的过滤规则:只统计有内容的科目行
    function homeworkItems(record) {
        var list = record && Array.isArray(record.homework) ? record.homework : [];
        return list.filter(function (item) {
            return item && String(item.content == null ? '' : item.content).trim() !== '';
        });
    }

    function subjectTone(name, index) {
        try {
            if (typeof window.subjectColor === 'function') return window.subjectColor(name, index);
        } catch (error) { /* 主脚本辅助函数不可用时走内置色板 */ }
        return FALLBACK_SUBJECT_COLORS[index % FALLBACK_SUBJECT_COLORS.length];
    }

    // 取科目内容的第一行,去掉开头的 [标签],用作卡面摘要
    function contentPreview(content) {
        var lines = String(content == null ? '' : content).split(/\r?\n/);
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;
            return line.replace(/^(\[[^\]]{1,16}\]\s*)+/, '').replace(/\s+/g, ' ').trim() || line;
        }
        return '';
    }

    function roundRectPath(ctx, x, y, w, h, r) {
        r = mod.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.arcTo(x + w, y, x + w, y + r, r);
        ctx.lineTo(x + w, y + h - r);
        ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
        ctx.lineTo(x + r, y + h);
        ctx.arcTo(x, y + h, x, y + h - r, r);
        ctx.lineTo(x, y + r);
        ctx.arcTo(x, y, x + r, y, r);
        ctx.closePath();
    }

    function fitText(ctx, text, maxWidth) {
        text = String(text || '');
        if (!text || ctx.measureText(text).width <= maxWidth) return text;
        var cut = text;
        while (cut.length > 1 && ctx.measureText(cut + '…').width > maxWidth) cut = cut.slice(0, -1);
        return cut + '…';
    }

    function recordsSignature(records) {
        return records.map(function (record) {
            var items = (record.homework || []).map(function (item) {
                return (item.subject || '') + ':' + String(item.content || '').length;
            });
            return [record.date, record.version || 0, record.updated_at || '', items.join(',')].join('~');
        }).join('|');
    }

    // ══════════════════════════════════════════════════════════════════
    // DOM 与全局事件
    // ══════════════════════════════════════════════════════════════════

    function initDom() {
        if (domReady) return;
        if (!document.getElementById('history3d')) return;
        domReady = true;

        refs.historyView = document.getElementById('historyView');
        refs.stage = document.getElementById('historyStage');
        refs.stageInner = document.getElementById('history3d');
        refs.canvas = document.getElementById('historyCanvas');
        refs.newerBtn = document.getElementById('historyNewerBtn');
        refs.olderBtn = document.getElementById('historyOlderBtn');
        refs.counter = document.getElementById('history3dCounter');
        refs.live = document.getElementById('history3dLive');
        refs.dates = document.getElementById('history3dDates');

        refs.modal = document.getElementById('historyDetailModal');
        refs.detailTitle = document.getElementById('historyDetailTitle');
        refs.detailSub = document.getElementById('historyDetailSub');
        refs.detailBody = document.getElementById('historyDetailBody');
        refs.closeDetailBtn = document.getElementById('closeHistoryDetailBtn');

        if (refs.modal) {
            refs.modal.setAttribute('role', 'dialog');
            refs.modal.setAttribute('aria-modal', 'true');
            refs.modal.setAttribute('aria-labelledby', 'historyDetailTitle');
        }
        if (refs.stageInner && !refs.stageInner.getAttribute('aria-describedby')) {
            refs.stageInner.setAttribute('aria-describedby', 'history3dHelp');
        }

        totalController = new AbortController();
        var signal = totalController.signal;

        if (refs.newerBtn) refs.newerBtn.addEventListener('click', function () { requestFlip(-1); }, { signal: signal });
        if (refs.olderBtn) refs.olderBtn.addEventListener('click', function () { requestFlip(1); }, { signal: signal });
        if (refs.stageInner) {
            refs.stageInner.addEventListener('keydown', onStageKeydown, { signal: signal });
            refs.stageInner.addEventListener('wheel', onWheel, { passive: false, signal: signal });
            refs.stageInner.addEventListener('focus', function () {
                if (state.mode === 'ready') requestRender();
            }, { signal: signal });
        }
        if (refs.modal) {
            refs.modal.addEventListener('click', function (event) {
                if (event.target === refs.modal) closeDetail();
            }, { signal: signal });
        }
        if (refs.closeDetailBtn) {
            refs.closeDetailBtn.addEventListener('click', function () { closeDetail(); }, { signal: signal });
        }

        document.addEventListener('keydown', onDocumentKeydown, { signal: signal });
        document.addEventListener('visibilitychange', onVisibilityChange, { signal: signal });

        reduceMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

        if (document.fonts) {
            if (document.fonts.ready && document.fonts.ready.then) {
                document.fonts.ready.then(function () {
                    if (!disposed) redrawAllTextures();
                }).catch(function () { /* 字体接口失败不影响功能 */ });
            }
            if (document.fonts.addEventListener) {
                document.fonts.addEventListener('loadingdone', function () {
                    if (fontTimer) clearTimeout(fontTimer);
                    fontTimer = setTimeout(function () {
                        fontTimer = 0;
                        redrawAllTextures();
                    }, 80);
                }, { signal: signal });
            }
        }
    }

    // 主脚本可能先于本脚本的 DOMContentLoaded 回调调用公开 API,这里按需补齐 DOM 引用
    function ensureDom() {
        if (domReady) return true;
        initDom();
        return domReady;
    }

    function onDocumentKeydown(event) {
        if (!detailOpen) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeDetail();
            return;
        }
        if (event.key !== 'Tab' || !refs.modal) return;
        var focusables = refs.modal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function onVisibilityChange() {
        if (document.hidden) {
            cancelRaf();
        } else if (state.mode === 'ready') {
            requestRender();
        }
    }

    // ══════════════════════════════════════════════════════════════════
    // 能力检测 / 懒加载 / 降级
    // ══════════════════════════════════════════════════════════════════

    function isFlatSkin() {
        return document.documentElement.getAttribute('data-skin') === 'flat';
    }

    function hardwareFallbackReason() {
        if (isFlatSkin()) return 'flat-skin';
        var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn && conn.saveData) return 'save-data';
        if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2) return 'low-memory';
        if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) return 'low-cpu';
        if (!supportsWebGL()) return 'no-webgl';
        return '';
    }

    var webglSupport = null;
    function supportsWebGL() {
        if (webglSupport !== null) return webglSupport;
        webglSupport = false;
        try {
            var probe = document.createElement('canvas');
            var gl = probe.getContext('webgl2') || probe.getContext('webgl');
            if (gl) {
                webglSupport = true;
                var lose = gl.getExtension('WEBGL_lose_context');
                if (lose) lose.loseContext();
            }
        } catch (error) {
            webglSupport = false;
        }
        return webglSupport;
    }

    function ensureThree() {
        if (threeModule) return Promise.resolve(threeModule);
        if (threePromise) return threePromise;
        threePromise = import('./vendor/three.module.min.js?v=1').then(function (mod) {
            threeModule = mod;
            return mod;
        });
        return threePromise;
    }

    function maybeActivate() {
        if (disposed || state.mode === 'disposed' || state.mode === 'fallback') return;
        if (!domReady) return;
        if (!state.viewVisible || state.mode === 'ready' || state.initializing || state.mode === 'loading') return;
        if (!state.records.length) return;

        if (isFlatSkin()) {
            if (state.mode === 'ready') fallback('flat-skin');
            return;
        }
        if (!threeModule) {
            var reason = hardwareFallbackReason();
            if (reason) {
                fallback(reason);
                return;
            }
            state.mode = 'loading';
            ensureThree().then(function () {
                if (disposed) return;
                if (state.mode === 'loading') state.mode = 'idle';
                maybeActivate();
            }).catch(function () {
                if (disposed || state.mode === 'fallback') return;
                state.mode = 'idle';
                fallback('three-import');
            });
            return;
        }

        try {
            state.initializing = true;
            initScene();
            state.initializing = false;
            state.mode = 'ready';
            state.fallbackReason = '';
            refs.stage.hidden = false;
            if (refs.historyView) refs.historyView.classList.add('is-3d');
            // initScene 内的预取链因为 mode 还不是 ready 会中止,这里正式启动一次
            prefetchTextures(state.visualIndex);
            render(performance.now());
            requestRender();
        } catch (error) {
            state.initializing = false;
            fallback('init-error');
        }
    }

    function fallback(reason) {
        if (disposed || state.mode === 'fallback') return;
        state.fallbackReason = reason || 'unknown';
        // 切到纯色皮肤再切回来时,从当前查看的日期继续
        if (state.records[state.activeIndex]) state.keepDate = state.records[state.activeIndex].date;
        teardownScene();
        state.mode = 'fallback';
        state.drag = false;
        pointer = null;
        if (refs.historyView) refs.historyView.classList.remove('is-3d');
        if (refs.stage) refs.stage.hidden = true;
        closeDetail(true);
        clearHud();
    }

    function hideStage() {
        if (refs.historyView) refs.historyView.classList.remove('is-3d');
        if (refs.stage) refs.stage.hidden = true;
        closeDetail(true);
        clearHud();
    }

    // ══════════════════════════════════════════════════════════════════
    // 对外 API
    // ══════════════════════════════════════════════════════════════════

    function onRecords(records) {
        if (disposed || !ensureDom()) return;
        var list = Array.isArray(records) ? records.slice() : [];
        var sig = recordsSignature(list);

        if (!list.length) {
            state.records = [];
            state.signature = '';
            state.keepDate = '';
            state.drag = false;
            teardownScene();
            if (state.mode === 'ready' || state.mode === 'loading') state.mode = 'idle';
            hideStage();
            return;
        }

        var currentDate = state.records[state.activeIndex] ? state.records[state.activeIndex].date : '';
        var wasReady = state.mode === 'ready';

        if (sig === state.signature && (wasReady || state.mode === 'loading')) {
            state.records = list;
            maybeActivate();
            return;
        }

        state.signature = sig;
        state.records = list;
        state.keepDate = currentDate || state.keepDate;

        if (wasReady) {
            // 数据更新:整场重建代价很低(最多 30 张卡),保留当前查看的日期
            teardownScene();
            state.mode = 'idle';
        }
        maybeActivate();
    }

    function setVisible(visible) {
        if (disposed || !ensureDom()) return;
        visible = !!visible;
        if (visible === state.viewVisible) {
            if (visible) {
                maybeActivate();
                if (state.mode === 'ready') requestRender();
            }
            return;
        }
        state.viewVisible = visible;
        if (!visible) {
            settleMotion();
            cancelRaf();
            state.hoverTarget = 0;
            state.hoverAmount = 0;
            closeDetail(true);
            return;
        }
        maybeActivate();
        if (state.mode === 'ready') {
            updateHud(false);
            requestRender();
        }
    }

    function openDate(dateStr) {
        if (disposed || !ensureDom() || !dateStr) return;
        for (var i = 0; i < state.records.length; i++) {
            if (state.records[i].date === dateStr) {
                openDetail(i);
                return;
            }
        }
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        state.mode = 'disposed';
        cancelRaf();
        closeDetail(true);
        teardownScene();
        if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
        if (themeObserver) { themeObserver.disconnect(); themeObserver = null; }
        if (totalController) { totalController.abort(); totalController = null; }
        if (fontTimer) { clearTimeout(fontTimer); fontTimer = 0; }
        if (prefetchTimer) { clearTimeout(prefetchTimer); prefetchTimer = 0; }
        prefetchToken++;
        clearWheelSnap();
        hideStage();
    }

    if (window.History3D) {
        // 已有实例(重复注入)时复用,避免两套场景争抢 canvas
        return;
    }

    window.History3D = {
        onRecords: onRecords,
        setVisible: setVisible,
        openDate: openDate,
        dispose: dispose,
        debugState: debugState,
        debugLoseContext: debugLoseContext
    };

    // ══════════════════════════════════════════════════════════════════
    // 场景初始化
    // ══════════════════════════════════════════════════════════════════

    function initScene() {
        THREE = threeModule;
        if (!THREE) throw new Error('three.js 未加载');
        if (!refs.stage || !refs.stageInner) throw new Error('3D 舞台不存在');

        state.lowMem = (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4);
        state.hoverAmount = 0;
        state.hoverTarget = 0;
        state.vel = 0;
        state.tilt = 0;
        state.drag = false;
        state.settled = true;

        state.activeIndex = 0;
        if (state.keepDate) {
            for (var i = 0; i < state.records.length; i++) {
                if (state.records[i].date === state.keepDate) { state.activeIndex = i; break; }
            }
        }
        state.keepDate = '';
        state.visualIndex = state.activeIndex;
        state.pos = state.activeIndex;
        state.target = state.activeIndex;

        var freshCanvas = document.createElement('canvas');
        freshCanvas.id = 'historyCanvas';
        freshCanvas.setAttribute('aria-hidden', 'true');
        var oldCanvas = refs.canvas || document.getElementById('historyCanvas');
        if (oldCanvas && oldCanvas.parentNode) oldCanvas.parentNode.replaceChild(freshCanvas, oldCanvas);
        else if (refs.stage) refs.stage.insertBefore(freshCanvas, refs.stage.firstChild);
        refs.canvas = freshCanvas;

        // 先展示舞台才能量出真实尺寸;失败时 fallback 会移除 is-3d 并恢复 DOM 卡片
        refs.stage.hidden = false;
        if (refs.historyView) refs.historyView.classList.add('is-3d');

        var width = refs.stage.clientWidth || 0;
        var height = refs.stage.clientHeight || 0;
        if (!width || !height) throw new Error('3D 舞台尺寸为 0');

        state.fanLimit = computeFanLimit();

        sceneController = new AbortController();
        var sceneSignal = sceneController.signal;

        renderer = new THREE.WebGLRenderer({
            canvas: freshCanvas,
            alpha: true,
            antialias: !state.lowMem,
            powerPreference: 'low-power'
        });
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;

        scene = new THREE.Scene();
        cardGroup = new THREE.Group();
        scene.add(cardGroup);

        scene.add(new THREE.AmbientLight(0xffffff, 1.5));
        var dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
        dirLight.position.set(5, 6, 4);
        scene.add(dirLight);

        camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 120);

        // 相机站在 +Z 前方、稍偏 +X 看过来:卡片沿 X 轴左右排开,
        // 像一列侧立的文件卡;当前卡朝 +Z 抽出正对镜头
        var elev = 9 * mod.PI / 180;
        var az = 5 * mod.PI / 180;
        camDir = new THREE.Vector3(
            mod.sin(az) * mod.cos(elev),
            mod.sin(elev),
            mod.cos(az) * mod.cos(elev)
        ).normalize();

        raycaster = new THREE.Raycaster();
        pointerNdc = new THREE.Vector2();

        sharedGeometry = createCardGeometry();

        paperTexture = createPaperTexture();
        sharedPaperMat = new THREE.MeshBasicMaterial({
            map: paperTexture,
            toneMapped: false,
            side: THREE.FrontSide
        });

        createGlow();

        cards = state.records.map(function (record, index) {
            var sideMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(STYLE.normal.side) });
            var mesh = new THREE.Mesh(sharedGeometry, [sharedPaperMat, sideMat]);
            mesh.rotation.order = 'YXZ';
            mesh.userData.cardIndex = index;
            cardGroup.add(mesh);
            return {
                index: index,
                record: record,
                mesh: mesh,
                sideMat: sideMat,
                tex: { normal: null, active: null },  // 两种样式的贴图缓存
                style: ''                             // 当前绑定的样式
            };
        });

        // 首屏同步准备当前卡与左右邻卡的贴图,其余在空闲时间慢慢补齐
        preloadNearTextures();
        refreshActiveStyles();
        applyStaticLayout();
        resizeRenderer();
        updateHud(false);
        prefetchTextures(state.activeIndex);
        buildDateList();

        freshCanvas.addEventListener('webglcontextlost', onContextLost, { signal: sceneSignal });
        freshCanvas.addEventListener('pointerdown', onPointerDown, { signal: sceneSignal });
        freshCanvas.addEventListener('pointermove', onPointerMove, { signal: sceneSignal });
        freshCanvas.addEventListener('pointerup', onPointerUp, { signal: sceneSignal });
        freshCanvas.addEventListener('pointercancel', onPointerCancel, { signal: sceneSignal });
        freshCanvas.addEventListener('pointerleave', onPointerLeave, { signal: sceneSignal });

        if (window.ResizeObserver) {
            resizeObserver = new ResizeObserver(function () {
                if (!renderer || state.mode !== 'ready') return;
                resizeRenderer();
                requestRender();
            });
            resizeObserver.observe(refs.stage);
        } else {
            window.addEventListener('resize', onWindowResize, { signal: sceneSignal });
        }

        watchTheme();
    }

    function watchTheme() {
        if (themeObserver) { themeObserver.disconnect(); themeObserver = null; }
        themeObserver = new MutationObserver(function () {
            if (disposed) return;
            if (isFlatSkin()) {
                if (state.mode === 'ready') fallback('flat-skin');
                return;
            }
            if (state.mode === 'fallback' && state.fallbackReason === 'flat-skin') {
                state.mode = 'idle';
                state.fallbackReason = '';
            }
            if (state.mode === 'idle' && state.viewVisible) maybeActivate();
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-skin']
        });
    }

    function onWindowResize() {
        if (!renderer || state.mode !== 'ready') return;
        resizeRenderer();
        requestRender();
    }

    function onContextLost(event) {
        event.preventDefault();
        if (state.mode === 'ready') fallback('context-lost');
    }

    // ══════════════════════════════════════════════════════════════════
    // 几何体 / 纸面占位贴图 / 当前卡背光
    // ══════════════════════════════════════════════════════════════════

    function createCardGeometry() {
        var shape = new THREE.Shape();
        var w = CARD_W;
        var h = CARD_H;
        var r = CARD_R;
        shape.moveTo(-w / 2 + r, -h / 2);
        shape.lineTo(w / 2 - r, -h / 2);
        shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
        shape.lineTo(w / 2, h / 2 - r);
        shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
        shape.lineTo(-w / 2 + r, h / 2);
        shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
        shape.lineTo(-w / 2, -h / 2 + r);
        shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);

        var geometry = new THREE.ExtrudeGeometry(shape, {
            depth: CARD_T,
            bevelEnabled: false,
            curveSegments: 12,
            UVGenerator: {
                generateTopUV: function (geo, vertices, a, b, c) {
                    function uv(i) {
                        return new THREE.Vector2(
                            (vertices[i * 3] + w / 2) / w,
                            (vertices[i * 3 + 1] + h / 2) / h
                        );
                    }
                    return [uv(a), uv(b), uv(c)];
                },
                generateSideWallUV: function () {
                    return [
                        new THREE.Vector2(0, 0),
                        new THREE.Vector2(0, 0),
                        new THREE.Vector2(0, 0),
                        new THREE.Vector2(0, 0)
                    ];
                }
            }
        });

        // 让厚度居中。几何体本身竖立在 XY 平面、正面朝 +Z;
        // 摆位时先绕 Y 轴转到近乎侧立(正面朝 ±X),抽出时再转回正面朝镜头。
        geometry.translate(0, 0, -CARD_T / 2);
        geometry.computeVertexNormals();
        return geometry;
    }

    // 无文字共享纸面:给扇形两端的卡提供淡淡的分隔线与标题条,避免空白白板
    function createPaperTexture() {
        var W = 512;
        var H = mod.round(W * CARD_H / CARD_W);
        var canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        var ctx = canvas.getContext('2d');

        var bg = ctx.createLinearGradient(0, 0, W * 0.5, H);
        bg.addColorStop(0, '#FCFEFC');
        bg.addColorStop(0.6, '#F2F6F2');
        bg.addColorStop(1, '#E8EFE9');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        ctx.fillStyle = 'rgba(22,35,26,0.72)';
        roundRectPath(ctx, 40, 54, 128, 16, 8);
        ctx.fill();
        ctx.fillStyle = 'rgba(22,35,26,0.2)';
        roundRectPath(ctx, 40, 84, 180, 9, 4.5);
        ctx.fill();

        ctx.fillStyle = 'rgba(47,196,107,0.18)';
        roundRectPath(ctx, W - 118, 52, 74, 28, 14);
        ctx.fill();

        ctx.strokeStyle = 'rgba(22,35,26,0.1)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(40, 150);
        ctx.lineTo(W - 40, 150);
        ctx.stroke();

        for (var i = 0; i < 7; i++) {
            var y = 196 + i * 52;
            var width = (i % 3 === 0 ? 0.62 : i % 2 === 0 ? 0.78 : 0.48) * W;
            ctx.fillStyle = 'rgba(22,35,26,0.10)';
            roundRectPath(ctx, 40, y, width - 80, 9, 4.5);
            ctx.fill();
            ctx.fillStyle = 'rgba(22,35,26,0.055)';
            roundRectPath(ctx, 40, y + 18, (width - 80) * 0.66, 7, 3.5);
            ctx.fill();
        }

        var tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer ? mod.min(16, renderer.capabilities.getMaxAnisotropy()) : 1;
        if (renderer && renderer.capabilities.isWebGL2) {
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = true;
        } else {
            tex.minFilter = THREE.LinearFilter;
            tex.generateMipmaps = false;
        }
        return tex;
    }

    function createGlow() {
        var size = 256;
        var canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        var ctx = canvas.getContext('2d');
        var grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size / 2);
        grad.addColorStop(0, 'rgba(70,226,140,0.62)');
        grad.addColorStop(0.45, 'rgba(52,199,89,0.24)');
        grad.addColorStop(1, 'rgba(52,199,89,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        glowTexture = new THREE.CanvasTexture(canvas);
        glowTexture.colorSpace = THREE.SRGBColorSpace;
        var mat = new THREE.MeshBasicMaterial({
            map: glowTexture,
            transparent: true,
            depthWrite: false,
            opacity: 0.7,
            toneMapped: false,
            blending: THREE.AdditiveBlending
        });
        glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 2.4, CARD_H * 1.2), mat);
        // 光晕垫在整排文件卡后面(-Z 方向),从卡缝间透出来
        glowMesh.position.set(0, 0, ROW_Z - 1.0);
        glowMesh.renderOrder = 0;
        scene.add(glowMesh);
    }

    // ══════════════════════════════════════════════════════════════════
    // CanvasTexture 卡面
    // ══════════════════════════════════════════════════════════════════

    // 绿色当前卡的背景装饰:斜向光带 + 右上同心圆环 + 右下角超大日期水印。
    // 全部用低透明度白色绘制,只增加层次,不抢正文的对比度。
    function drawActiveBackdrop(ctx, W, H, k, record) {
        ctx.save();

        // 斜向柔光带
        var band = ctx.createLinearGradient(0, H * 0.08, W, H * 0.46);
        band.addColorStop(0, 'rgba(255,255,255,0)');
        band.addColorStop(0.45, 'rgba(255,255,255,0.10)');
        band.addColorStop(0.55, 'rgba(255,255,255,0.02)');
        band.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = band;
        ctx.beginPath();
        ctx.moveTo(0, H * 0.06);
        ctx.lineTo(W, H * 0.12);
        ctx.lineTo(W, H * 0.42);
        ctx.lineTo(0, H * 0.36);
        ctx.closePath();
        ctx.fill();

        // 右上角同心圆环
        var cx = W * 0.88, cy = H * 0.10;
        [0.30, 0.46, 0.64].forEach(function (r, i) {
            ctx.beginPath();
            ctx.arc(cx, cy, W * r, 0, mod.PI * 2);
            ctx.strokeStyle = 'rgba(255,255,255,' + (0.12 - i * 0.032) + ')';
            ctx.lineWidth = (2.4 - i * 0.5) * k;
            ctx.stroke();
        });

        // 右下角日期水印(只取「日」,足够大又不会干扰阅读)
        var dayMatch = /^\d{4}-\d{1,2}-(\d{1,2})/.exec(record.date || '');
        if (dayMatch) {
            ctx.font = '800 ' + mod.round(260 * k) + 'px ' + FONT_STACK;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'alphabetic';
            ctx.fillStyle = 'rgba(255,255,255,0.075)';
            ctx.fillText(dayMatch[1], W - 52 * k, H - 108 * k);
        }

        ctx.restore();
    }

    function drawFaceCanvas(record, widthPx, active) {
        var homeworks = homeworkItems(record);
        var W = widthPx;
        var H = mod.round(W * CARD_H / CARD_W);
        var k = W / 1024;              // 以 1024 宽为设计基准
        var palette = active ? STYLE.active : STYLE.normal;
        var canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        var ctx = canvas.getContext('2d');
        if (!ctx) return canvas;

        var margin = 76 * k;

        // ── 底板:竖向渐变 + 左上柔光,模拟磨砂纸/玻璃 ──
        var bg = ctx.createLinearGradient(0, 0, W * 0.35, H);
        bg.addColorStop(0, palette.bgTop);
        bg.addColorStop(0.55, palette.bgMid);
        bg.addColorStop(1, palette.bgBottom);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        var sheen = ctx.createRadialGradient(W * 0.16, 0, 0, W * 0.16, 0, W * 0.9);
        sheen.addColorStop(0, active ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.95)');
        sheen.addColorStop(0.4, active ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.35)');
        sheen.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, W, H);

        // 非当前卡右下角一点点绿意,和当前卡的绿色呼应
        if (!active) {
            var tint = ctx.createRadialGradient(W, H, 0, W, H, W * 0.95);
            tint.addColorStop(0, 'rgba(47,196,107,0.10)');
            tint.addColorStop(1, 'rgba(47,196,107,0)');
            ctx.fillStyle = tint;
            ctx.fillRect(0, 0, W, H);
        }

        // 底部压暗一点点,卡片更像有厚度的实体
        var bottomShade = ctx.createLinearGradient(0, H * 0.68, 0, H);
        bottomShade.addColorStop(0, 'rgba(0,0,0,0)');
        bottomShade.addColorStop(1, active ? 'rgba(0,48,24,0.10)' : 'rgba(30,50,38,0.07)');
        ctx.fillStyle = bottomShade;
        ctx.fillRect(0, 0, W, H);

        // 绿色当前卡:叠加斜向光带 / 同心圆环 / 日期水印,避免大面积纯绿显得单薄
        if (active) drawActiveBackdrop(ctx, W, H, k, record);

        // ── 内侧描边 ──
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 2 * k;
        roundRectPath(ctx, 1.5 * k, 1.5 * k, W - 3 * k, H - 3 * k, 62 * k);
        ctx.stroke();
        // 当前卡再加一道内嵌细描边,做出双层描边的精致感
        if (active) {
            ctx.strokeStyle = 'rgba(255,255,255,0.16)';
            ctx.lineWidth = 1.2 * k;
            roundRectPath(ctx, 18 * k, 18 * k, W - 36 * k, H - 36 * k, 46 * k);
            ctx.stroke();
        }

        // ── 头部:日期 / 星期 / 更新时刻 / 科数 ──
        var dateParts = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(record.date || '');
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = palette.ink;
        // 当前卡用完整中文日期;普通卡只露左边一条窄边,短日期缩小并贴边,保证完整可见
        var dateText = active
            ? dateCn(record.date)
            : (dateParts ? dateParts[2] + '.' + dateParts[3] : dateCn(record.date));
        var dateX = active ? margin : 58 * k;
        ctx.font = '700 ' + mod.round((active ? 92 : 60) * k) + 'px ' + FONT_STACK;
        ctx.fillText(dateText, dateX, 166 * k);
        var dateWidth = ctx.measureText(dateText).width;

        if (active) {
            ctx.font = '500 ' + mod.round(34 * k) + 'px ' + FONT_STACK;
            ctx.fillStyle = palette.muted;
            ctx.fillText(weekdayCn(record.date), margin + dateWidth + 20 * k, 166 * k);
        }

        var clock = updatedClock(record.updated_at);
        if (clock) {
            ctx.font = '400 ' + mod.round(23 * k) + 'px ' + FONT_STACK;
            ctx.fillStyle = palette.faint;
            ctx.textAlign = 'right';
            ctx.fillText(it('更新 ') + clock, W - margin, 220 * k);
            ctx.textAlign = 'left';
        }

        var pillText = I18N ? I18N.nSubjects(homeworks.length) : (homeworks.length + ' 科');
        ctx.font = '600 ' + mod.round(30 * k) + 'px ' + FONT_STACK;
        var pillW = ctx.measureText(pillText).width + 44 * k;
        var pillH = 54 * k;
        var pillX = W - margin - pillW;
        var pillY = 92 * k;
        roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
        ctx.fillStyle = palette.pillBg;
        ctx.fill();
        if (active) {
            ctx.strokeStyle = 'rgba(255,255,255,0.45)';
            ctx.lineWidth = 1.4 * k;
            ctx.stroke();
        }
        ctx.fillStyle = palette.pillInk;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 1 * k);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';

        // 分隔线
        ctx.strokeStyle = palette.line;
        ctx.lineWidth = 1.6 * k;
        ctx.beginPath();
        ctx.moveTo(margin, 286 * k);
        ctx.lineTo(W - margin, 286 * k);
        ctx.stroke();

        // ── 正文摘要:最多 6 科,每科一行标题 + 一行内容预览 ──
        if (!homeworks.length) {
            ctx.fillStyle = palette.muted;
            ctx.font = '600 ' + mod.round(42 * k) + 'px ' + FONT_STACK;
            ctx.textAlign = 'center';
            ctx.fillText(it('当天无作业'), W / 2, H * 0.54);
            ctx.font = '400 ' + mod.round(26 * k) + 'px ' + FONT_STACK;
            ctx.fillStyle = palette.faint;
            ctx.fillText(it('休息一下 · 明天见'), W / 2, H * 0.54 + 58 * k);
            ctx.textAlign = 'left';
        } else {
            var startY = 358 * k;
            var shown = homeworks.slice(0, 6);
            // 科目少的日子把行距拉开,并把内容块在卡片里大致居中,别让下半截全空着
            var rowH = mod.min(190 * k, mod.max(128 * k, (H - 120 * k - startY) / shown.length));
            var blockBottom = startY + (shown.length - 1) * rowH + 42 * k;
            var spare = (H - 120 * k) - blockBottom;
            if (spare > 0) startY += mod.min(110 * k, spare / 2);
            shown.forEach(function (item, i) {
                var y = startY + i * rowH;
                var dotX = margin + 7 * k, dotY = y - 10 * k;
                if (active) {
                    // 当前卡:白色外环 + 科目色内芯,给整片绿色加一点呼吸感
                    ctx.beginPath();
                    ctx.arc(dotX, dotY, 10.5 * k, 0, mod.PI * 2);
                    ctx.fillStyle = 'rgba(255,255,255,' + palette.dotAlpha + ')';
                    ctx.fill();
                    ctx.beginPath();
                    ctx.arc(dotX, dotY, 5.6 * k, 0, mod.PI * 2);
                    ctx.fillStyle = subjectTone(item.subject, i);
                    ctx.fill();
                } else {
                    ctx.beginPath();
                    ctx.arc(dotX, dotY, 7 * k, 0, mod.PI * 2);
                    ctx.fillStyle = subjectTone(item.subject, i);
                    ctx.fill();
                }

                ctx.font = '600 ' + mod.round(32 * k) + 'px ' + FONT_STACK;
                ctx.fillStyle = palette.ink;
                var subjectLabel = item.subject ? (I18N ? I18N.subject(item.subject) : item.subject) : it('其他');
                ctx.fillText(fitText(ctx, subjectLabel, W - margin * 2 - 30 * k), margin + 26 * k, y);

                var preview = contentPreview(item.content);
                if (preview) {
                    ctx.font = '400 ' + mod.round(24 * k) + 'px ' + FONT_STACK;
                    ctx.fillStyle = palette.muted;
                    ctx.fillText(fitText(ctx, preview, W - margin * 2 - 4 * k), margin + 26 * k, y + 42 * k);
                }

                // 整行宽的细分隔线:卡片被旁边压住一部分时,露出的边缘仍像一页档案
                if (i < shown.length - 1) {
                    ctx.strokeStyle = palette.rowLine;
                    ctx.lineWidth = 1.2 * k;
                    ctx.beginPath();
                    ctx.moveTo(margin, y + 84 * k);
                    ctx.lineTo(W - margin, y + 84 * k);
                    ctx.stroke();
                }
            });

            if (homeworks.length > 6) {
                ctx.font = '500 ' + mod.round(23 * k) + 'px ' + FONT_STACK;
                ctx.fillStyle = palette.faint;
                ctx.fillText(I18N
                    ? I18N.tf('另有 {n} 科 · 点开查看', { n: homeworks.length - 6 })
                    : '另有 ' + (homeworks.length - 6) + ' 科 · 点开查看', margin, H - 72 * k);
            }
        }

        // 普通卡左右各一列科目色点:卡片被压住只露出单侧边缘时,也能看到当天的科目构成
        if (!active && homeworks.length) {
            [92 * k, W - 92 * k].forEach(function (x) {
                homeworks.slice(0, 6).forEach(function (item, i) {
                    ctx.beginPath();
                    ctx.arc(x, (380 + i * 118) * k, 7 * k, 0, mod.PI * 2);
                    ctx.fillStyle = subjectTone(item.subject, i);
                    ctx.globalAlpha = 0.82;
                    ctx.fill();
                });
            });
            ctx.globalAlpha = 1;
        }

        // 普通卡左右各一条竖排日期:不论露出哪一侧边缘,都能辨认是哪一天
        if (!active && dateParts) {
            [34 * k, W - 34 * k].forEach(function (x) {
                ctx.save();
                ctx.translate(x, H * 0.56);
                ctx.rotate(-Math.PI / 2);
                ctx.font = '600 ' + mod.round(25 * k) + 'px ' + FONT_STACK;
                ctx.fillStyle = 'rgba(22,35,26,0.17)';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(dateParts[2] + '.' + dateParts[3], 0, 0);
                ctx.restore();
            });
        }

        // ── 底部提示 ──
        ctx.font = '500 ' + mod.round(23 * k) + 'px ' + FONT_STACK;
        ctx.fillStyle = palette.faint;
        ctx.textAlign = 'right';
        ctx.fillText(it('点击查看全文'), W - margin - 14 * k, H - 58 * k);
        ctx.textAlign = 'left';

        ctx.strokeStyle = active ? 'rgba(255,255,255,0.62)' : 'rgba(22,35,26,0.34)';
        ctx.lineWidth = 2 * k;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(W - margin - 8 * k, H - 66 * k);
        ctx.lineTo(W - margin - 2 * k, H - 59 * k);
        ctx.lineTo(W - margin - 8 * k, H - 52 * k);
        ctx.stroke();

        return canvas;
    }

    function makeTexture(canvas) {
        var tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer ? mod.min(16, renderer.capabilities.getMaxAnisotropy()) : 1;
        tex.magFilter = THREE.LinearFilter;
        if (renderer && renderer.capabilities.isWebGL2) {
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = true;
        } else {
            tex.minFilter = THREE.LinearFilter;
            tex.generateMipmaps = false;
        }
        tex.needsUpdate = true;
        return tex;
    }

    // ── 贴图缓存 ──
    // 每张卡按「激活 / 普通」两种样式各缓存一份贴图;翻页时只换材质指针,
    // 不在动画帧里重绘 Canvas、也不重新上传纹理,这是切换跟手的关键。

    function texWidthFor(style) {
        if (state.lowMem) return style === 'active' ? LOW_TOP_TEX_W : LOW_NORMAL_TEX_W;
        return style === 'active' ? TOP_TEX_W : NORMAL_TEX_W;
    }

    function ensureStyleTexture(card, style) {
        if (!card.tex) card.tex = { normal: null, active: null };
        var entry = card.tex[style];
        var width = texWidthFor(style);
        if (entry && entry.width === width) return entry;

        var canvas = drawFaceCanvas(card.record, width, style === 'active');
        var tex = makeTexture(canvas);
        var mat = new THREE.MeshBasicMaterial({
            map: tex,
            toneMapped: false,
            side: THREE.FrontSide
        });
        if (entry) disposeStyleTexture(card, style);
        entry = { texture: tex, material: mat, width: width };
        card.tex[style] = entry;
        return entry;
    }

    function disposeStyleTexture(card, style) {
        var entry = card.tex && card.tex[style];
        if (!entry) return;
        // 正绑在网格上的材质先退回占位纸面,避免继续渲染已释放的资源
        if (card.mesh && card.mesh.material[0] === entry.material) {
            card.mesh.material[0] = sharedPaperMat;
            if (card.style === style) card.style = '';
        }
        if (entry.texture) entry.texture.dispose();
        if (entry.material) entry.material.dispose();
        card.tex[style] = null;
    }

    function bindCardStyle(card, style) {
        var entry = card.tex && card.tex[style];
        if (!entry) entry = ensureStyleTexture(card, style);
        if (card.mesh.material[0] !== entry.material) card.mesh.material[0] = entry.material;
        card.style = style;
    }

    // 首屏同步准备:当前卡两种样式 + 左右各两张的普通样式,保证切换立即有贴图
    function preloadNearTextures() {
        var center = state.activeIndex;
        [0, -1, 1, -2, 2].forEach(function (d) {
            var card = cards[center + d];
            if (!card || (card.tex && card.tex.normal)) return;
            ensureStyleTexture(card, 'normal');
        });
        var active = cards[center];
        if (active) ensureStyleTexture(active, 'active');
    }

    // 视觉激活卡变化时换样式;没缓存到的先用占位纸面,交给空闲预取补齐
    function refreshActiveStyles() {
        var center = state.visualIndex;
        cards.forEach(function (card) {
            var active = card.index === center;
            if (active) {
                bindCardStyle(card, 'active');
            } else if (card.tex && card.tex.normal) {
                bindCardStyle(card, 'normal');
            } else if (card.style !== 'normal') {
                card.mesh.material[0] = sharedPaperMat;
                card.style = '';
            }
            if (card.sideMat) card.sideMat.color.set(active ? STYLE.active.side : STYLE.normal.side);
            card.mesh.renderOrder = active ? 2 : 0;
        });
        prefetchTextures(center);
        evictFarTextures(center);
    }

    // 优先用空闲回调补贴图;再挂一个定时器兜底,
    // 浏览器一直不给空闲窗口时也能继续推进,避免远端卡片长期停在占位纸面
    function scheduleIdle(fn) {
        var ran = false;
        function run() {
            if (ran || disposed) return;
            ran = true;
            fn();
        }
        if (window.requestIdleCallback) {
            requestIdleCallback(run, { timeout: 160 });
        }
        prefetchTimer = setTimeout(run, 40);
    }

    // 空闲时按优先级逐张补齐贴图:当前卡普通样式 → 邻卡激活样式 → 其余可见卡
    function prefetchTextures(center) {
        if (!cards.length || state.mode !== 'ready') return;
        center = clamp(center | 0, 0, cards.length - 1);
        var token = ++prefetchToken;
        var seq = [];
        var limit = state.fanLimit + 1;

        function push(i, style) {
            if (i < 0 || i >= cards.length) return;
            if (mod.abs(i - center) > limit) return;
            var card = cards[i];
            if (!card.tex || !card.tex[style]) seq.push([i, style]);
        }

        push(center, 'normal');
        push(center, 'active');
        push(center - 1, 'active');
        push(center + 1, 'active');
        push(center - 1, 'normal');
        push(center + 1, 'normal');
        for (var d = 2; d <= limit; d++) {
            push(center - d, 'normal');
            push(center + d, 'normal');
        }

        var cursor = 0;
        function step() {
            if (token !== prefetchToken || disposed || state.mode !== 'ready') return;
            var built = 0;
            while (cursor < seq.length && built < 2) {
                var job = seq[cursor++];
                var card = cards[job[0]];
                if (!card || (card.tex && card.tex[job[1]])) continue;
                ensureStyleTexture(card, job[1]);
                // 预取期间这张卡刚好成为视觉激活卡时,立即换上
                if (job[1] === 'active' && card.index === state.visualIndex) {
                    card.mesh.material[0] = card.tex.active.material;
                    card.style = 'active';
                } else if (job[1] === 'normal' && card.index !== state.visualIndex) {
                    // 非激活卡补好普通贴图后立刻绑定,否则会一直停在占位纸面
                    card.mesh.material[0] = card.tex.normal.material;
                    card.style = 'normal';
                }
                built++;
            }
            if (cursor < seq.length) scheduleIdle(step);
        }
        scheduleIdle(step);
    }

    // 控制显存:远离播放头的普通贴图与激活贴图都释放掉
    function evictFarTextures(center) {
        var keep = state.fanLimit + 2;
        cards.forEach(function (card) {
            var distance = mod.abs(card.index - center);
            if (distance > keep) {
                disposeStyleTexture(card, 'normal');
                disposeStyleTexture(card, 'active');
                return;
            }
            if (distance > 1) disposeStyleTexture(card, 'active');
        });
    }

    function redrawAllTextures() {
        if (state.mode !== 'ready' || !renderer || !cards.length) return;
        prefetchToken++;
        cards.forEach(function (card) {
            disposeStyleTexture(card, 'normal');
            disposeStyleTexture(card, 'active');
        });
        preloadNearTextures();
        refreshActiveStyles();
        prefetchTextures(state.visualIndex);
        requestRender();
    }

    // ══════════════════════════════════════════════════════════════════
    // 文件卡匣布局 / 相机
    // ══════════════════════════════════════════════════════════════════

    function computeFanLimit() {
        if (!refs.stage) return 7;
        var w = refs.stage.clientWidth || 1;
        var h = refs.stage.clientHeight || 1;
        var aspect = w / h;
        if (aspect >= 2.2) return 10;
        if (aspect >= 1.8) return 9;
        if (aspect >= 1.5) return 7;
        if (aspect >= 1.1) return 6;
        return 5;
    }

    // 文件柜排布:
    // - 每张卡站在自己的 X 卡位上,卡面朝左右(±X),像侧立的一排文件;
    // - 离播放头越近越“抽出”:朝 +Z 滑到镜头前并转到正面(ry→0),
    //   抽出的程度用 smoothstep 过渡,抽出/塞回都有加减速。
    // k > 0 是更早的日期,落在镜头右侧; k < 0 落在左侧。
    function poseFor(index) {
        var k = index - state.pos;
        var abs = mod.abs(k);
        var visible = abs <= state.fanLimit + 0.75;
        var hover = 0;
        if (!state.drag && index === state.visualIndex) hover = easeOutCubic(state.hoverAmount);

        // 同一时刻最多只有一张卡“抽出”:走到两个卡位中间时,旧卡已塞回、新卡还没抽出,
        // 既像真的抽文件,也避免两张斜转的卡在动画中互相穿插。
        var pull = mod.max(0, 1 - 2 * abs);
        pull = pull * pull * (3 - 2 * pull);
        var edgeRy = mod.PI / 2 - state.rowTip;

        // 没抽出的卡整体往两侧让开,不再躲在中间大卡背后;
        // 抽出程度越高,让开的距离越小,滑回卡匣时正好落到两侧。
        var sideOut = (1 - pull) * ROW_SIDE * (k >= 0 ? 1 : -1);

        return {
            x: k * ROW_STEP + sideOut,
            y: pull * PULL_LIFT + hover * HOVER_LIFT,
            z: ROW_Z + pull * PULL_TRAVEL + hover * HOVER_FORWARD,
            rx: 0,
            ry: edgeRy * (1 - pull),
            rz: state.tilt * pull,
            s: (1 + (ACTIVE_SCALE - 1) * pull) * (1 + hover * HOVER_SCALE),
            visible: visible
        };
    }

    function applyPose(mesh, pose) {
        mesh.position.set(pose.x, pose.y, pose.z);
        mesh.rotation.set(pose.rx || 0, pose.ry || 0, pose.rz || 0);
        mesh.scale.setScalar(pose.s || 1);
        mesh.visible = pose.visible !== false;
    }

    function applyStaticLayout() {
        cards.forEach(function (card) {
            applyPose(card.mesh, poseFor(card.index));
        });
    }

    function resizeRenderer() {
        if (!renderer || !camera || !refs.stage) return;
        var width = refs.stage.clientWidth;
        var height = refs.stage.clientHeight;
        if (!width || !height) return;

        var aspect = width / height;
        var newLimit = computeFanLimit();
        // 舞台越窄,立卡越朝镜头微转,两侧露出的纸边才看得出来
        var newTip = aspect < 0.95 ? 0.17 : (aspect < 1.35 ? 0.13 : ROW_TIP);
        if (newLimit !== state.fanLimit || newTip !== state.rowTip) {
            state.fanLimit = newLimit;
            state.rowTip = newTip;
            prefetchToken++;             // 可见范围变了,重新排预取
            applyStaticLayout();
        }

        var dpr = mod.min(window.devicePixelRatio || 1, state.lowMem ? 1.5 : 2);
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        camera.aspect = aspect;
        camera.updateProjectionMatrix();

        var vFov = camera.fov * mod.PI / 180;
        var tanV = mod.tan(vFov / 2);
        var tanH = tanV * camera.aspect;
        var limit = state.fanLimit;

        // 横向取景:宽屏按整排卡位(含两侧让位)算;竖屏只按约 4 个卡位取景,
        // 让更远的文件卡自然溢出画面两侧,当前卡不会被挤得太小
        var pullZ = ROW_Z + PULL_TRAVEL;
        var fitSlots = aspect < 1.0 ? mod.min(limit, 4) : limit;
        var rowHalf = fitSlots * ROW_STEP + CARD_T + (aspect < 1.0 ? 0 : ROW_SIDE);
        var distW = rowHalf / (0.94 * tanH);
        var distH = pullZ + ((CARD_H / 2) * ACTIVE_SCALE + 0.5) / (0.9 * tanV);
        cameraDistance = mod.max(distW, distH, 8);

        // 拖动灵敏度 = 相邻两个卡位在屏幕上的距离,做到 1:1 跟手
        var pxPerWorld = height / (2 * tanV * cameraDistance);
        state.pxPerCard = mod.max(MIN_DRAG_PX, ROW_STEP * pxPerWorld);

        updateCamera();
    }

    function updateCamera() {
        if (!camera || !camDir) return;
        camera.position.set(
            camDir.x * cameraDistance,
            camDir.y * cameraDistance,
            camDir.z * cameraDistance
        );
        // 对准抽出的那张卡,保证当前卡在画面正中
        camera.lookAt(0, 0, ROW_Z + PULL_TRAVEL);
        camera.updateMatrixWorld();
    }

    // ══════════════════════════════════════════════════════════════════
    // 渲染循环
    // ══════════════════════════════════════════════════════════════════

    function requestRender() {
        if (disposed || state.mode !== 'ready' || !state.viewVisible || document.hidden) return;
        if (rafId) return;
        rafId = requestAnimationFrame(frame);
    }

    function cancelRaf() {
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
    }

    function frame(now) {
        rafId = 0;
        if (disposed || !renderer || state.mode !== 'ready') return;
        if (!state.viewVisible || document.hidden) return;
        render(now);
    }

    function render(now) {
        if (!renderer || !scene || !camera) return;
        var animating = stepMotion(now);
        renderer.render(scene, camera);
        state.frames++;
        if (animating) scheduleNextFrame();
    }

    function scheduleNextFrame() {
        if (!rafId && !disposed && state.viewVisible && !document.hidden && state.mode === 'ready') {
            rafId = requestAnimationFrame(frame);
        }
    }

    // ══════════════════════════════════════════════════════════════════
    // 弹簧驱动的连续切换
    // ══════════════════════════════════════════════════════════════════

    function prefersReducedMotion() {
        return !!(reduceMotionQuery && reduceMotionQuery.matches);
    }

    function hudIndex() {
        if (!state.records.length) return 0;
        return clamp(mod.round(state.target), 0, state.records.length - 1);
    }

    function canFlip(dir) {
        if (state.mode !== 'ready' || !state.records.length) return false;
        var target = hudIndex() + dir;
        return target >= 0 && target < state.records.length;
    }

    // 滚轮/按钮/键盘只改写目标位置,弹簧从当前位置追过去;
    // 连续输入会不断叠加目标,不再排队丢弃。
    function requestFlip(dir) {
        if (state.mode !== 'ready' || !state.records.length) return false;
        var next = clamp(mod.round(state.target) + dir, 0, state.records.length - 1);
        if (next === mod.round(state.target)) return false;

        state.target = next;
        state.settled = false;
        if (prefersReducedMotion()) {
            state.pos = next;
            state.vel = 0;
            state.visualIndex = next;
            state.activeIndex = next;
            refreshActiveStyles();
        } else {
            prefetchTextures(next);
        }
        updateHud(false);
        updateButtons();
        requestRender();
        return true;
    }

    // 每帧推进:弹簧积分 → 视觉激活卡跨过中点 → 悬停回弹 → 应用姿态
    function stepMotion(now) {
        var dt = state.lastFrameAt ? mod.min((now - state.lastFrameAt) / 1000, 0.05) : 0.016;
        state.lastFrameAt = now;
        var animating = false;

        if (state.drag) {
            state.vel = 0;
            state.tilt = 0;
        } else {
            var diff = state.target - state.pos;
            if (diff !== 0 || state.vel !== 0) {
                var accel = SPRING_STIFF * diff - SPRING_DAMP * state.vel;
                state.vel += accel * dt;
                state.pos += state.vel * dt;
                if (mod.abs(state.target - state.pos) < 0.001 && mod.abs(state.vel) < 0.02) {
                    state.pos = state.target;
                    state.vel = 0;
                }
                animating = true;
            }
            // 速度越大,整叠卡轻轻侧倾,停下来自然回正
            state.tilt = clamp(state.vel * 0.014, -0.06, 0.06);

            // 接近目标时才给新卡换样式;快速连续翻滚时不会一路狂换贴图
            if (mod.abs(state.target - state.pos) < 1.25) {
                var vi = clamp(mod.round(state.pos), 0, state.records.length - 1);
                if (vi !== state.visualIndex) {
                    state.visualIndex = vi;
                    state.activeIndex = vi;
                    refreshActiveStyles();
                }
            }
        }

        // 悬停/点击反馈的缓动
        var hoverDiff = state.hoverTarget - state.hoverAmount;
        if (mod.abs(hoverDiff) > 0.002) {
            state.hoverAmount += hoverDiff * mod.min(1, dt * 9);
            animating = true;
        } else if (state.hoverAmount !== state.hoverTarget) {
            state.hoverAmount = state.hoverTarget;
            animating = true;
        }

        cards.forEach(function (card) {
            applyPose(card.mesh, poseFor(card.index));
        });

        if (!state.drag && !animating && !state.settled) {
            state.settled = true;
            state.pos = state.target = clamp(mod.round(state.target), 0, state.records.length - 1);
            state.visualIndex = state.activeIndex = state.pos;
            refreshActiveStyles();
            cards.forEach(function (card) {
                applyPose(card.mesh, poseFor(card.index));
            });
            updateHud(true);
            updateButtons();
        }
        return animating;
    }

    // 离开视图 / 数据重建时立即落到目标,避免留下半截状态
    function settleMotion() {
        if (!state.records.length) return;
        state.drag = false;
        pointer = null;
        state.vel = 0;
        state.tilt = 0;
        state.hoverTarget = 0;
        state.hoverAmount = 0;
        state.pos = state.target = clamp(mod.round(state.target), 0, state.records.length - 1);
        state.visualIndex = state.activeIndex = state.pos;
        state.settled = true;
        refreshActiveStyles();
        applyStaticLayout();
        updateHud(false);
    }

    // ══════════════════════════════════════════════════════════════════
    // 输入
    // ══════════════════════════════════════════════════════════════════

    // 滚轮/触控板直接推动连续目标位置:手感是"搓纸堆",而不是一格一格跳
    function onWheel(event) {
        if (state.mode !== 'ready' || detailOpen || state.drag) return;
        var dx = event.deltaX || 0;
        var dy = event.deltaY || 0;
        var delta = mod.abs(dx) > mod.abs(dy) ? dx : dy;
        if (!delta) return;
        var unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
        delta *= unit;
        delta = clamp(delta, -WHEEL_STEP * 1.5, WHEEL_STEP * 1.5);

        var total = state.records.length;
        var prevSnapped = clamp(mod.round(state.target), 0, total - 1);
        var next = clamp(state.target + delta / WHEEL_STEP, 0, total - 1);
        if (next === state.target) {
            // 已经到头:放行页面滚动
            clearWheelSnap();
            return;
        }

        event.preventDefault();
        state.target = next;
        state.settled = false;
        // 目标跨过整卡时才重排预取队列,避免每个滚轮事件都重置进度
        var snappedTarget = clamp(mod.round(next), 0, total - 1);
        if (snappedTarget !== prevSnapped) prefetchTextures(snappedTarget);
        if (prefersReducedMotion()) {
            state.pos = next;
            state.vel = 0;
        }
        updateHud(false);
        updateButtons();
        scheduleWheelSnap();
        requestRender();
    }

    // 停止滚动后吸附到最近的一天,弹簧负责最后那段丝滑的回正
    function scheduleWheelSnap() {
        clearWheelSnap();
        wheelSnapTimer = setTimeout(function () {
            wheelSnapTimer = 0;
            if (state.mode !== 'ready' || state.drag) return;
            var snapped = clamp(mod.round(state.target), 0, state.records.length - 1);
            if (snapped === state.target) return;
            state.target = snapped;
            state.settled = false;
            prefetchTextures(snapped);
            updateHud(false);
            updateButtons();
            requestRender();
        }, WHEEL_SNAP_MS);
    }

    function clearWheelSnap() {
        if (wheelSnapTimer) {
            clearTimeout(wheelSnapTimer);
            wheelSnapTimer = 0;
        }
    }

    function onStageKeydown(event) {
        if (state.mode !== 'ready' || detailOpen) return;
        var key = event.key;
        if (key === 'ArrowUp' || key === 'ArrowLeft' || key === 'PageUp') {
            event.preventDefault();
            requestFlip(-1);
        } else if (key === 'ArrowDown' || key === 'ArrowRight' || key === 'PageDown') {
            event.preventDefault();
            requestFlip(1);
        } else if (key === 'Enter' || key === ' ') {
            event.preventDefault();
            openDetail(hudIndex());
        }
    }

    var pointer = null;

    function onPointerDown(event) {
        if (state.mode !== 'ready' || detailOpen) return;
        if (event.button !== undefined && event.button !== 0) return;
        pointer = {
            id: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastAt: performance.now(),
            at: performance.now(),
            type: event.pointerType || 'mouse',
            dragging: false,
            vx: 0,
            startPos: state.pos
        };
        state.hoverTarget = 0;
        // 手指横向滑出画布时仍能收到 pointerup,避免残留拖动状态
        try { refs.canvas.setPointerCapture(event.pointerId); } catch (error) { /* 忽略 */ }
    }

    // 开始横向拖动:整叠卡先退回普通样式,松手后再点亮目标卡,
    // 这样拖动过程中不会因为换贴图掉帧。
    function beginDrag(p) {
        p.dragging = true;
        p.startPos = state.pos;
        state.drag = true;
        state.settled = false;
        state.vel = 0;
        state.tilt = 0;
        state.hoverTarget = 0;
        state.hoverAmount = 0;
        clearWheelSnap();

        var center = state.visualIndex;
        cards.forEach(function (card) {
            if (!card.tex || !card.tex.normal) {
                if (card.index === center) ensureStyleTexture(card, 'normal');
            }
            if (card.tex && card.tex.normal) bindCardStyle(card, 'normal');
            else if (card.index === center) card.mesh.material[0] = sharedPaperMat;
            card.sideMat.color.set(STYLE.normal.side);
            card.mesh.renderOrder = 0;
        });
        if (refs.canvas) refs.canvas.style.cursor = 'grabbing';
        requestRender();
    }

    function onPointerMove(event) {
        if (state.mode !== 'ready' || detailOpen) return;

        if (pointer && event.pointerId === pointer.id) {
            var dx = event.clientX - pointer.startX;
            var dy = event.clientY - pointer.startY;
            if (!pointer.dragging && mod.abs(dx) > 8 && mod.abs(dx) > mod.abs(dy) * 1.15) {
                beginDrag(pointer);
            }
            if (!pointer.dragging) return;

            var total = state.records.length;
            var next = clamp(pointer.startPos - dx / state.pxPerCard, 0, total - 1);
            state.pos = next;
            state.target = next;
            state.vel = 0;
            state.lastFrameAt = 0;
            state.settled = false;

            var now = performance.now();
            var elapsed = now - pointer.lastAt;
            if (elapsed > 4) {
                pointer.vx = (event.clientX - pointer.lastX) / elapsed;   // px/ms,向右为正
                pointer.lastX = event.clientX;
                pointer.lastAt = now;
            }

            var vi = clamp(mod.round(next), 0, total - 1);
            if (vi !== state.visualIndex) {
                state.visualIndex = vi;
                state.activeIndex = vi;
                updateHud(false);
                updateButtons();
            }
            requestRender();
            return;
        }

        if ((event.pointerType || 'mouse') === 'mouse' && !state.drag && cards.length) {
            var hit = hitsActiveCard(event.clientX, event.clientY);
            state.hoverTarget = hit ? 1 : 0;
            if (refs.canvas) refs.canvas.style.cursor = hit ? 'pointer' : 'default';
            if (state.hoverTarget !== state.hoverAmount) requestRender();
        }
    }

    function onPointerUp(event) {
        if (!pointer || event.pointerId !== pointer.id) {
            pointer = null;
            return;
        }
        var p = pointer;
        pointer = null;
        if (state.mode !== 'ready' || detailOpen) {
            state.drag = false;
            return;
        }

        if (p.dragging) {
            state.drag = false;
            var total = state.records.length;
            // 松手速度换算成惯性,再吸附到最近的一天
            var posVel = -(p.vx || 0) / state.pxPerCard;          // 卡片/毫秒
            var target = clamp(mod.round(state.pos + posVel * 140), 0, total - 1);
            state.target = target;
            state.vel = prefersReducedMotion() ? 0 : clamp(posVel * 1000, -8, 8);
            state.settled = false;
            state.visualIndex = clamp(mod.round(state.pos), 0, total - 1);
            state.activeIndex = state.visualIndex;
            refreshActiveStyles();
            prefetchTextures(target);
            updateHud(false);
            updateButtons();
            if (refs.canvas) refs.canvas.style.cursor = 'default';
            requestRender();
            return;
        }

        if (performance.now() - p.at > 700) return;
        var dx = event.clientX - p.startX;
        var dy = event.clientY - p.startY;
        if (mod.abs(dx) > 8 || mod.abs(dy) > 8) return;
        if (hitsActiveCard(event.clientX, event.clientY)) openDetail(state.activeIndex);
    }

    function onPointerCancel() {
        pointer = null;
        if (!state.drag) return;
        state.drag = false;
        state.target = clamp(mod.round(state.pos), 0, state.records.length - 1);
        state.vel = 0;
        state.visualIndex = state.activeIndex = mod.round(state.pos);
        refreshActiveStyles();
        updateHud(false);
        updateButtons();
        if (refs.canvas) refs.canvas.style.cursor = 'default';
        requestRender();
    }

    function onPointerLeave() {
        if (state.drag) return;
        state.hoverTarget = 0;
        if (refs.canvas) refs.canvas.style.cursor = 'default';
        requestRender();
    }

    function hitsActiveCard(clientX, clientY) {
        if (!renderer || !camera || !raycaster || !refs.canvas || !cards.length) return false;
        var active = cards[state.activeIndex];
        if (!active || !active.mesh.visible) return false;
        var rect = refs.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        pointerNdc.set(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(pointerNdc, camera);
        try {
            return raycaster.intersectObject(active.mesh, false).length > 0;
        } catch (error) {
            return false;
        }
    }

    // ══════════════════════════════════════════════════════════════════
    // HUD / 无障碍
    // ══════════════════════════════════════════════════════════════════

    function updateHud(announce, index) {
        if (!refs.counter) return;
        var total = state.records.length;
        var idx = typeof index === 'number'
            ? clamp(index, 0, total - 1)
            : hudIndex();
        var record = state.records[idx];
        if (!record) { clearHud(); return; }
        var count = homeworkItems(record).length;
        var countText = I18N ? I18N.nSubjects(count) : (count + ' 科');
        refs.counter.textContent = dateCn(record.date) + ' ' + weekdayCn(record.date) + ' · ' +
            countText + ' · ' + (idx + 1) + '/' + total;

        if (refs.stageInner) {
            refs.stageInner.setAttribute('aria-label', I18N && I18N.isEn()
                ? 'History card, currently ' + dateCn(record.date) + ' ' + weekdayCn(record.date) +
                    ', ' + countText + ', day ' + (idx + 1) + ' of ' + total
                : '历史作业卡片,当前 ' + dateCn(record.date) + ' ' + weekdayCn(record.date) +
                    ',共 ' + count + ' 科作业,第 ' + (idx + 1) + ' 天,共 ' + total + ' 天');
        }
        updateButtons();

        if (refs.dates) {
            var buttons = refs.dates.querySelectorAll('button');
            buttons.forEach(function (btn, i) {
                if (i === idx) btn.setAttribute('aria-current', 'true');
                else btn.removeAttribute('aria-current');
            });
        }
        if (announce && refs.live) {
            refs.live.textContent = I18N && I18N.isEn()
                ? 'Switched to ' + dateCn(record.date) + ' ' + weekdayCn(record.date) + ', ' + countText
                : '已切换到 ' + dateCn(record.date) + ' ' + weekdayCn(record.date) +
                    ',' + count + ' 科作业';
        }
    }

    function updateButtons() {
        var total = state.records.length;
        var idx = hudIndex();
        if (refs.newerBtn) refs.newerBtn.disabled = idx <= 0 || total === 0;
        if (refs.olderBtn) refs.olderBtn.disabled = idx >= total - 1 || total === 0;
    }

    function clearHud() {
        if (refs.counter) refs.counter.textContent = '';
        if (refs.live) refs.live.textContent = '';
        if (refs.dates) refs.dates.replaceChildren();
        if (refs.newerBtn) refs.newerBtn.disabled = true;
        if (refs.olderBtn) refs.olderBtn.disabled = true;
    }

    function buildDateList() {
        if (!refs.dates) return;
        var frag = document.createDocumentFragment();
        state.records.forEach(function (record, index) {
            var li = document.createElement('li');
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.tabIndex = -1;
            var count = homeworkItems(record).length;
            btn.textContent = I18N && I18N.isEn()
                ? dateCn(record.date) + ' ' + weekdayCn(record.date) + ', ' +
                    I18N.nSubjects(count) + ', ' + it('查看全文')
                : dateCn(record.date) + ' ' + weekdayCn(record.date) + ',' + count + ' 科作业,查看全文';
            btn.addEventListener('click', function () { openDetail(index); });
            li.appendChild(btn);
            frag.appendChild(li);
        });
        refs.dates.replaceChildren(frag);
    }

    // ══════════════════════════════════════════════════════════════════
    // 详情弹窗
    // ══════════════════════════════════════════════════════════════════

    function openDetail(index) {
        if (disposed || detailOpen) return;
        var record = state.records[index];
        if (!record || !refs.modal) return;
        var items = homeworkItems(record);

        if (refs.detailTitle) {
            refs.detailTitle.textContent = dateCn(record.date) + ' ' + weekdayCn(record.date);
        }
        if (refs.detailSub) {
            var pieces = [I18N ? I18N.nSubjects(items.length) : (items.length + ' 科')];
            if (record.version) pieces.push(it('版本 v') + record.version);
            var clock = updatedClock(record.updated_at);
            if (clock) pieces.push(it('更新 ') + clock);
            refs.detailSub.textContent = pieces.join(' · ');
        }
        if (refs.detailBody) {
            var content = null;
            try {
                if (typeof window.historyDetailBuilder === 'function') content = window.historyDetailBuilder(record);
            } catch (error) { content = null; }
            if (!content) content = buildFallbackDetail(record, items);
            if (!items.length) {
                var empty = document.createElement('p');
                empty.className = 'history-detail-empty';
                empty.textContent = it('当天没有作业记录');
                content.appendChild(empty);
            }
            refs.detailBody.replaceChildren(content);
            refs.detailBody.scrollTop = 0;
        }

        lastFocus = document.activeElement && document.activeElement !== document.body
            ? document.activeElement
            : refs.stageInner;
        detailOpen = true;
        state.hoverTarget = 0;
        requestRender();
        refs.modal.classList.add('show');
        if (refs.closeDetailBtn) {
            try { refs.closeDetailBtn.focus({ preventScroll: true }); }
            catch (error) { refs.closeDetailBtn.focus(); }
        }
    }

    function buildFallbackDetail(record, items) {
        var detail = document.createElement('div');
        detail.className = 'hist-detail';
        var meta = document.createElement('div');
        meta.className = 'hist-detail-meta';
        var version = document.createElement('span');
        version.textContent = it('版本 v') + (record.version || 0);
        var updated = document.createElement('span');
        updated.textContent = record.updated_at ? it('最后更新 ') + record.updated_at : '';
        meta.append(version, updated);

        var list = document.createElement('div');
        list.className = 'hist-items';
        items.forEach(function (item, i) {
            var row = document.createElement('div');
            row.className = 'hist-item';
            var subject = document.createElement('span');
            subject.className = 'hist-subject';
            subject.style.setProperty('--subj-color', subjectTone(item.subject, i));
            subject.textContent = item.subject
                ? (I18N ? I18N.subject(item.subject) : item.subject)
                : it('其他');
            var body = document.createElement('div');
            body.className = 'hist-content';
            body.textContent = item.content || '';
            row.append(subject, body);
            list.appendChild(row);
        });
        detail.append(meta, list);
        return detail;
    }

    function closeDetail(silent) {
        if (!detailOpen) {
            if (!silent && refs.modal) refs.modal.classList.remove('show');
            return;
        }
        detailOpen = false;
        if (refs.modal) refs.modal.classList.remove('show');
        requestRender();
        if (!silent) {
            var target = lastFocus && document.contains(lastFocus) ? lastFocus : refs.stageInner;
            if (target && target.focus) {
                try { target.focus({ preventScroll: true }); }
                catch (error) { target.focus(); }
            }
        }
        lastFocus = null;
    }

    // ══════════════════════════════════════════════════════════════════
    // 销毁
    // ══════════════════════════════════════════════════════════════════

    function teardownScene() {
        cancelRaf();
        clearWheelSnap();
        prefetchToken++;
        if (prefetchTimer) { clearTimeout(prefetchTimer); prefetchTimer = 0; }
        state.drag = false;
        state.vel = 0;
        state.tilt = 0;
        state.settled = true;
        state.hoverTarget = 0;
        state.hoverAmount = 0;
        state.lastFrameAt = 0;

        if (sceneController) {
            sceneController.abort();
            sceneController = null;
        }
        if (resizeObserver) {
            resizeObserver.disconnect();
            resizeObserver = null;
        }

        if (renderer) {
            try { renderer.dispose(); } catch (error) { /* 忽略销毁异常 */ }
            try {
                var gl = renderer.getContext && renderer.getContext();
                var lose = gl && gl.getExtension('WEBGL_lose_context');
                if (lose) lose.loseContext();
            } catch (error) { /* 忽略 */ }
        }

        cards.forEach(function (card) {
            if (card.tex) {
                ['normal', 'active'].forEach(function (style) {
                    var entry = card.tex[style];
                    if (!entry) return;
                    if (entry.texture) entry.texture.dispose();
                    if (entry.material) entry.material.dispose();
                    card.tex[style] = null;
                });
            }
            if (card.sideMat) card.sideMat.dispose();
        });
        cards = [];

        if (glowMesh) {
            if (glowMesh.geometry) glowMesh.geometry.dispose();
            if (glowMesh.material) glowMesh.material.dispose();
            glowMesh = null;
        }
        if (glowTexture) {
            glowTexture.dispose();
            glowTexture = null;
        }
        if (sharedGeometry) {
            sharedGeometry.dispose();
            sharedGeometry = null;
        }
        if (sharedPaperMat) {
            sharedPaperMat.dispose();
            sharedPaperMat = null;
        }
        if (paperTexture) {
            paperTexture.dispose();
            paperTexture = null;
        }
        if (cardGroup) {
            cardGroup.clear();
            cardGroup = null;
        }

        scene = null;
        camera = null;
        renderer = null;
        camDir = null;
        raycaster = null;
        pointerNdc = null;
        pointer = null;
        THREE = null;
    }

    // ══════════════════════════════════════════════════════════════════
    // 调试
    // ══════════════════════════════════════════════════════════════════

    function debugState() {
        return {
            mode: state.mode,
            fallbackReason: state.fallbackReason,
            activeIndex: state.activeIndex,
            activeDate: state.records[state.activeIndex] ? state.records[state.activeIndex].date : '',
            total: state.records.length,
            phase: state.settled ? 'idle' : 'moving',
            pos: state.pos,
            target: state.target,
            velocity: state.vel,
            dragging: state.drag,
            frames: state.frames,
            textured: cards.filter(function (card) {
                return !!(card.tex && (card.tex.normal || card.tex.active));
            }).length,
            textures: cards.reduce(function (sum, card) {
                return sum + (card.tex ? (card.tex.normal ? 1 : 0) + (card.tex.active ? 1 : 0) : 0);
            }, 0),
            fanLimit: state.fanLimit,
            viewVisible: state.viewVisible,
            hover: state.hoverAmount,
            dpr: renderer ? renderer.getPixelRatio() : 0,
            canvas: refs.canvas ? { width: refs.canvas.width, height: refs.canvas.height } : null,
            is3d: refs.historyView ? refs.historyView.classList.contains('is-3d') : false,
            detailOpen: detailOpen
        };
    }

    function debugLoseContext() {
        if (!renderer) return false;
        try {
            var gl = renderer.getContext();
            var lose = gl && gl.getExtension('WEBGL_lose_context');
            if (!lose) return false;
            lose.loseContext();
            return true;
        } catch (error) {
            return false;
        }
    }

    // ══════════════════════════════════════════════════════════════════
    // 启动
    // ══════════════════════════════════════════════════════════════════

    function boot() {
        if (disposed || !document.body) return;
        initDom();
        // 主脚本若在 DOMContentLoaded 之前就打开过历史视图,这里补一次激活
        if (state.viewVisible) maybeActivate();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
