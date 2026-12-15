<?php
// 发送通知接口(PostgreSQL 版)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/../../../db.php';
require __DIR__ . '/admin_auth.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(200); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); echo json_encode(['success' => false, 'message' => 'Method not allowed']); exit; }

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) $input = [];

// 管理员鉴权：通知属于后台写操作，必须服务端校验（前端密码门可被绕过）
require_admin_auth($input);

if (empty(trim($input['content'] ?? ''))) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => '通知内容不能为空']);
    exit;
}

$content = trim($input['content']);
$time = date('Y-m-d H:i:s');

try {
    // INSERT 与「仅保留最近 200 条」同事务,避免并发发送时短暂超限
    $pdo->beginTransaction();
    $stmt = $pdo->prepare('INSERT INTO homework_notifications (content, created_at) VALUES (?, ?) RETURNING id');
    $stmt->execute([$content, $time]);
    $id = (int)$stmt->fetchColumn();

    // 仅保留最近 200 条
    $pdo->exec('DELETE FROM homework_notifications WHERE id IN (SELECT id FROM homework_notifications ORDER BY id DESC OFFSET 200)');
    $pdo->commit();

    echo json_encode([
        'success' => true,
        'notification' => ['id' => $id, 'content' => $content, 'time' => $time]
    ], JSON_UNESCAPED_UNICODE);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('notify error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
