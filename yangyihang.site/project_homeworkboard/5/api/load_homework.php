<?php
// 作业读取接口(PostgreSQL 版)
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');

require __DIR__ . '/../../../db.php';

$type = isset($_GET['type']) ? $_GET['type'] : 'today';
$currentDate = date('Y-m-d');

// 预定义骨架,防止无记录时前端UI错位
$emptyTemplate = [
    'version' => 0,
    'date' => $currentDate,
    'homework' => [
        ['subject' => '语文', 'content' => ''], ['subject' => '数学', 'content' => ''],
        ['subject' => '英语', 'content' => ''], ['subject' => '物理', 'content' => ''],
        ['subject' => '化学', 'content' => ''], ['subject' => '生物', 'content' => ''],
        ['subject' => '历史', 'content' => ''], ['subject' => '地理', 'content' => ''],
        ['subject' => '政治', 'content' => '']
    ]
];

try {
    if ($type === 'today') {
        $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ?');
        $stmt->execute([$currentDate]);
        $row = $stmt->fetch();

        if (!$row) {
            echo json_encode(['success' => true, 'data' => $emptyTemplate, 'version' => 0]);
            exit;
        }

        $read_data = [
            'version' => intval($row['version']),
            'date' => $currentDate,
            'homework' => json_decode($row['homework'], true) ?: []
        ];
        echo json_encode(['success' => true, 'data' => $read_data, 'version' => intval($row['version'])]);
        exit;
    }

    // 轻量元信息(轮询心跳):仅返回日期+版本,不读 JSONB 大字段,降低并发下的服务器与流量开销
    if ($type === 'meta') {
        $stmt = $pdo->prepare('SELECT version FROM homework_days WHERE homework_date = ?');
        $stmt->execute([$currentDate]);
        $row = $stmt->fetch();

        // 横幅版本:用 updated_at 的毫秒时间戳当变更标记(后台一保存就变),
        // 前端凭它决定要不要重拉横幅内容。表还没建时静默按「无变更」处理。
        $marqueeVersion = 0;
        try {
            $mv = $pdo->query('SELECT (EXTRACT(EPOCH FROM updated_at) * 1000)::bigint AS v FROM homework_marquee WHERE id = 1');
            if ($mv) {
                $mrow = $mv->fetch();
                if ($mrow) $marqueeVersion = intval($mrow['v']);
            }
        } catch (PDOException $e) { /* 表尚未建立,忽略 */ }

        // 在线人数:与 presence.php 共用同一张表和时间窗口(150 秒),
        // 让前端的 3 秒 meta 轮询顺带刷新在线数;表未建时按 0 处理。
        $online = 0;
        try {
            $online = (int)$pdo->query(
                "SELECT COUNT(*) FROM homework_presence
                  WHERE last_seen > now() - interval '150 seconds'"
            )->fetchColumn();
        } catch (PDOException $e) { /* 表尚未建立,忽略 */ }

        echo json_encode([
            'success' => true,
            'date' => $currentDate,
            'version' => $row ? intval($row['version']) : 0,
            'marquee_version' => $marqueeVersion,
            'online' => $online
        ]);
        exit;
    }

    // 指定日期(日历查看历史某一天)
    if ($type === 'date') {
        $reqDate = isset($_GET['date']) ? $_GET['date'] : '';
        // 双重校验:格式 + 真实日期(防止 2026-02-30 这类非法日期进入 SQL 触发异常)
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $reqDate) || date('Y-m-d', strtotime($reqDate)) !== $reqDate) {
            echo json_encode(['success' => false, 'message' => '日期格式错误']);
            exit;
        }

        $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ?');
        $stmt->execute([$reqDate]);
        $row = $stmt->fetch();

        if (!$row) {
            $emptyTemplate['date'] = $reqDate;
            echo json_encode(['success' => true, 'data' => $emptyTemplate, 'version' => 0]);
            exit;
        }

        $read_data = [
            'version' => intval($row['version']),
            'date' => $reqDate,
            'homework' => json_decode($row['homework'], true) ?: []
        ];
        echo json_encode(['success' => true, 'data' => $read_data, 'version' => intval($row['version'])]);
        exit;
    }

    // 近一年内有内容的日期(用于日历圆点标记)
    if ($type === 'days') {
        $fromDate = date('Y-m-d', strtotime('-364 days'));
        $stmt = $pdo->prepare('SELECT homework_date FROM homework_days WHERE homework_date >= ? AND homework_date <= ? AND has_content = true ORDER BY homework_date DESC');
        $stmt->execute([$fromDate, $currentDate]);
        $dates = $stmt->fetchAll(PDO::FETCH_COLUMN);
        echo json_encode(['success' => true, 'dates' => $dates]);
        exit;
    }

    // 近一年每日「有作业的科目数」(数据统计视图:热力图 / 柱状图 / 环形图共用)
    if ($type === 'stats') {
        $fromDate = date('Y-m-d', strtotime('-364 days'));
        $stmt = $pdo->prepare('SELECT homework_date, homework FROM homework_days WHERE homework_date >= ? AND homework_date <= ? ORDER BY homework_date ASC');
        $stmt->execute([$fromDate, $currentDate]);
        $byDate = [];
        foreach ($stmt->fetchAll() as $r) {
            $byDate[$r['homework_date']] = json_decode($r['homework'], true) ?: [];
        }

        // 生成完整的 365 天序列:数据库缺行的日期补 0,热力图格子才连续
        $stats = [];
        for ($i = 364; $i >= 0; $i--) {
            $d = date('Y-m-d', strtotime("-{$i} days"));
            $count = 0;
            $subjects = [];
            foreach (($byDate[$d] ?? []) as $item) {
                if (trim((string)($item['content'] ?? '')) === '') continue;   // 与 hw_has_content 同一口径
                $count++;
                $subjects[] = $item['subject'] ?? '';
            }
            $stats[] = ['date' => $d, 'count' => $count, 'subjects' => $subjects];
        }

        // 数据库侧汇总:记录起点 / 最近更新 / 累计版本 / 修订 / 回收站
        // 任何一张附加表缺失都只让对应指标为 0,不影响热力图主数据
        $meta = [
            'first_date' => null,
            'last_updated' => null,
            'days_total' => 0,
            'versions_total' => 0,
            'revisions_total' => 0,
            'revisions_30d' => 0,
            'trash_total' => 0,
            'revisions_by_source' => []
        ];
        try {
            $m = $pdo->query("SELECT MIN(homework_date) AS first_date,
                                     to_char(MAX(updated_at), 'YYYY-MM-DD HH24:MI') AS last_updated,
                                     COUNT(*) AS days_total,
                                     COALESCE(SUM(version), 0) AS versions_total
                              FROM homework_days WHERE has_content = true")->fetch();
            if ($m) {
                $meta['first_date'] = $m['first_date'] ?: null;
                $meta['last_updated'] = $m['last_updated'] ?: null;
                $meta['days_total'] = intval($m['days_total']);
                $meta['versions_total'] = intval($m['versions_total']);
            }
        } catch (PDOException $e) { /* 表缺失时保留默认值 */ }
        try {
            $m = $pdo->query("SELECT COUNT(*) AS total,
                                     COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days') AS recent
                              FROM homework_revisions")->fetch();
            if ($m) {
                $meta['revisions_total'] = intval($m['total']);
                $meta['revisions_30d'] = intval($m['recent']);
            }
            $sources = [];
            foreach ($pdo->query('SELECT source, COUNT(*) AS c FROM homework_revisions GROUP BY source')->fetchAll() as $r) {
                $sources[$r['source']] = intval($r['c']);
            }
            $meta['revisions_by_source'] = $sources;
        } catch (PDOException $e) { /* 修订表缺失时保留默认值 */ }
        try {
            $meta['trash_total'] = intval($pdo->query('SELECT COUNT(*) FROM homework_trash')->fetchColumn());
        } catch (PDOException $e) { /* 回收站表缺失时保留默认值 */ }

        echo json_encode(['success' => true, 'stats' => $stats, 'meta' => $meta], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 最近 30 个有作业内容的日期(历史记录视图的卡片)
    // 按日期倒序取有内容的天,不按自然日窗口截断,所以空白的日子不会占名额
    if ($type === 'history') {
        $stmt = $pdo->prepare("SELECT homework_date, version, homework,
                                      to_char(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at
                               FROM homework_days
                               WHERE has_content = true AND homework_date <= ?
                               ORDER BY homework_date DESC
                               LIMIT 30");
        $stmt->execute([$currentDate]);

        $records = [];
        foreach ($stmt->fetchAll() as $r) {
            $records[] = [
                'date' => $r['homework_date'],
                'version' => intval($r['version']),
                'updated_at' => $r['updated_at'],
                'homework' => json_decode($r['homework'], true) ?: []
            ];
        }
        // 展示范围用实际返回的最早/最晚一天,没有记录时退回今天
        $from = $currentDate;
        $to = $currentDate;
        if ($records) {
            $to = $records[0]['date'];
            $from = $records[count($records) - 1]['date'];
        }
        echo json_encode([
            'success' => true,
            'from' => $from,
            'to' => $to,
            'records' => $records
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 昨天 / 前天:固定偏移查询,不跳过无数据日期(更早的记录走日历历史)
    if ($type === 'yesterday' || $type === 'before') {
        $offset = ($type === 'before') ? '-2 days' : '-1 day';
        $targetDate = date('Y-m-d', strtotime($offset));

        $stmt = $pdo->prepare('SELECT version, homework FROM homework_days WHERE homework_date = ?');
        $stmt->execute([$targetDate]);
        $row = $stmt->fetch();

        if (!$row) {
            $emptyTemplate['date'] = $targetDate;
            echo json_encode(['success' => true, 'data' => $emptyTemplate, 'version' => 0]);
            exit;
        }

        $read_data = [
            'version' => intval($row['version']),
            'date' => $targetDate,
            'homework' => json_decode($row['homework'], true) ?: []
        ];
        echo json_encode(['success' => true, 'data' => $read_data, 'version' => intval($row['version'])]);
        exit;
    }

    // 未知类型:显式报错,避免静默返回昨天数据
    echo json_encode(['success' => false, 'message' => '非法请求类型']);
    exit;
} catch (PDOException $e) {
    error_log('load_homework error: ' . $e->getMessage());
    echo json_encode(['success' => false, 'message' => '系统繁忙，请稍后重试']);
}
