<?php
// 回收站接口(PostgreSQL 版)
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST');
header('Access-Control-Allow-Headers: Content-Type');

require __DIR__ . '/../../../db.php';

// 处理 CORS 预检请求
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$action = isset($_GET['action']) ? $_GET['action'] : '';
$currentDate = date('Y-m-d');

// 判断作业数组是否有实质内容
function hw_has_content(array $homework) {
    foreach ($homework as $item) {
        if (trim((string)($item['content'] ?? '')) !== '') return true;
    }
    return false;
}

// 追加一条不可变修订记录。
// 用 SAVEPOINT 隔离:修订表尚未创建时只跳过记录,不影响清空 / 恢复主流程
function add_revision(PDO $pdo, $date, $version, $homeworkJson, $source) {
    try {
        $pdo->exec('SAVEPOINT revision_insert');
        $stmt = $pdo->prepare('INSERT INTO homework_revisions (homework_date, version, homework, source) VALUES (?, ?, ?::jsonb, ?)');
        $stmt->execute([$date, $version, $homeworkJson, $source]);
    } catch (PDOException $e) {
        $pdo->exec('ROLLBACK TO SAVEPOINT revision_insert');
        error_log('revision insert skipped: ' . $e->getMessage());
    }
}

// 校验管理员密码(清空/恢复/永久删除等敏感操作必须通过)
// 返回:null=通过;'missing'=secret.php 缺失;'wrong'=密码错误
function verify_admin_pass(array $input) {
    $secretFile = __DIR__ . '/../../../secret.php';
    if (!file_exists($secretFile)) return 'missing';
    $secret = require $secretFile;
    $stored = isset($secret['admin_pass']) ? (string)$secret['admin_pass'] : '';
    $given = isset($input['password']) ? (string)$input['password'] : '';
    // hash_equals 常量时间比较,避免时序侧信道
    return ($stored !== '' && hash_equals($stored, $given)) ? null : 'wrong';
}

