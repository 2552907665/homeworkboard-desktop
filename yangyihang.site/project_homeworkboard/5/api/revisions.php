<?php
// 修订记录接口(PostgreSQL 版)
//   GET  ?date=YYYY-MM-DD       查看某天的历史版本(按版本号倒序)
//   POST ?action=revert         把今天的内容恢复到指定版本
// 每次恢复都会生成新的版本号,旧记录不会被覆盖或删除
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/../../../db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$currentDate = date('Y-m-d');

// 日期双重校验:格式 + 真实日期,防止 2026-02-30 这类值进入 SQL
function rev_valid_date($s) {
    return is_string($s)
        && preg_match('/^\d{4}-\d{2}-\d{2}$/', $s)
        && date('Y-m-d', strtotime($s)) === $s;
}

// 判断作业数组是否有实质内容(与 handle_homework / trash_handler 同一口径)
function rev_has_content(array $homework) {
    foreach ($homework as $item) {
        if (trim((string)($item['content'] ?? '')) !== '') return true;
    }
    return false;
}

// ── 侧栏修订摘要:近 7 天每日修订条数 + 最近几条记录 ──
if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($_GET['recent'] ?? '') === '1') {
    try {
        $since = date('Y-m-d', strtotime('-6 days'));

        // 每日条数:按日期聚合,缺的日期在 PHP 里补 0
        $stmt = $pdo->prepare("SELECT to_char(homework_date, 'YYYY-MM-DD') AS d, COUNT(*) AS c
                               FROM homework_revisions
                               WHERE homework_date BETWEEN ? AND ?
                               GROUP BY homework_date");
        $stmt->execute([$since, $currentDate]);
        $counts = [];
        foreach ($stmt->fetchAll() as $row) {
            $counts[$row['d']] = intval($row['c']);
        }

        $days = [];
        $total = 0;
        for ($i = 6; $i >= 0; $i--) {
            $d = date('Y-m-d', strtotime("-$i days"));
            $c = $counts[$d] ?? 0;
            $days[] = ['date' => $d, 'count' => $c];
            $total += $c;
        }

        // 最近几条修订:只取摘要字段,不带 homework 内容
        $stmt = $pdo->prepare("SELECT id, version, source,
                                      to_char(homework_date, 'YYYY-MM-DD') AS d,
                                      to_char(created_at, 'YYYY-MM-DD HH24:MI:SS') AS created_at
                               FROM homework_revisions
                               ORDER BY created_at DESC, id DESC
                               LIMIT 6");
        $stmt->execute();
        $recent = [];
        foreach ($stmt->fetchAll() as $row) {
            $recent[] = [
                'id' => intval($row['id']),
                'date' => $row['d'],
                'version' => intval($row['version']),
                'source' => $row['source'],
                'created_at' => $row['created_at']
            ];
        }

        echo json_encode([
            'success' => true,
            'days' => $days,
            'total' => $total,
            'today' => $counts[$currentDate] ?? 0,
            'recent' => $recent
        ], JSON_UNESCAPED_UNICODE);
    } catch (PDOException $e) {
        error_log('revisions recent error: ' . $e->getMessage());
        echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
    }
    exit;
}

// ── 查看修订列表 ──
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $date = $_GET['date'] ?? '';
    if (!rev_valid_date($date)) {
        echo json_encode(['success' => false, 'message' => '日期格式错误']);
        exit;
    }

    try {
        // 单日修订量不会很大;加 100 条上限防止异常数据把接口撑爆
        $stmt = $pdo->prepare("SELECT id, version, source, to_char(created_at, 'YYYY-MM-DD HH24:MI:SS') AS created_at, homework
                               FROM homework_revisions
                               WHERE homework_date = ?
                               ORDER BY version DESC
                               LIMIT 100");
        $stmt->execute([$date]);

        $revisions = [];
        foreach ($stmt->fetchAll() as $row) {
            $revisions[] = [
                'id' => intval($row['id']),
                'version' => intval($row['version']),
                'source' => $row['source'],
                'created_at' => $row['created_at'],
                'homework' => json_decode($row['homework'], true) ?: []
            ];
        }

        // 当前版本号:前端用来标记「当前」并把「恢复」按钮隐藏
        $stmt = $pdo->prepare('SELECT version FROM homework_days WHERE homework_date = ?');
        $stmt->execute([$date]);
        $row = $stmt->fetch();

        echo json_encode([
            'success' => true,
            'date' => $date,
            'current_version' => $row ? intval($row['version']) : 0,
            'revisions' => $revisions
        ], JSON_UNESCAPED_UNICODE);
    } catch (PDOException $e) {
        error_log('revisions list error: ' . $e->getMessage());
        echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
    }
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['success' => false, 'message' => '未知操作']);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) $input = [];

// ── 恢复到指定版本 ──
if (($_GET['action'] ?? '') === 'revert') {
    $date = $input['date'] ?? '';
    if (!rev_valid_date($date)) {
        echo json_encode(['success' => false, 'message' => '日期格式错误']);
        exit;
    }
    // 与前台规则一致:只有「今天」可以编辑,历史日期只读
    if ($date !== $currentDate) {
        http_response_code(403);
        echo json_encode(['success' => false, 'code' => 403, 'message' => '只有今天的作业可以恢复版本']);
        exit;
    }

    $revisionId = intval($input['id'] ?? 0);
    $clientVersion = isset($input['version']) ? intval($input['version']) : -1;
    if (!$revisionId) {
        echo json_encode(['success' => false, 'message' => '缺少修订记录ID']);
        exit;
    }

    try {
        $stmt = $pdo->prepare('SELECT homework FROM homework_revisions WHERE id = ? AND homework_date = ?');
        $stmt->execute([$revisionId, $date]);
        $revision = $stmt->fetch();
        if (!$revision) {
            echo json_encode(['success' => false, 'message' => '修订记录不存在']);
            exit;
        }

        $restored = json_decode($revision['homework'], true) ?: [];
        $restoredJson = json_encode($restored, JSON_UNESCAPED_UNICODE);
        $hasContent = rev_has_content($restored);

        $pdo->beginTransaction();

        // 乐观并发:客户端基于的版本必须仍是最新,否则拒绝覆盖
        $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ? FOR UPDATE');
        $stmt->execute([$date]);
        $row = $stmt->fetch();
        $serverVersion = $row ? intval($row['version']) : 0;

        if ($clientVersion !== $serverVersion) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode([
                'success' => false,
                'code' => 409,
                'message' => '数据冲突：云端已被修改，请刷新同步',
                'latest_data' => $row ? (json_decode($row['homework'], true) ?: []) : [],
                'latest_version' => $serverVersion
            ]);
            exit;
        }

        $newVersion = $serverVersion + 1;

        if ($row) {
            $stmt = $pdo->prepare('UPDATE homework_days SET version = ?, homework = ?::jsonb, has_content = ?::boolean, updated_at = now() WHERE homework_date = ?');
            $stmt->execute([$newVersion, $restoredJson, $hasContent ? 'true' : 'false', $date]);
        } else {
            // 与 handle_homework 一致:并发首存冲突时返回 409,而不是主键报错
            $stmt = $pdo->prepare('INSERT INTO homework_days (homework_date, version, homework, has_content) VALUES (?, ?, ?::jsonb, ?::boolean) ON CONFLICT (homework_date) DO NOTHING');
            $stmt->execute([$date, $newVersion, $restoredJson, $hasContent ? 'true' : 'false']);
            if ($stmt->rowCount() === 0) {
                $pdo->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'code' => 409,
                    'message' => '数据冲突：云端已被修改，请刷新同步',
                    'latest_data' => [],
                    'latest_version' => 0
                ]);
                exit;
            }
        }

        // 恢复本身也是一次新修订,历史链完整保留
        $stmt = $pdo->prepare('INSERT INTO homework_revisions (homework_date, version, homework, source) VALUES (?, ?, ?::jsonb, ?)');
        $stmt->execute([$date, $newVersion, $restoredJson, 'revert']);

        $pdo->commit();

        echo json_encode([
            'success' => true,
            'message' => '已恢复到该版本',
            'new_version' => $newVersion,
            'homework' => $restored
        ], JSON_UNESCAPED_UNICODE);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('revision revert error: ' . $e->getMessage());
        echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
    }
    exit;
}

echo json_encode(['success' => false, 'message' => '未知操作']);
