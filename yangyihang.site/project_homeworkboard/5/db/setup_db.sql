-- ================================================================
-- 作业板(高二5班) PostgreSQL 建表脚本
-- 替代原 JSON 文件存储,数据迁移到 PostgreSQL
--
-- 执行方式(二选一):
--   1) 服务器上(宝塔终端):
--      psql -d your_database -f project_homeworkboard/5/db/setup_db.sql
--   2) phpPgAdmin 的 SQL 窗口粘贴执行
--
-- 幂等:所有语句均带 IF NOT EXISTS,可重复执行
-- ================================================================

-- 每日作业表:一行 = 一天,JSONB 存 10 个科目的作业数组
CREATE TABLE IF NOT EXISTS homework_days (
    homework_date DATE PRIMARY KEY,
    version       INT NOT NULL DEFAULT 0,
    homework      JSONB NOT NULL DEFAULT '[]',
    has_content   BOOLEAN NOT NULL DEFAULT false,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 回收站快照表:每次「清空」生成一条,可恢复 / 永久删除
CREATE TABLE IF NOT EXISTS homework_trash (
    id            SERIAL PRIMARY KEY,
    trashed_at    TEXT NOT NULL,
    original_date DATE NOT NULL,
    homework      JSONB NOT NULL DEFAULT '[]'
);

-- 修订记录表:每次保存 / 清空 / 恢复追加一条不可变快照,
-- 用于查看某天的历史版本、对比差异、恢复旧版本(只增不改)
CREATE TABLE IF NOT EXISTS homework_revisions (
    id            SERIAL PRIMARY KEY,
    homework_date DATE NOT NULL,
    version       INT NOT NULL,
    homework      JSONB NOT NULL DEFAULT '[]',
    source        TEXT NOT NULL DEFAULT 'save',   -- save / trash / restore / revert
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_homework_revisions_date
    ON homework_revisions (homework_date, version DESC);

-- 通知表:管理员通过 admin.html 发送,前端轮询读取
CREATE TABLE IF NOT EXISTS homework_notifications (
    id         SERIAL PRIMARY KEY,
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- 在线人数表:每个浏览器一条随机 id,心跳刷新 last_seen;不存姓名 / IP。
-- 接口 presence.php 也会懒建此表,这里保留一份便于用 postgres 手动初始化。
CREATE TABLE IF NOT EXISTS homework_presence (
    session_id TEXT PRIMARY KEY,
    last_seen  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_homework_presence_last_seen
    ON homework_presence (last_seen);

-- 授权给应用用户 your_db_user(表若由 postgres 创建必须显式 GRANT)
GRANT ALL ON TABLE homework_days, homework_trash, homework_notifications, homework_revisions TO your_db_user;
GRANT ALL ON TABLE homework_presence TO your_db_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO your_db_user;
