/* ==========================================================================
   回收站
   ---
   清空作业移入回收站、列出快照、恢复与永久删除,以及回收站数量徽标。

   对外暴露:HW.trash.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.trash = HW.trash || {};

// ═══ Recycle Bin ═══
function updateTrashBadge() {
    fetch('api/trash_handler.php?action=list')
        .then(function(r) { return r.json(); })
        .then(function(data) {
            var badge = document.getElementById('trashBadge');
            var count = (data.items || []).length;
            badge.textContent = count > 99 ? '99+' : count;
            if (count > 0) badge.classList.add('show');
            else badge.classList.remove('show');
        })
        .catch(function() {});
}

function loadTrashList() {
    var list = document.getElementById('trashList');
    list.innerHTML = '<li class="trash-empty-state">' + HW.tr('加载中...') + '</li>';
    fetch('api/trash_handler.php?action=list')
        .then(function(r) { return r.json(); })
        .then(function(data) {
            var items = data.items || [];
            if (items.length === 0) {
                list.innerHTML = '<li class="trash-empty-state">' + HW.tr('回收站为空') + '</li>';
                updateTrashBadge();
                return;
            }
            list.innerHTML = items.map(function(item) {
                var subjectPreview = item.homework.filter(function(hw) {
                    return (hw.content || '').trim() !== '';
                }).map(function(hw) { return HW.i18n.subject(hw.subject); }).join(HW.i18n.isEn() ? ', ' : '、') || HW.tr('无实质内容');
                return '<li class="trash-item">' +
                    '<div class="trash-item-info">' +
                        '<div class="trash-item-date">' + HW.notification.escHtml(HW.trf('{date} 的作业', { date: item.original_date })) + '</div>' +
                        '<div class="trash-item-meta">' + HW.notification.escHtml(HW.trf('清空于 {time} · 含 {subjects}', { time: item.trashed_at, subjects: subjectPreview })) + '</div>' +
                    '</div>' +
                    '<div class="trash-item-actions">' +
                        '<button class="btn-trash-restore" data-restore="' + HW.notification.escHtml(item.id) + '">' + HW.tr('恢复') + '</button>' +
                        '<button class="btn-trash-delete" data-delete="' + HW.notification.escHtml(item.id) + '">' + HW.tr('删除') + '</button>' +
                    '</div>' +
                '</li>';
            }).join('');

            // 绑定恢复按钮
            list.querySelectorAll('[data-restore]').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    handleTrashRestore(btn.getAttribute('data-restore'));
                });
            });
            // 绑定删除按钮
            list.querySelectorAll('[data-delete]').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    handleTrashDelete(btn.getAttribute('data-delete'));
                });
            });

            updateTrashBadge();
        })
        .catch(function() {
            list.innerHTML = '<li class="trash-empty-state">' + HW.tr('加载失败') + '</li>';
        });
}

function handleTrashClear() {
    // 客户端预检:当日无内容时直接提示(服务端清空前会再次校验)
    var homeworkData = Array.from(document.querySelectorAll('tbody tr')).map(function(row) {
        var cells = row.querySelectorAll('td');
        return { subject: row.getAttribute('data-subject') || cells[0].textContent.trim(), content: HW.editmodal.serializeCell(cells[1]) };
    });
    var hasContent = homeworkData.some(function(hw) { return hw.content.trim() !== ''; });
    if (!hasContent) {
        HW.view.showToast(HW.tr('当前没有需要清空的内容'), 'error', 3000);
        document.getElementById('confirmClearModal').classList.remove('show');
        return;
    }

    document.getElementById('confirmClearModal').classList.remove('show');
    HW.view.showToast(HW.tr('正在清空...'), 'saving', 0);

    // 回收站快照由服务端在锁内生成,客户端不再传 homework(防篡改);清空无需管理员密码
    fetch('api/trash_handler.php?action=trash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: HW.state.currentDataVersion })
    })
    .then(function(r) { return r.json(); })
    .then(function(result) {
        if (result.success) {
            HW.state.currentDataVersion = result.new_version;
            document.querySelectorAll('tbody tr').forEach(function(row) { var c = row.querySelectorAll('td'); if (c[1]) c[1].textContent = ''; });
            HW.countdown.applyVisualCues();
            HW.view.showToast(HW.tr('已清空并移入回收站'), 'success', 3000);
            updateTrashBadge();
        } else if (result.code === 409) {
            HW.state.currentDataVersion = result.latest_version;
            HW.data.renderTableData(result.latest_data);
            HW.view.showToast(HW.tr('检测到他人修改，已自动同步，请重新清空'), 'error', 4000);
        } else {
            HW.view.showToast(HW.tr('操作失败：') + (result.message || HW.tr('未知错误')), 'error', 3000);
        }
    })
    .catch(function() {
        HW.view.showToast(HW.tr('操作异常，请检查网络'), 'error', 3000);
    });
}

function handleTrashRestore(id) {
    if (HW.state.currentView !== 'today') return;
    HW.authmodal.withAdminPassword(HW.tr('恢复操作需要管理员密码'), function(password, retry) {
        HW.view.showToast(HW.tr('正在恢复...'), 'saving', 0);

        fetch('api/trash_handler.php?action=restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: id, version: HW.state.currentDataVersion, password: password })
        })
        .then(function(r) { return r.json(); })
        .then(function(result) {
            if (result.success) {
                HW.state.currentDataVersion = result.new_version;
                HW.data.renderTableData(result.homework);
                HW.view.showToast(HW.tr('已恢复 (HTTP)'), 'success', 2000);
                loadTrashList();
            } else if (result.code === 401) {
                HW.view.showToast(HW.tr('管理员密码错误'), 'error', 2500);
                retry();
            } else if (result.code === 409) {
                // 恢复期间今日作业已被他人修改，同步后让用户重新恢复
                HW.state.currentDataVersion = result.latest_version;
                HW.data.renderTableData(result.latest_data);
                HW.view.showToast(HW.tr('检测到他人修改，已自动同步，请重新恢复'), 'error', 4000);
                loadTrashList();
            } else {
                HW.view.showToast(HW.tr('恢复失败：') + (result.message || HW.tr('未知错误')), 'error', 3000);
            }
        })
        .catch(function() { HW.view.showToast(HW.tr('操作异常，请检查网络'), 'error', 3000); });
    });
}

function handleTrashDelete(id) {
    if (HW.state.currentView !== 'today') return;
    HW.authmodal.withAdminPassword(HW.tr('永久删除操作需要管理员密码'), function(password, retry) {
        HW.view.showToast(HW.tr('正在删除...'), 'saving', 0);

        fetch('api/trash_handler.php?action=delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: id, password: password })
        })
        .then(function(r) { return r.json(); })
        .then(function(result) {
            if (result.success) { HW.view.showToast(HW.tr('已永久删除 (HTTP)'), 'success', 2000); loadTrashList(); }
            else if (result.code === 401) { HW.view.showToast(HW.tr('管理员密码错误'), 'error', 2500); retry(); }
            else { HW.view.showToast(HW.tr('删除失败：') + (result.message || HW.tr('未知错误')), 'error', 3000); }
        })
        .catch(function() { HW.view.showToast(HW.tr('操作异常，请检查网络'), 'error', 3000); });
    });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.trash, {
        updateTrashBadge: updateTrashBadge,
        loadTrashList: loadTrashList,
        handleTrashClear: handleTrashClear,
        handleTrashRestore: handleTrashRestore,
        handleTrashDelete: handleTrashDelete
    });

})(HW);
