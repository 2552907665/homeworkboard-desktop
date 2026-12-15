<?php
// 作业保存接口(PostgreSQL 版)——乐观并发,替代原 JSON 文件存储
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/../../../db.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['success' => false, 'message' => '只支持POST请求']);
    exit;
}

$data = json_decode(file_get_contents('php://input'), true);

if (!isset($data['homework']) || !is_array($data['homework']) || !isset($data['version'])) {
    echo json_encode(['success' => false, 'message' => '数据格式错误，缺少必要字段或版本号']);
    exit;
}

$client_version = intval($data['version']);
$currentDate = date('Y-m-d');

// 规范化作业数组(仅保留 subject / content),并判断是否有实质内容
$homework = [];
$hasContent = false;
foreach ($data['homework'] as $item) {
    $subject = isset($item['subject']) ? trim((string)$item['subject']) : '';
    $content = isset($item['content']) ? trim((string)$item['content']) : '';
    $homework[] = ['subject' => $subject, 'content' => $content];
    if ($content !== '') $hasContent = true;
}

// 与原逻辑一致:空表存空数组,有内容才存完整数组
$homeworkToStore = $hasContent ? $homework : [];
$homeworkJson = json_encode($homeworkToStore, JSON_UNESCAPED_UNICODE);

try {
    $pdo->beginTransaction();

    // 行级锁读取当日记录(替代原 flock 文件锁)
    $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ? FOR UPDATE');
    $stmt->execute([$currentDate]);
    $row = $stmt->fetch();

    $server_version = $row ? intval($row['version']) : 0;

    // 并发拦截:已有记录且客户端版本落后于服务端 → 拒绝覆写
    if ($row && $client_version !== $server_version) {
        $pdo->rollBack();
        http_response_code(409);
        echo json_encode([
            'success' => false,
            'code' => 409,
            'message' => '数据冲突：云端已被修改，请刷新同步',
            'latest_data' => json_decode($row['homework'], true) ?: [],
            'latest_version' => $server_version
        ]);
        exit;
    }

    $new_version = $server_version + 1;

    if ($row) {
        $stmt = $pdo->prepare('UPDATE homework_days SET version = ?, homework = ?::jsonb, has_content = ?::boolean, updated_at = now() WHERE homework_date = ?');
        $stmt->execute([$new_version, $homeworkJson, $hasContent ? 'true' : 'false', $currentDate]);
    } else {
        // 首次保存:行不存在时 FOR UPDATE 锁不住任何东西,两个并发首存都会走到这里。
        // ON CONFLICT DO NOTHING 让后提交者插入 0 行,转为 409 冲突响应(而不是主键报错)
        $stmt = $pdo->prepare('INSERT INTO homework_days (homework_date, version, homework, has_content) VALUES (?, ?, ?::jsonb, ?::boolean) ON CONFLICT (homework_date) DO NOTHING');
        $stmt->execute([$currentDate, $new_version, $homeworkJson, $hasContent ? 'true' : 'false']);
        if ($stmt->rowCount() === 0) {
            $pdo->rollBack();
            $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ?');
            $stmt->execute([$currentDate]);
            $latest = $stmt->fetch();
            http_response_code(409);
            echo json_encode([
                'success' => false,
                'code' => 409,
                'message' => '数据冲突：云端已被修改，请刷新同步',
                'latest_data' => $latest ? (json_decode($latest['homework'], true) ?: []) : [],
                'latest_version' => $latest ? intval($latest['version']) : 0
            ]);
            exit;
        }
    }

    // 每次成功保存都追加一条不可变修订,供「修订记录」查看差异 / 恢复旧版本。
    // 用 SAVEPOINT 隔离:修订表尚未创建(还没执行 setup_db.sql)时,
    // 只跳过记录、不影响正常保存
    $source = isset($data['source']) ? (string)$data['source'] : 'save';
    if (!in_array($source, ['save', 'revert'], true)) $source = 'save';
    try {
        $pdo->exec('SAVEPOINT revision_insert');
        $stmt = $pdo->prepare('INSERT INTO homework_revisions (homework_date, version, homework, source) VALUES (?, ?, ?::jsonb, ?)');
        $stmt->execute([$currentDate, $new_version, $homeworkJson, $source]);
    } catch (PDOException $e) {
        $pdo->exec('ROLLBACK TO SAVEPOINT revision_insert');
        error_log('revision insert skipped: ' . $e->getMessage());
    }

    $pdo->commit();

    echo json_encode([
        'success' => true,
        'message' => $hasContent ? '数据保存成功' : '已清空当日作业',
        'new_version' => $new_version
    ]);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    error_log('handle_homework error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
