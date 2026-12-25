CREATE TABLE IF NOT EXISTS atom_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  password_salt BYTEA NOT NULL,
  password_hash BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS atom_users_email_lower_idx ON atom_users (lower(email));

CREATE TABLE IF NOT EXISTS atom_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES atom_users(id) ON DELETE CASCADE,
  refresh_hash BYTEA NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS atom_sessions_user_idx ON atom_sessions(user_id);
