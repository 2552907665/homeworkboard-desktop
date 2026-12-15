/* ==========================================================================
   贴纸
   --
   贴纸选择、张贴、拖动缩放旋转;数据只存本机 localStorage。

   对外暴露:HW.stickers.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.stickers = HW.stickers || {};

// ═══ 贴纸系统 ═══
// 交互:功能菜单按钮右侧「贴纸」→ 选样式/大小 → 点击主区域张贴(最多 30 张)
// → 保存退出;底部滑块右滑到底可一键清空全部贴纸。
// 贴纸左上角旋转柄:拖动可绕中心任意角度旋转,双击回正。
// 坐标按 app-main 的百分比保存,不同屏幕尺寸下不会错位;
// 数据只存在本机 localStorage,不上传服务器。
var STICKER_KEY = 'hw_stickers_v1';

var STICKER_MAX = 30;

var STICKER_FALLBACK = [{ src: 'Sticker/DSC00350.png', name: HW.tr('默认贴纸') }];

var stickerAssets = STICKER_FALLBACK.slice();

var stickerSelectedSrc = STICKER_FALLBACK[0].src;

var stickerSelectedSize = 'm';

var stickerMode = false;

var savedStickers = loadSavedStickers();

var draftStickers = [];

function stickerClamp(value, min, max) {
    if (!isFinite(value)) return (min + max) / 2;
    return Math.min(Math.max(value, min), max);
}

// 把角度规范到 -180°~180°;snap=true 时接近正位(±4°)自动回正
function stickerNormalizeAngle(value, snap) {
    var deg = parseFloat(value);
    if (!isFinite(deg)) return 0;
    deg = ((deg + 180) % 360 + 360) % 360 - 180;
    if (snap && Math.abs(deg) < 4) deg = 0;
    return Math.round(deg * 10) / 10;
}

// 读取本机贴纸:过滤非法资源名与越界坐标,数量超过上限时截断
function loadSavedStickers() {
    try {
        var raw = JSON.parse(localStorage.getItem(STICKER_KEY) || '[]');
        if (!Array.isArray(raw)) return [];
        return raw.slice(0, STICKER_MAX).map(function (item) {
            if (!item || typeof item.src !== 'string' || item.src.indexOf('Sticker/') !== 0) return null;
            return {
                src: item.src,
                x: stickerClamp(parseFloat(item.x), 0, 100),
                y: stickerClamp(parseFloat(item.y), 0, 100),
                size: ['s', 'm', 'l'].indexOf(item.size) >= 0 ? item.size : 'm',
                rotate: stickerNormalizeAngle(item.rotate, false)
            };
        }).filter(Boolean);
    } catch (e) {
        return [];
    }
}

function persistStickers(list) {
    try { localStorage.setItem(STICKER_KEY, JSON.stringify(list)); } catch (e) {}
}

// 从服务器 Sticker 目录取清单;接口不可用时退回内置的默认贴纸,
// 保证本地静态预览(没有 PHP)也能正常使用
function loadStickerAssets() {
    return fetch('api/stickers.php', { cache: 'no-store' })
        .then(function (res) {
            if (!res.ok) throw new Error('http ' + res.status);
            return res.json();
        })
        .then(function (data) {
            if (!data || !data.success || !Array.isArray(data.stickers)) throw new Error('bad payload');
            var list = data.stickers.filter(function (item) {
                return item && typeof item.src === 'string' &&
                    /^Sticker\/[^\/]+\.(png|jpe?g|webp|gif|svg)$/i.test(item.src);
            }).map(function (item) {
                return { src: item.src, name: item.name || HW.tr('贴纸') };
            });
            if (!list.length) throw new Error('empty');
            return list;
        })
        .catch(function () { return STICKER_FALLBACK.slice(); });
}

function renderStickerPicker() {
    var picker = document.getElementById('stickerPicker');
    if (!picker) return;
    picker.innerHTML = '';
    // 当前选中的资源可能已被删除,自动回到第一张
    var exists = stickerAssets.some(function (item) { return item.src === stickerSelectedSrc; });
    if (!exists) stickerSelectedSrc = stickerAssets[0].src;

    stickerAssets.forEach(function (asset, index) {
        var btn = document.createElement('button');
        btn.type = 'button';
        var selected = asset.src === stickerSelectedSrc;
        btn.className = 'sticker-option' + (selected ? ' active' : '');
        btn.title = asset.name || (HW.tr('贴纸 ') + (index + 1));
        btn.setAttribute('aria-label', HW.tr('选择贴纸:') + (asset.name || (index + 1)));
        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
        var img = document.createElement('img');
        img.src = asset.src;
        img.alt = '';
        img.draggable = false;
        btn.appendChild(img);
        btn.addEventListener('click', function () {
            stickerSelectedSrc = asset.src;
            picker.querySelectorAll('.sticker-option').forEach(function (el) {
                var on = el === btn;
                el.classList.toggle('active', on);
                el.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        });
        picker.appendChild(btn);
    });
}

function createStickerEl(item, index, editable) {
    var el = document.createElement('div');
    el.className = 'sticker sticker-size-' + item.size;
    el.style.left = item.x + '%';
    el.style.top = item.y + '%';
    // 旋转角度通过自定义属性交给 CSS,保留 translate(-50%,-50%) 的居中定位
    el.style.setProperty('--sticker-rotate', stickerNormalizeAngle(item.rotate, false) + 'deg');
    el.setAttribute('data-index', index);
    var img = document.createElement('img');
    img.src = item.src;
    img.alt = '';
    img.draggable = false;
    el.appendChild(img);
    if (editable) {
        el.classList.add('is-editable');
        el.title = HW.tr('按住拖动位置,点击移除');
        var badge = document.createElement('span');
        badge.className = 'sticker-remove';
        badge.setAttribute('aria-hidden', 'true');
        // 叉号改用 SVG 描边,几何中心与圆心严格对齐(文字 × 会受字形边距影响偏移)
        var badgeIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        badgeIcon.setAttribute('class', 'ic');
        var badgeUse = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        badgeUse.setAttribute('href', '#icon-close');
        badgeIcon.appendChild(badgeUse);
        badge.appendChild(badgeIcon);
        el.appendChild(badge);

        // 左上角旋转柄:按住拖动即可绕贴纸中心旋转
        var rotateBtn = document.createElement('span');
        rotateBtn.className = 'sticker-rotate';
        rotateBtn.setAttribute('aria-hidden', 'true');
        rotateBtn.title = HW.tr('拖动旋转,双击回正');
        var rotateIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        rotateIcon.setAttribute('class', 'ic');
        var rotateUse = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        rotateUse.setAttribute('href', '#icon-refresh');
        rotateIcon.appendChild(rotateUse);
        rotateBtn.appendChild(rotateIcon);
        el.appendChild(rotateBtn);
    }
    return el;
}

function updateStickerCount() {
    var el = document.getElementById('stickerCount');
    if (!el) return;
    var count = draftStickers.length;
    el.textContent = count + '/' + STICKER_MAX;
    el.classList.toggle('is-full', count >= STICKER_MAX);
    // 没有贴纸时,清空滑块置灰且不响应拖动
    var slide = document.getElementById('stickerClearSlide');
    if (slide) {
        slide.classList.toggle('is-empty', count === 0);
        slide.setAttribute('aria-disabled', count === 0 ? 'true' : 'false');
    }
}

function renderStickers() {
    var items = document.getElementById('stickerItems');
    if (!items) return;
    var list = stickerMode ? draftStickers : savedStickers;
    items.innerHTML = '';
    list.forEach(function (item, index) {
        items.appendChild(createStickerEl(item, index, stickerMode));
    });
    updateStickerCount();
}

function placeStickerAt(clientX, clientY) {
    if (draftStickers.length >= STICKER_MAX) {
        HW.view.showToast(HW.trf('最多只能张贴 {n} 张贴纸', { n: STICKER_MAX }), 'error', 2200);
        return;
    }
    var layer = document.getElementById('stickerLayer');
    if (!layer) return;
    var rect = layer.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // 按当前档位的像素尺寸换算边缘留白,避免贴纸在画布边缘被裁掉一半;
    // 额外留 14px 给左上角旋转柄,防止贴边时手柄被画布裁掉
    var sizePx = { s: 64, m: 100, l: 148 }[stickerSelectedSize] || 100;
    var handlePad = 14;
    var halfX = ((sizePx / 2 + handlePad) / rect.width) * 100;
    var halfY = ((sizePx / 2 + handlePad) / rect.height) * 100;
    var x = stickerClamp(((clientX - rect.left) / rect.width) * 100, halfX, 100 - halfX);
    var y = stickerClamp(((clientY - rect.top) / rect.height) * 100, halfY, 100 - halfY);

    draftStickers.push({
        src: stickerSelectedSrc,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        size: stickerSelectedSize,
        rotate: 0
    });
    renderStickers();
    var items = document.getElementById('stickerItems');
    var newest = items && items.lastElementChild;
    if (newest) newest.classList.add('is-new');
}

function enterStickerMode() {
    if (stickerMode) return;
    var bar = document.getElementById('stickerBar');
    if (!bar) return;
    stickerMode = true;
    // 编辑副本:取消时直接丢弃,不会污染已保存的贴纸
    draftStickers = savedStickers.map(function (item) {
        return { src: item.src, x: item.x, y: item.y, size: item.size, rotate: item.rotate || 0 };
    });
    document.body.classList.add('sticker-mode');
    bar.hidden = false;
    // 收起桌面端浮层菜单,避免它压在贴纸画布上方
    var tools = document.getElementById('sidebarTools');
    if (tools) tools.classList.remove('expanded');
    // 手机端若抽屉还开着(例如从其他入口进入),复用汉堡按钮的收起逻辑
    var sidebar = document.querySelector('.app-sidebar');
    if (sidebar && sidebar.classList.contains('open')) {
        var menuToggle = document.getElementById('menuToggleBtn');
        if (menuToggle) menuToggle.click();
    }
    HW.slideconfirm.resetClearSlide();
    renderStickers();
}

function exitStickerMode(save) {
    if (!stickerMode) return;
    if (save) {
        savedStickers = draftStickers.slice();
        persistStickers(savedStickers);
        HW.view.showToast(HW.tr('贴纸已保存'), 'success', 2200);
    }
    stickerMode = false;
    draftStickers = [];
    document.body.classList.remove('sticker-mode');
    var bar = document.getElementById('stickerBar');
    if (bar) bar.hidden = true;
    HW.slideconfirm.resetClearSlide();
    renderStickers();
}

function setupStickers() {
    var openBtn = document.getElementById('openStickerBtn');
    var layer = document.getElementById('stickerLayer');
    var bar = document.getElementById('stickerBar');
    if (!openBtn || !layer || !bar) return;

    openBtn.addEventListener('click', enterStickerMode);

    var sizeGroup = document.getElementById('stickerSizeGroup');
    if (sizeGroup) {
        sizeGroup.addEventListener('click', function (e) {
            var btn = e.target.closest('.sticker-size-btn');
            if (!btn) return;
            stickerSelectedSize = btn.getAttribute('data-size') || 'm';
            sizeGroup.querySelectorAll('.sticker-size-btn').forEach(function (el) {
                el.classList.toggle('active', el === btn);
            });
        });
    }

    // ── 贴纸旋转:按住左上角旋转柄,绕贴纸中心拖动 ──
    var rotateDrag = null;
    var rotateEndedAt = 0;
    // 贴纸本体拖动:移动超过阈值才算拖动,轻点仍然执行移除
    var moveDrag = null;
    var moveEndedAt = 0;
    var lastMovedEl = null;
    var MOVE_THRESHOLD = 5;

    layer.addEventListener('pointerdown', function (e) {
        if (!stickerMode) return;
        var handle = e.target.closest('.sticker-rotate');
        if (!handle) return;
        var stickerEl = handle.closest('.sticker');
        if (!stickerEl) return;
        var index = parseInt(stickerEl.getAttribute('data-index'), 10);
        if (isNaN(index) || !draftStickers[index]) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        var rect = stickerEl.getBoundingClientRect();
        // 旋转中心是贴纸中心;贴纸用 translate(-50%,-50%) 定位,
        // 旋转时中心点不变,所以拖动全程都用这个坐标计算角度
        var cx = rect.left + rect.width / 2;
        var cy = rect.top + rect.height / 2;
        rotateDrag = {
            id: e.pointerId,
            handle: handle,
            el: stickerEl,
            index: index,
            cx: cx,
            cy: cy,
            startRotate: draftStickers[index].rotate || 0,
            startAngle: Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI
        };
        handle.classList.add('is-dragging');
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    });

    layer.addEventListener('pointermove', function (e) {
        if (!rotateDrag || e.pointerId !== rotateDrag.id) return;
        var drag = rotateDrag;
        var angle = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) * 180 / Math.PI;
        // 拖动中保留连续角度,越过 ±180° 时图像不会翻转跳动
        var raw = drag.startRotate + (angle - drag.startAngle);
        drag.el.style.setProperty('--sticker-rotate', raw.toFixed(1) + 'deg');
        var item = draftStickers[drag.index];
        if (item) item.rotate = raw;
    });

    layer.addEventListener('pointerup', function (e) {
        if (!rotateDrag || e.pointerId !== rotateDrag.id) return;
        var drag = rotateDrag;
        rotateDrag = null;
        rotateEndedAt = Date.now();
        drag.handle.classList.remove('is-dragging');
        try { drag.handle.releasePointerCapture(e.pointerId); } catch (err) {}
        var item = draftStickers[drag.index];
        if (item) {
            // 松手时规范角度并吸附回正,存进草稿等保存
            var deg = stickerNormalizeAngle(item.rotate, true);
            item.rotate = deg;
            drag.el.style.setProperty('--sticker-rotate', deg + 'deg');
        }
    });

    layer.addEventListener('pointercancel', function (e) {
        if (!rotateDrag || e.pointerId !== rotateDrag.id) return;
        var drag = rotateDrag;
        rotateDrag = null;
        rotateEndedAt = Date.now();
        drag.handle.classList.remove('is-dragging');
        var item = draftStickers[drag.index];
        if (item) {
            var deg = stickerNormalizeAngle(item.rotate, true);
            item.rotate = deg;
            drag.el.style.setProperty('--sticker-rotate', deg + 'deg');
        }
    });

    // ── 贴纸拖动:按住贴纸本体,移动超过阈值后自由拖动 ──
    // 只拖动指针,不重新渲染列表,避免拖动中途元素被重建丢失指针捕获。
    layer.addEventListener('pointerdown', function (e) {
        if (!stickerMode) return;
        // 旋转柄/移除点保留各自的操作,不作为拖动起点
        if (e.target.closest('.sticker-rotate') || e.target.closest('.sticker-remove')) return;
        var stickerEl = e.target.closest('.sticker');
        if (!stickerEl) return;
        var index = parseInt(stickerEl.getAttribute('data-index'), 10);
        var item = draftStickers[index];
        if (!item) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        var layerRect = layer.getBoundingClientRect();
        if (!layerRect.width || !layerRect.height) return;
        var rect = stickerEl.getBoundingClientRect();
        // 与张贴时一致:按贴纸半径 + 旋转柄预留边距做边界限制
        var handlePad = 14;
        moveDrag = {
            id: e.pointerId,
            el: stickerEl,
            index: index,
            startX: e.clientX,
            startY: e.clientY,
            originX: item.x,
            originY: item.y,
            moved: false,
            layerW: layerRect.width,
            layerH: layerRect.height,
            halfX: ((rect.width / 2 + handlePad) / layerRect.width) * 100,
            halfY: ((rect.height / 2 + handlePad) / layerRect.height) * 100
        };
        try { stickerEl.setPointerCapture(e.pointerId); } catch (err) {}
    });

    layer.addEventListener('pointermove', function (e) {
        if (!moveDrag || e.pointerId !== moveDrag.id) return;
        var drag = moveDrag;
        var dx = e.clientX - drag.startX;
        var dy = e.clientY - drag.startY;
        if (!drag.moved && Math.abs(dx) < MOVE_THRESHOLD && Math.abs(dy) < MOVE_THRESHOLD) return;
        if (!drag.moved) {
            drag.moved = true;
            drag.el.classList.add('is-dragging');
            e.preventDefault();
        }
        var item = draftStickers[drag.index];
        if (!item) return;
        var x = stickerClamp(drag.originX + (dx / drag.layerW) * 100, drag.halfX, 100 - drag.halfX);
        var y = stickerClamp(drag.originY + (dy / drag.layerH) * 100, drag.halfY, 100 - drag.halfY);
        item.x = Math.round(x * 100) / 100;
        item.y = Math.round(y * 100) / 100;
        drag.el.style.left = item.x + '%';
        drag.el.style.top = item.y + '%';
    });

    function endStickerMove(e, cancelled) {
        if (!moveDrag || e.pointerId !== moveDrag.id) return;
        var drag = moveDrag;
        moveDrag = null;
        drag.el.classList.remove('is-dragging');
        try { drag.el.releasePointerCapture(e.pointerId); } catch (err) {}
        var item = draftStickers[drag.index];
        if (cancelled && item) {
            // 被系统手势打断时回到原位,避免贴纸停在半路
            item.x = drag.originX;
            item.y = drag.originY;
            drag.el.style.left = item.x + '%';
            drag.el.style.top = item.y + '%';
        }
        if (drag.moved && !cancelled) {
            // 拖动结束后浏览器仍会补发 click,记录来源以便拦截这次误删
            moveEndedAt = Date.now();
            lastMovedEl = drag.el;
        }
    }

    layer.addEventListener('pointerup', function (e) { endStickerMove(e, false); });
    layer.addEventListener('pointercancel', function (e) { endStickerMove(e, true); });

    // 双击旋转柄把贴纸摆正
    layer.addEventListener('dblclick', function (e) {
        if (!stickerMode) return;
        var handle = e.target.closest('.sticker-rotate');
        if (!handle) return;
        var stickerEl = handle.closest('.sticker');
        if (!stickerEl) return;
        var index = parseInt(stickerEl.getAttribute('data-index'), 10);
        var item = draftStickers[index];
        if (!item) return;
        e.preventDefault();
        e.stopPropagation();
        item.rotate = 0;
        stickerEl.style.setProperty('--sticker-rotate', '0deg');
    });

    // 点击主区域张贴;点到已贴的贴纸则把它移除
    layer.addEventListener('click', function (e) {
        if (!stickerMode) return;
        // 旋转柄上的点击/拖动结束不触发移除
        if (e.target.closest('.sticker-rotate')) return;
        if (Date.now() - rotateEndedAt < 300) return;
        var stickerEl = e.target.closest('.sticker');
        // 刚拖动过的贴纸,浏览器补发的这次 click 不应当作“点击移除”
        if (stickerEl && stickerEl === lastMovedEl && Date.now() - moveEndedAt < 300) return;
        if (stickerEl) {
            var index = parseInt(stickerEl.getAttribute('data-index'), 10);
            if (!isNaN(index) && draftStickers[index]) {
                draftStickers.splice(index, 1);
                renderStickers();
            }
            return;
        }
        placeStickerAt(e.clientX, e.clientY);
    });

    // ── 滑动清空:拖住滑块向右滑到底,清空草稿里的全部贴纸 ──
    var slide = document.getElementById('stickerClearSlide');
    var thumb = document.getElementById('stickerClearThumb');
    var fill = document.getElementById('stickerClearFill');
    if (slide && thumb) {
        var drag = null;

        function maxTravel() {
            return Math.max(0, slide.clientWidth - thumb.offsetWidth - 6);
        }
        function setOffset(px) {
            var max = maxTravel();
            var value = stickerClamp(px, 0, max);
            thumb.style.transform = 'translateX(' + value + 'px)';
            if (fill) fill.style.width = (value + thumb.offsetWidth + 6) + 'px';
            // 进度用于让轨道中间的提示文字随滑动淡出
            slide.style.setProperty('--sticker-slide-progress', max ? (value / max).toFixed(3) : '0');
            return value;
        }
        // 滑到底的完成反馈:先让滑块走到尽头,再清空并复位
        function triggerClear() {
            if (!stickerMode) { HW.slideconfirm.resetClearSlide(); return; }
            slide.classList.remove('is-dragging');
            setOffset(maxTravel());
            setTimeout(function () {
                if (!stickerMode) { HW.slideconfirm.resetClearSlide(); return; }
                if (draftStickers.length) {
                    draftStickers = [];
                    renderStickers();
                    HW.view.showToast(HW.tr('已清空全部贴纸,点保存生效'), 'success', 2400);
                }
                HW.slideconfirm.resetClearSlide();
            }, 180);
        }

        slide.addEventListener('pointerdown', function (e) {
            if (!stickerMode || !draftStickers.length) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            drag = { id: e.pointerId, startX: e.clientX, moved: 0, max: maxTravel() };
            slide.classList.add('is-dragging');
            try { slide.setPointerCapture(e.pointerId); } catch (err) {}
        });
        slide.addEventListener('pointermove', function (e) {
            if (!drag || e.pointerId !== drag.id) return;
            drag.moved = setOffset(e.clientX - drag.startX);
        });
        slide.addEventListener('pointerup', function (e) {
            if (!drag || e.pointerId !== drag.id) return;
            // 滑过 90% 行程才算确认,避免误触清空
            var confirmed = drag.max > 0 && drag.moved >= drag.max * 0.9;
            try { slide.releasePointerCapture(e.pointerId); } catch (err) {}
            drag = null;
            if (confirmed) triggerClear();
            else HW.slideconfirm.resetClearSlide();
        });
        slide.addEventListener('pointercancel', function (e) {
            if (!drag || e.pointerId !== drag.id) return;
            drag = null;
            HW.slideconfirm.resetClearSlide();
        });
        // 键盘等价操作:回车/空格直接完成清空
        slide.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if (!stickerMode || !draftStickers.length) return;
            triggerClear();
        });
    }

    document.getElementById('stickerSaveBtn').addEventListener('click', function () { exitStickerMode(true); });
    document.getElementById('stickerCancelBtn').addEventListener('click', function () { exitStickerMode(false); });

    // Esc 等同「取消」:放弃本次张贴,恢复保存前的状态
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && stickerMode) exitStickerMode(false);
    });

    // 先用内置资源渲染,再异步换成服务器目录里的完整清单
    renderStickerPicker();
    loadStickerAssets().then(function (list) {
        stickerAssets = list;
        renderStickerPicker();
    });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.stickers, {
        STICKER_KEY: STICKER_KEY,
        STICKER_MAX: STICKER_MAX,
        STICKER_FALLBACK: STICKER_FALLBACK,
        stickerAssets: stickerAssets,
        stickerSelectedSrc: stickerSelectedSrc,
        stickerSelectedSize: stickerSelectedSize,
        stickerMode: stickerMode,
        savedStickers: savedStickers,
        draftStickers: draftStickers,
        stickerClamp: stickerClamp,
        stickerNormalizeAngle: stickerNormalizeAngle,
        loadSavedStickers: loadSavedStickers,
        persistStickers: persistStickers,
        loadStickerAssets: loadStickerAssets,
        renderStickerPicker: renderStickerPicker,
        createStickerEl: createStickerEl,
        updateStickerCount: updateStickerCount,
        renderStickers: renderStickers,
        placeStickerAt: placeStickerAt,
        enterStickerMode: enterStickerMode,
        exitStickerMode: exitStickerMode,
        setupStickers: setupStickers
    });

})(HW);
