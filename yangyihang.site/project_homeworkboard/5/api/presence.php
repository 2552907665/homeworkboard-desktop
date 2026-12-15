<?php
/**
 * 在线人数心跳接口(公开,无需管理员密码)
 *
 * 客户端每 20 秒 POST 一次随机 id;服务端刷新该 id 的 last_seen,
 * 再统计「在线窗口」内仍存活的行数返回。关闭页面时用 sendBeacon 发送 leave=1,
 * 把 last_seen 推到窗口之外,使其立即不计入;同浏览器其他标签页会在下次心跳时恢复。
 *
 * 不存储姓名 / IP,id 由浏览器本地随机生成,仅用于去重计数。
 */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

define('PRESENCE_WINDOW_SECONDS', 150);   // 在线窗口:150s 能覆盖隐藏标签页的定时器节流
define('PRESENCE_CLEANUP_SECONDS', 600);  // 过期行保留时长,每次请求顺手清理

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed']);
    exit;
}

// 兼容两种请求体:普通表单($_POST)和 JSON 原始流;
// 注意 sendBeacon 发送 URLSearchParams 时会落到 $_POST
$input = $_POST;
if (!$input) {
    $json = json_decode(file_get_contents('php://input'), true);
    $input = is_array($json) ? $json : [];
}

$id    = isset($input['id']) ? (string)$input['id'] : '';
$leave = isset($input['leave']) && in_array((string)$input['leave'], ['1', 'true'], true);

if (!preg_match('/^[A-Za-z0-9_-]{16,64}$/', $id)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid id']);
    exit;
}

require __DIR__ . '/../../../db.php';   // 复用站点统一的 PDO 连接

/**
 * 懒建表:先用 to_regclass 探存在,避免每次心跳都执行 DDL。
 * 并发首次请求可能同时建表,捕获 42P07(重名)/23505(系统表唯一冲突)后继续。
 */
function presence_ensure_table(PDO $pdo): void
{
    if ($pdo->query("SELECT to_regclass('public.homework_presence')")->fetchColumn()) {
        return;
    }
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS homework_presence (
            session_id TEXT PRIMARY KEY,
            last_seen  TIMESTAMPTZ NOT NULL DEFAULT now()
        )");
        $pdo->exec('CREATE INDEX IF NOT EXISTS idx_homework_presence_last_seen
                    ON homework_presence (last_seen)');
    } catch (PDOException $e) {
        if (!in_array((string)$e->getCode(), ['42P07', '23505'], true)) {
            throw $e;
        }
    }
}

try {
    presence_ensure_table($pdo);

    if ($leave) {
        // 软失效:推到在线窗口之外则立即不计入;
        // 若同浏览器还有其他标签页,它会在 ≤20s 内的心跳中把 last_seen 拉回
        $stmt = $pdo->prepare(
            "UPDATE homework_presence
                SET last_seen = now() - interval '210 seconds'
              WHERE session_id = ?"
        );
        $stmt->execute([$id]);
    } else {
        $stmt = $pdo->prepare(
            'INSERT INTO homework_presence (session_id, last_seen)
             VALUES (?, now())
             ON CONFLICT (session_id) DO UPDATE SET last_seen = now()'
        );
        $stmt->execute([$id]);
    }

    // 顺手清理长期不心跳的残留行(表始终很小)
    $pdo->exec(
        'DELETE FROM homework_presence WHERE last_seen < now() - interval \''
        . (int)PRESENCE_CLEANUP_SECONDS . ' seconds\''
    );

    // 时间间隔用内部整数常量拼接,避免参数化 interval 的类型推断问题
    $online = (int)$pdo->query(
        'SELECT COUNT(*) FROM homework_presence WHERE last_seen > now() - interval \''
        . (int)PRESENCE_WINDOW_SECONDS . ' seconds\''
    )->fetchColumn();

    echo json_encode(['success' => true, 'online' => $online]);
} catch (PDOException $e) {
    error_log('presence error: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
