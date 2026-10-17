-- ══════════════════════════════════════════════════════════════
-- ABYSSAL OATH — THE INNER SANCTUM · schema (Postgres / Neon)
-- Applies automatically (IF NOT EXISTS) at first API use, and can
-- be applied by hand:  psql "$DATABASE_URL" -f db/schema.sql
-- ══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS users (
  gh_id              BIGINT PRIMARY KEY,
  gh_login           TEXT NOT NULL UNIQUE,
  gh_avatar          TEXT NOT NULL,
  member_checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  member_state       TEXT NOT NULL DEFAULT 'member', -- member | pending | unknown
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      BIGINT NOT NULL REFERENCES users(gh_id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  csrf_hash    TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 days',
  revoked_at   TIMESTAMPTZ,
  ip_hash      TEXT,
  ua           TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS rooms (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id         BIGSERIAL PRIMARY KEY,
  room_id    TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(gh_id) ON DELETE CASCADE,
  gh_login   TEXT NOT NULL,
  gh_avatar  TEXT NOT NULL,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at  TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ
);
-- The hot index for history + realtime cursors
CREATE INDEX IF NOT EXISTS messages_room_cursor_idx ON messages (room_id, id DESC);
CREATE INDEX IF NOT EXISTS messages_created_idx ON messages (room_id, created_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  count        INTEGER NOT NULL DEFAULT 0
);

INSERT INTO rooms (id, title) VALUES ('general', 'general')
ON CONFLICT (id) DO NOTHING;

-- Real-time push: notify the sanctum channel whenever a message lands.
CREATE OR REPLACE FUNCTION sanctum_notify() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NULL THEN
    PERFORM pg_notify('sanctum_events',
      json_build_object(
        'id', NEW.id,
        'room', NEW.room_id,
        'login', NEW.gh_login
      )::text);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sanctum_notify_trg ON messages;
CREATE TRIGGER sanctum_notify_trg
AFTER INSERT ON messages
FOR EACH ROW EXECUTE FUNCTION sanctum_notify();
