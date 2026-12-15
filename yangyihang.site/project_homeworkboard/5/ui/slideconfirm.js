/* ==========================================================================
   滑动确认
   ----
   清空作业等敏感操作的「拖动滑块确认」控件。

   对外暴露:HW.slideconfirm.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.slideconfirm = HW.slideconfirm || {};

// ═══ Slide to Confirm ═══
function setupSlideConfirm(container, onConfirm) {
    const thumb = container.querySelector('.slide-thumb');
    const fill = container.querySelector('.slide-fill');
    const hint = container.querySelector('.slide-hint');
    const done = container.querySelector('.slide-done');
    const icon = thumb.querySelector('.ic use');

    let isDragging = false;
    let startX = 0;
    let thumbStartOffset = 0;
    let maxTravel = 0;
    let confirmed = false;

    function updateMaxTravel() {
        maxTravel = container.clientWidth - thumb.clientWidth - 6;
    }

    function setProgress(fraction) {
        const clamped = Math.max(0, Math.min(1, fraction));
        thumb.style.transform = 'translateX(' + (clamped * maxTravel) + 'px)';
        fill.style.width = (clamped * 100) + '%';
        hint.style.opacity = Math.max(0, 1 - clamped * 2);
        done.style.opacity = Math.max(0, clamped * 2 - 1);
    }

    function animateToStart() {
        thumb.style.transition = 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)';
        fill.style.transition = 'width 0.4s cubic-bezier(0.16, 1, 0.3, 1)';
        setProgress(0);
        if (icon) icon.setAttribute('href', '#icon-delete');
    }

    function animateToEnd() {
        confirmed = true;
        thumb.style.transition = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
        fill.style.transition = 'width 0.3s cubic-bezier(0.16, 1, 0.3, 1)';
        setProgress(1);
        if (icon) icon.setAttribute('href', '#icon-check');
        thumb.style.cursor = 'default';
        setTimeout(function() {
            onConfirm();
            setTimeout(function() {
                confirmed = false;
                thumb.style.cursor = 'grab';
                animateToStart();
            }, 600);
        }, 350);
    }

    function handleStart(e) {
        if (confirmed) return;
        isDragging = true;
        updateMaxTravel();
        thumb.style.transition = 'none';
        fill.style.transition = 'none';
        var point = e.touches ? e.touches[0] : e;
        startX = point.clientX;
        var cs = getComputedStyle(thumb);
        var m = new DOMMatrixReadOnly(cs.transform);
        thumbStartOffset = m.m41;
        thumb.style.cursor = 'grabbing';
        document.addEventListener('mousemove', handleMove);
        document.addEventListener('touchmove', handleMove, { passive: false });
        document.addEventListener('mouseup', handleEnd);
        document.addEventListener('touchend', handleEnd);
    }

    function handleMove(e) {
        if (!isDragging) return;
        e.preventDefault();
        var point = e.touches ? e.touches[0] : e;
        var dx = point.clientX - startX;
        var newOffset = Math.max(0, Math.min(maxTravel, thumbStartOffset + dx));
        var fraction = maxTravel > 0 ? newOffset / maxTravel : 0;
        setProgress(fraction);
        if (fraction >= 0.85) { handleEnd(); }
    }

    function handleEnd() {
        if (!isDragging) return;
        isDragging = false;
        document.removeEventListener('mousemove', handleMove);
        document.removeEventListener('touchmove', handleMove);
        document.removeEventListener('mouseup', handleEnd);
        document.removeEventListener('touchend', handleEnd);
        thumb.style.cursor = confirmed ? 'default' : 'grab';

        var cs = getComputedStyle(thumb);
        var m = new DOMMatrixReadOnly(cs.transform);
        var currentOffset = m.m41;
        var fraction = maxTravel > 0 ? currentOffset / maxTravel : 0;

        if (fraction >= 0.85) {
            animateToEnd();
        } else {
            animateToStart();
        }
    }

    thumb.addEventListener('mousedown', handleStart);
    thumb.addEventListener('touchstart', handleStart, { passive: false });

    updateMaxTravel();
    window.addEventListener('resize', updateMaxTravel);

    return {
        reset: function() {
            confirmed = false;
            thumb.style.cursor = 'grab';
            if (icon) icon.setAttribute('href', '#icon-delete');
            animateToStart();
        }
    };
}

// 把清空滑块复位到起点(进入/退出模式或取消拖动时调用)
function resetClearSlide() {
    var slide = document.getElementById('stickerClearSlide');
    var thumb = document.getElementById('stickerClearThumb');
    var fill = document.getElementById('stickerClearFill');
    if (slide) {
        slide.classList.remove('is-dragging');
        slide.style.removeProperty('--sticker-slide-progress');
    }
    if (thumb) thumb.style.transform = '';
    if (fill) fill.style.width = '';
}

    // ── 导出到命名空间 ──
    Object.assign(HW.slideconfirm, {
        setupSlideConfirm: setupSlideConfirm,
        resetClearSlide: resetClearSlide
    });

})(HW);
