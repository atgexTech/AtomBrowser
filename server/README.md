# Atgex account service

The Go service is designed to run on Atgex infrastructure behind an HTTPS reverse proxy. It uses PostgreSQL and exposes a small versioned API for Atom Browser's Rust account client.

## Endpoints

- `POST /v1/auth/register` with `{ "email", "password" }`
- `POST /v1/auth/login` with `{ "email", "password" }`
- `POST /v1/auth/refresh` with `{ "refresh_token" }`
- `POST /v1/auth/logout` with a Bearer access token
- `GET /v1/account` with a Bearer access token
- `GET /healthz`

Passwords are stored as salted PBKDF2-SHA256 hashes. Access tokens expire after 15 minutes. Refresh tokens rotate on use and are stored as SHA-256 hashes. Logout revokes the associated session immediately. The service does not store raw passwords or refresh tokens.

## Run a development instance

Copy `.env.example` to `.env`, replace both secrets with independent hex strings from `openssl rand -hex 32`, then run `docker compose --env-file .env up --build`. It listens on `127.0.0.1:8787` for local development. Do not expose this development compose binding directly to the internet.

For deployment, set `LISTEN_ADDR`, `DATABASE_URL`, and `AUTH_SECRET` as service secrets. Use PostgreSQL TLS (`sslmode=verify-full`), put the API behind the Atgex HTTPS ingress, and configure request rate limits at the ingress. Set `CORS_ORIGINS` only when a browser frontend needs cross-origin access; the native Rust client does not use CORS. Database tables are created at startup.

Account email verification, password reset, MFA, organization membership, and account deletion are follow-up account features and need their corresponding Atgex mail and policy services before being enabled.
