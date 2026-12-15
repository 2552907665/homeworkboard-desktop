/* ==========================================================================
   管理员密码
   -----
   进入后台 / 恢复 / 永久删除前弹出密码框,校验通过才执行回调。

   对外暴露:HW.authmodal.*
   ========================================================================== */
(function (HW) {
    'use strict';

    HW.authmodal = HW.authmodal || {};

// ═══ 管理员密码验证（滑动清空/恢复/永久删除/进入管理后台前必须通过） ═══
let authPendingCallback = null;   // 当前等待密码的回调(password 或 null=取消)

function requestAdminPassword(description) {
    return new Promise(function(resolve) {
        document.getElementById('authModalDesc').textContent = description;
        document.getElementById('authPasswordInput').value = '';
        document.getElementById('authModal').classList.add('show');
        authPendingCallback = resolve;
        document.getElementById('authPasswordInput').focus();
    });
}

function resolveAdminPassword(password) {
    document.getElementById('authModal').classList.remove('show');
    if (authPendingCallback) {
        var cb = authPendingCallback;
        authPendingCallback = null;
        cb(password);
    }
}

// 包装「需要管理员密码的操作」:密码错误(401)时自动重新弹框
function withAdminPassword(description, action) {
    var prompt = function() {
        requestAdminPassword(description).then(function(password) {
            if (password === null) return;  // 用户取消
            action(password, prompt);       // action 遇到 401 调用 retry() 重新弹框
        });
    };
    prompt();
}

function setupAuthModal() {
    document.getElementById('authConfirmBtn').addEventListener('click', function() {
        resolveAdminPassword(document.getElementById('authPasswordInput').value.trim());
    });
    document.getElementById('authPasswordInput').addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            resolveAdminPassword(e.target.value.trim());
        }
    });
    document.getElementById('authCancelBtn').addEventListener('click', function() { resolveAdminPassword(null); });
    document.getElementById('closeAuthBtn').addEventListener('click', function() { resolveAdminPassword(null); });
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && document.getElementById('authModal').classList.contains('show')) {
            resolveAdminPassword(null);
        }
    });
}

    // ── 导出到命名空间 ──
    Object.assign(HW.authmodal, {
        authPendingCallback: authPendingCallback,
        requestAdminPassword: requestAdminPassword,
        resolveAdminPassword: resolveAdminPassword,
        withAdminPassword: withAdminPassword,
        setupAuthModal: setupAuthModal
    });

})(HW);
