<?php
/**
 * 管理员密码校验（共享工具）
 * 后台写接口（通知、清空通知、横幅）都必须在服务端校验密码，
 * 不能只依赖前端密码门，否则直接调用接口即可绕过。
 */

// 返回：null=校验通过；'missing'=缺少 secret.php；'wrong'=密码错误
function verify_admin_pass(array $input) {
    $secretFile = __DIR__ . '/../../../secret.php';
    if (!file_exists($secretFile)) return 'missing';

    $secret = require $secretFile;
    $stored = isset($secret['admin_pass']) ? (string)$secret['admin_pass'] : '';
    $given  = isset($input['password']) ? (string)$input['password'] : '';

    // hash_equals 为常量时间比较，避免逐字符比较带来的时序侧信道
    return ($stored !== '' && hash_equals($stored, $given)) ? null : 'wrong';
}

// 要求管理员密码；不通过时直接输出 JSON 并结束请求
function require_admin_auth(array $input) {
    $err = verify_admin_pass($input);
    if ($err === null) return;

    $isMissing = ($err === 'missing');
    http_response_code($isMissing ? 500 : 401);
    echo json_encode([
        'success' => false,
        'code'    => $isMissing ? 500 : 401,
        'message' => $isMissing ? '服务器配置缺失：未找到 secret.php' : '管理员密码错误'
    ]);
    exit;
}
