<?php
// 读取通知接口(PostgreSQL 版)
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Cache-Control: no-cache, no-store, must-revalidate');

require __DIR__ . '/../../../db.php';

try {
    if (isset($_GET['after'])) {
        // 增量轮询:直接按 id 下推过滤,避免 LIMIT 50 窗口截断丢通知
        $after = intval($_GET['after']);
        $stmt = $pdo->prepare('SELECT id, content, created_at FROM homework_notifications WHERE id > ? ORDER BY id ASC');
        $stmt->execute([$after]);
        $rows = $stmt->fetchAll();
    } else {
        // 全量:最近 50 条,升序返回(历史弹窗用)
        $stmt = $pdo->query('SELECT id, content, created_at FROM homework_notifications ORDER BY id DESC LIMIT 50');
        $rows = array_reverse($stmt->fetchAll());
    }

    $notifications = [];
    $latestId = 0;
    foreach ($rows as $r) {
        $notifications[] = ['id' => (int)$r['id'], 'content' => $r['content'], 'time' => $r['created_at']];
        if ((int)$r['id'] > $latestId) $latestId = (int)$r['id'];
    }

    echo json_encode([
        'success' => true,
        'notifications' => $notifications,
        'latest_id' => $latestId,
        'all' => $notifications
    ], JSON_UNESCAPED_UNICODE);
} catch (PDOException $e) {
    error_log('get_notifications error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
