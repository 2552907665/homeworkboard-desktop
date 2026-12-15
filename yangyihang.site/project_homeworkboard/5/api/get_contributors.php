<?php
// 读取贡献榜与服务器续费进度(无需鉴权,前端轮询用)
// 数据源仍是 contributors.json(后台 set_contributors.php 写入),
// 这里只是把它包成 PHP 接口并禁掉缓存,便于前端轮询拿到最新值。
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Cache-Control: no-cache, no-store, must-revalidate');

$path = __DIR__ . '/../contributors.json';

try {
    if (!is_file($path)) {
        echo json_encode(['success' => true, 'goal' => 0, 'raised' => null, 'contributors' => []], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $raw = @file_get_contents($path);
    if ($raw === false) throw new RuntimeException('无法读取贡献榜文件');
    $data = json_decode($raw, true);
    if (!is_array($data)) $data = [];

    $contributors = [];
    if (isset($data['contributors']) && is_array($data['contributors'])) {
        foreach ($data['contributors'] as $row) {
            if (!is_array($row) || !isset($row['name']) || trim((string)$row['name']) === '') continue;
            $contributors[] = [
                'name' => (string)$row['name'],
                'score' => isset($row['score']) && is_numeric($row['score']) ? (float)$row['score'] : 0,
            ];
        }
    }

    echo json_encode([
        'success' => true,
        'goal' => isset($data['goal']) && is_numeric($data['goal']) ? (float)$data['goal'] : 0,
        'raised' => (isset($data['raised']) && is_numeric($data['raised'])) ? (float)$data['raised'] : null,
        'contributors' => $contributors,
    ], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    error_log('get_contributors error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试'], JSON_UNESCAPED_UNICODE);
}
