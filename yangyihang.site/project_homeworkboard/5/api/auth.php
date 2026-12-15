<?php
// 管理员密码校验接口(无副作用,仅验证;用于"进入管理后台"等无业务请求的入口)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed']);
    exit;
}

$secretFile = __DIR__ . '/../../../secret.php';
if (!file_exists($secretFile)) {
    http_response_code(500);
    echo json_encode(['success' => false, 'code' => 500, 'message' => '服务器配置缺失：未找到 secret.php']);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
$password = is_array($input) && isset($input['password']) ? (string)$input['password'] : '';

$secret = require $secretFile;
$stored = isset($secret['admin_pass']) ? (string)$secret['admin_pass'] : '';

// hash_equals 常量时间比较,避免时序侧信道
if ($stored !== '' && $password !== '' && hash_equals($stored, $password)) {
    echo json_encode(['success' => true]);
} else {
    http_response_code(401);
    echo json_encode(['success' => false, 'code' => 401, 'message' => '管理员密码错误']);
}
