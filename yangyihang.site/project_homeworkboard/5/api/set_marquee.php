<?php
// 保存滚动横幅内容与速度(PostgreSQL 版,供通知后台编辑)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/../../../db.php';
require __DIR__ . '/admin_auth.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed']);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) $input = [];

// 管理员鉴权：横幅属于后台写操作，必须服务端校验
require_admin_auth($input);

$content = isset($input['content']) ? trim((string)$input['content']) : '';
$speed = isset($input['speed']) ? intval($input['speed']) : 20;
$speed = max(5, min(60, $speed));  // 限制 5~60 秒

try {
    // 幂等建表 + 兼容旧表补 speed 字段
    $pdo->exec("CREATE TABLE IF NOT EXISTS homework_marquee (
        id INTEGER PRIMARY KEY DEFAULT 1,
        content TEXT NOT NULL DEFAULT '',
        speed INTEGER NOT NULL DEFAULT 20,
        updated_at TIMESTAMP NOT NULL DEFAULT now()
    )");
    $pdo->exec('ALTER TABLE homework_marquee ADD COLUMN IF NOT EXISTS speed INTEGER NOT NULL DEFAULT 20');

    // 单行 upsert:固定 id=1,清空内容即隐藏横幅
    $stmt = $pdo->prepare('INSERT INTO homework_marquee (id, content, speed, updated_at) VALUES (1, ?, ?, now()) ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, speed = EXCLUDED.speed, updated_at = now()');
    $stmt->execute([$content, $speed]);

    echo json_encode(['success' => true, 'content' => $content, 'speed' => $speed], JSON_UNESCAPED_UNICODE);
} catch (PDOException $e) {
    error_log('set_marquee error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
