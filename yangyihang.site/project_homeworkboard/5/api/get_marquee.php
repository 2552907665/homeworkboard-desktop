<?php
// 读取滚动横幅内容与速度(PostgreSQL 版,前端轮询用,无需鉴权)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Cache-Control: no-cache, no-store, must-revalidate');

require __DIR__ . '/../../../db.php';

try {
    // 幂等建表 + 兼容旧表补 speed 字段
    $pdo->exec("CREATE TABLE IF NOT EXISTS homework_marquee (
        id INTEGER PRIMARY KEY DEFAULT 1,
        content TEXT NOT NULL DEFAULT '',
        speed INTEGER NOT NULL DEFAULT 20,
        updated_at TIMESTAMP NOT NULL DEFAULT now()
    )");
    $pdo->exec('ALTER TABLE homework_marquee ADD COLUMN IF NOT EXISTS speed INTEGER NOT NULL DEFAULT 20');

    $stmt = $pdo->query('SELECT content, speed FROM homework_marquee WHERE id = 1');
    $row = $stmt->fetch();

    echo json_encode([
        'success' => true,
        'content' => $row ? $row['content'] : '',
        'speed' => $row ? intval($row['speed']) : 20
    ], JSON_UNESCAPED_UNICODE);
} catch (PDOException $e) {
    error_log('get_marquee error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