// ── 列出回收站所有记录 ──
if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'list') {
    try {
        $rows = $pdo->query('SELECT id, trashed_at, original_date, homework FROM homework_trash ORDER BY id DESC')->fetchAll();
        $items = [];
        foreach ($rows as $row) {
            $items[] = [
                'id' => (string)$row['id'],
                'trashed_at' => $row['trashed_at'],
                'original_date' => $row['original_date'],
                'homework' => json_decode($row['homework'], true) ?: []
            ];
        }
        echo json_encode(['success' => true, 'items' => $items]);
    } catch (PDOException $e) {
        error_log('trash list error: ' . $e->getMessage());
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

// ── 移入回收站并清空当日 ──
if ($action === 'trash') {
    // 清空作业无需管理员密码(滑动确认即可),回收站快照仍在服务端锁内生成防篡改
    $clientVersion = intval($input['version'] ?? 0);

    try {
        $pdo->beginTransaction();

        $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ? FOR UPDATE');
        $stmt->execute([$currentDate]);
        $row = $stmt->fetch();

        // 当日无记录:没有可清空的内容,不生成空快照
        if (!$row) {
            $pdo->rollBack();
            echo json_encode(['success' => true, 'message' => '当日无内容，无需清空', 'new_version' => 0]);
            exit;
        }

        $serverVersion = intval($row['version']);
        $serverHomework = json_decode($row['homework'], true) ?: [];

        // 版本冲突检测
        if ($clientVersion !== $serverVersion) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode([
                'success' => false,
                'code' => 409,
                'message' => '数据冲突，请刷新后重试',
                'latest_version' => $serverVersion,
                'latest_data' => $serverHomework
            ]);
            exit;
        }

        // 无实质内容时不建快照,直接返回
        if (!hw_has_content($serverHomework)) {
            $pdo->rollBack();
            echo json_encode(['success' => true, 'message' => '当日无内容，无需清空', 'new_version' => $serverVersion]);
            exit;
        }

        // 锁内以服务端数据生成快照(不信任客户端),保证可正确恢复
        $snapshotJson = json_encode($serverHomework, JSON_UNESCAPED_UNICODE);
        $stmt = $pdo->prepare('INSERT INTO homework_trash (trashed_at, original_date, homework) VALUES (?, ?, ?::jsonb)');
        $stmt->execute([date('Y-m-d H:i:s'), $currentDate, $snapshotJson]);

        $newVersion = $serverVersion + 1;
        $stmt = $pdo->prepare('UPDATE homework_days SET version = ?, homework = ?::jsonb, has_content = ?::boolean, updated_at = now() WHERE homework_date = ?');
        $stmt->execute([$newVersion, '[]', 'false', $currentDate]);

        // 修订记录里记的是清空后的状态;清空前的完整内容已在回收站快照中
        add_revision($pdo, $currentDate, $newVersion, '[]', 'trash');

        $pdo->commit();
        echo json_encode(['success' => true, 'message' => '已清空并移入回收站', 'new_version' => $newVersion]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('trash action error: ' . $e->getMessage());
        echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
    }
    exit;
}

// ── 从回收站恢复(带乐观并发校验,避免静默覆盖清空后的新改动) ──
if ($action === 'restore') {
    // 管理员密码校验
    $authErr = verify_admin_pass($input);
    if ($authErr !== null) {
        $isMissing = ($authErr === 'missing');
        http_response_code($isMissing ? 500 : 401);
        echo json_encode(['success' => false, 'code' => ($isMissing ? 500 : 401), 'message' => $isMissing ? '服务器配置缺失：未找到 secret.php' : '管理员密码错误']);
        exit;
    }

    $trashId = intval($input['id'] ?? 0);
    $clientVersion = isset($input['version']) ? intval($input['version']) : -1;
    if (!$trashId) {
        echo json_encode(['success' => false, 'message' => '缺少回收站记录ID']);
        exit;
    }

    try {
        $stmt = $pdo->prepare('SELECT homework FROM homework_trash WHERE id = ?');
        $stmt->execute([$trashId]);
        $trash = $stmt->fetch();
        if (!$trash) {
            echo json_encode(['success' => false, 'message' => '回收站记录不存在']);
            exit;
        }

        $restored = json_decode($trash['homework'], true) ?: [];
        $restoredJson = json_encode($restored, JSON_UNESCAPED_UNICODE);
        $has = hw_has_content($restored);

        $pdo->beginTransaction();

        $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ? FOR UPDATE');
        $stmt->execute([$currentDate]);
        $row = $stmt->fetch();
        $serverVersion = $row ? intval($row['version']) : 0;

        // 版本校验:恢复会覆盖今日作业,清空后的新修改必须被保护
        if ($clientVersion !== $serverVersion) {
            $pdo->rollBack();
            http_response_code(409);
            echo json_encode([
                'success' => false,
                'code' => 409,
                'message' => '数据冲突，请刷新后重试',
                'latest_version' => $serverVersion,
                'latest_data' => $row ? (json_decode($row['homework'], true) ?: []) : []
            ]);
            exit;
        }

        $newVersion = $serverVersion + 1;

        if ($row) {
            $stmt = $pdo->prepare('UPDATE homework_days SET version = ?, homework = ?::jsonb, has_content = ?::boolean, updated_at = now() WHERE homework_date = ?');
            $stmt->execute([$newVersion, $restoredJson, $has ? 'true' : 'false', $currentDate]);
        } else {
            // 并发首存防护:与 handle_homework 一致,插入冲突转为 409
            $stmt = $pdo->prepare('INSERT INTO homework_days (homework_date, version, homework, has_content) VALUES (?, ?, ?::jsonb, ?::boolean) ON CONFLICT (homework_date) DO NOTHING');
            $stmt->execute([$currentDate, $newVersion, $restoredJson, $has ? 'true' : 'false']);
            if ($stmt->rowCount() === 0) {
                $pdo->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'code' => 409,
                    'message' => '数据冲突，请刷新后重试',
                    'latest_version' => 0,
                    'latest_data' => []
                ]);
                exit;
            }
        }

        // 恢复同样留下修订记录,时间线上能看出「回收站恢复」这一步
        add_revision($pdo, $currentDate, $newVersion, $restoredJson, 'restore');

        // 从回收站移除
        $stmt = $pdo->prepare('DELETE FROM homework_trash WHERE id = ?');
        $stmt->execute([$trashId]);

        $pdo->commit();
        echo json_encode([
            'success' => true,
            'message' => '已恢复',
            'new_version' => $newVersion,
            'homework' => $restored
        ]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('trash restore error: ' . $e->getMessage());
        echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
    }
    exit;
}

// ── 永久删除回收站记录 ──
if ($action === 'delete') {
    // 管理员密码校验
    $authErr = verify_admin_pass($input);
    if ($authErr !== null) {
        $isMissing = ($authErr === 'missing');
        http_response_code($isMissing ? 500 : 401);
        echo json_encode(['success' => false, 'code' => ($isMissing ? 500 : 401), 'message' => $isMissing ? '服务器配置缺失：未找到 secret.php' : '管理员密码错误']);
        exit;
    }

    $trashId = intval($input['id'] ?? 0);
    if (!$trashId) {
        echo json_encode(['success' => false, 'message' => '缺少回收站记录ID']);
        exit;
    }

    try {
        $stmt = $pdo->prepare('DELETE FROM homework_trash WHERE id = ?');
        $stmt->execute([$trashId]);
        if ($stmt->rowCount() > 0) {
            echo json_encode(['success' => true, 'message' => '已永久删除']);
        } else {
            echo json_encode(['success' => false, 'message' => '回收站记录不存在']);
        }
    } catch (PDOException $e) {
        error_log('trash delete error: ' . $e->getMessage());
        echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
    }
    exit;
}

echo json_encode(['success' => false, 'message' => '未知操作']);
