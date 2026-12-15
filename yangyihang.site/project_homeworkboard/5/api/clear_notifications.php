<?php
// 清空全部通知接口(PostgreSQL 版)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/../../../db.php';
require __DIR__ . '/admin_auth.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); echo json_encode(['success' => false, 'message' => 'Method not allowed']); exit; }

$input = json_decode(file_get_contents('php://input'), true);

// 管理员鉴权：清空通知属于后台写操作，必须服务端校验
require_admin_auth(is_array($input) ? $input : []);

try {
    $pdo->exec('DELETE FROM homework_notifications');
    echo json_encode(['success' => true, 'message' => '已清空所有通知']);
} catch (PDOException $e) {
    error_log('clear_notifications error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
