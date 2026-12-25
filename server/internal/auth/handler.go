package auth

import (
	"context"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	passwordRounds  = 310000
	accessLifetime  = 15 * time.Minute
	refreshLifetime = 30 * 24 * time.Hour
)

type Service struct {
	db     *pgxpool.Pool
	secret []byte
}
type User struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
}
type Tokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	User         User   `json:"user"`
}
type credentials struct {
	Email        string `json:"email"`
	Password     string `json:"password"`
	RefreshToken string `json:"refresh_token"`
}
type tokenClaims struct {
	Subject string `json:"sub"`
	Session string `json:"sid"`
	Expires int64  `json:"exp"`
	Type    string `json:"typ"`
}

func New(db *pgxpool.Pool, secret []byte) *Service {
	return &Service{db: db, secret: append([]byte(nil), secret...)}
}

//go:embed schema.sql
var schema string

func Migrate(ctx context.Context, db *pgxpool.Pool) error {
	for _, statement := range strings.Split(schema, ";") {
		if strings.TrimSpace(statement) == "" {
			continue
		}
		if _, err := db.Exec(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

func Handler(service *Service, allowedOrigins []string) http.Handler {
	origins := make(map[string]bool, len(allowedOrigins))
	for _, origin := range allowedOrigins {
		origins[strings.TrimSuffix(origin, "/")] = true
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := service.db.Ping(r.Context()); err != nil {
			writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
			return
		}
		writeJSON(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("POST /v1/auth/register", service.register)
	mux.HandleFunc("POST /v1/auth/login", service.login)
	mux.HandleFunc("POST /v1/auth/refresh", service.refresh)
	mux.HandleFunc("POST /v1/auth/logout", service.logout)
	mux.HandleFunc("GET /v1/account", service.account)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		origin := strings.TrimSuffix(r.Header.Get("Origin"), "/")
		if origin != "" && origins[origin] {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			if origin == "" || !origins[origin] {
				writeError(w, 403, "origin_not_allowed", "Origin is not allowed")
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func (s *Service) register(w http.ResponseWriter, r *http.Request) {
	input, ok := readCredentials(w, r)
	if !ok {
		return
	}
	email, err := normalizeEmail(input.Email)
	if err != nil {
		writeError(w, 400, "invalid_email", "Enter a valid email address")
		return
	}
	if len(input.Password) < 12 || len(input.Password) > 1024 {
		writeError(w, 400, "weak_password", "Password must contain 12 to 1024 characters")
		return
	}
	salt := make([]byte, 16)
	if _, err = rand.Read(salt); err != nil {
		writeError(w, 500, "internal_error", "Could not create account")
		return
	}
	hash, err := pbkdf2.Key(sha256.New, input.Password, salt, passwordRounds, 32)
	if err != nil {
		writeError(w, 500, "internal_error", "Could not create account")
		return
	}
	userID, err := randomToken(24)
	if err != nil {
		writeError(w, 500, "internal_error", "Could not create account")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	defer tx.Rollback(r.Context())
	var user User
	err = tx.QueryRow(r.Context(), `INSERT INTO atom_users(id,email,password_salt,password_hash) VALUES($1,$2,$3,$4) RETURNING id,email,created_at`, userID, email, salt, hash).Scan(&user.ID, &user.Email, &user.CreatedAt)
	if err != nil {
		if uniqueViolation(err) {
			writeError(w, 409, "account_exists", "An account with this email already exists")
		} else {
			writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		}
		return
	}
	tokens, err := s.createSession(r.Context(), tx, user)
	if err != nil {
		writeError(w, 500, "internal_error", "Could not create session")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	writeJSON(w, 201, tokens)
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) {
	input, ok := readCredentials(w, r)
	if !ok {
		return
	}
	if len(input.Password) > 1024 {
		writeError(w, 401, "invalid_credentials", "Email or password is incorrect")
		return
	}
	email, err := normalizeEmail(input.Email)
	if err != nil {
		writeError(w, 400, "invalid_email", "Enter a valid email address")
		return
	}
	var user User
	var salt, stored []byte
	err = s.db.QueryRow(r.Context(), `SELECT id,email,created_at,password_salt,password_hash FROM atom_users WHERE lower(email)=lower($1)`, email).Scan(&user.ID, &user.Email, &user.CreatedAt, &salt, &stored)
	if err != nil {
		_, _ = pbkdf2.Key(sha256.New, input.Password, []byte("atom-auth-dummy-salt"), passwordRounds, 32)
		writeError(w, 401, "invalid_credentials", "Email or password is incorrect")
		return
	}
	actual, err := pbkdf2.Key(sha256.New, input.Password, salt, passwordRounds, len(stored))
	if err != nil || subtle.ConstantTimeCompare(actual, stored) != 1 {
		writeError(w, 401, "invalid_credentials", "Email or password is incorrect")
		return
	}
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	defer tx.Rollback(r.Context())
	tokens, err := s.createSession(r.Context(), tx, user)
	if err != nil {
		writeError(w, 500, "internal_error", "Could not create session")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	writeJSON(w, 200, tokens)
}

func (s *Service) refresh(w http.ResponseWriter, r *http.Request) {
	input, ok := readCredentials(w, r)
	if !ok {
		return
	}
	if input.RefreshToken == "" {
		writeError(w, 400, "invalid_refresh_token", "Refresh token is required")
		return
	}
	hash := sha256.Sum256([]byte(input.RefreshToken))
	tx, err := s.db.Begin(r.Context())
	if err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	defer tx.Rollback(r.Context())
	var sessionID, userID string
	var expires time.Time
	err = tx.QueryRow(r.Context(), `SELECT id,user_id,expires_at FROM atom_sessions WHERE refresh_hash=$1 AND revoked_at IS NULL AND expires_at>now() FOR UPDATE`, hash[:]).Scan(&sessionID, &userID, &expires)
	if err != nil {
		writeError(w, 401, "invalid_refresh_token", "Session expired; sign in again")
		return
	}
	newRefresh, err := randomToken(32)
	if err != nil {
		writeError(w, 500, "internal_error", "Could not refresh session")
		return
	}
	newHash := sha256.Sum256([]byte(newRefresh))
	expires = time.Now().Add(refreshLifetime)
	if _, err = tx.Exec(r.Context(), `UPDATE atom_sessions SET refresh_hash=$1,expires_at=$2 WHERE id=$3`, newHash[:], expires, sessionID); err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	var user User
	if err = tx.QueryRow(r.Context(), `SELECT id,email,created_at FROM atom_users WHERE id=$1`, userID).Scan(&user.ID, &user.Email, &user.CreatedAt); err != nil {
		writeError(w, 401, "invalid_refresh_token", "Session expired; sign in again")
		return
	}
	access, err := s.accessToken(userID, sessionID, time.Now().Add(accessLifetime))
	if err != nil {
		writeError(w, 500, "internal_error", "Could not refresh session")
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	writeJSON(w, 200, Tokens{AccessToken: access, RefreshToken: newRefresh, TokenType: "Bearer", ExpiresIn: int(accessLifetime.Seconds()), User: user})
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) {
	claims, ok := s.authenticate(w, r)
	if !ok {
		return
	}
	_, err := s.db.Exec(r.Context(), `UPDATE atom_sessions SET revoked_at=now() WHERE id=$1`, claims.Session)
	if err != nil {
		writeError(w, 503, "database_unavailable", "Account service is temporarily unavailable")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Service) account(w http.ResponseWriter, r *http.Request) {
	claims, ok := s.authenticate(w, r)
	if !ok {
		return
	}
	var user User
	err := s.db.QueryRow(r.Context(), `SELECT id,email,created_at FROM atom_users WHERE id=$1`, claims.Subject).Scan(&user.ID, &user.Email, &user.CreatedAt)
	if err != nil {
		writeError(w, 401, "invalid_session", "Session is no longer valid")
		return
	}
	writeJSON(w, 200, user)
}

func (s *Service) createSession(ctx context.Context, tx pgx.Tx, user User) (Tokens, error) {
	sessionID, err := randomToken(24)
	if err != nil {
		return Tokens{}, err
	}
	refresh, err := randomToken(32)
	if err != nil {
		return Tokens{}, err
	}
	hash := sha256.Sum256([]byte(refresh))
	expiry := time.Now().Add(refreshLifetime)
	if _, err = tx.Exec(ctx, `INSERT INTO atom_sessions(id,user_id,refresh_hash,expires_at) VALUES($1,$2,$3,$4)`, sessionID, user.ID, hash[:], expiry); err != nil {
		return Tokens{}, err
	}
	access, err := s.accessToken(user.ID, sessionID, time.Now().Add(accessLifetime))
	if err != nil {
		return Tokens{}, err
	}
	return Tokens{AccessToken: access, RefreshToken: refresh, TokenType: "Bearer", ExpiresIn: int(accessLifetime.Seconds()), User: user}, nil
}

func (s *Service) accessToken(subject, session string, expiry time.Time) (string, error) {
	claims, err := json.Marshal(tokenClaims{Subject: subject, Session: session, Expires: expiry.Unix(), Type: "access"})
	if err != nil {
		return "", err
	}
	unsigned := base64.RawURLEncoding.EncodeToString(claims)
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte(unsigned))
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}

func (s *Service) authenticate(w http.ResponseWriter, r *http.Request) (tokenClaims, bool) {
	parts := strings.Fields(r.Header.Get("Authorization"))
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		writeError(w, 401, "authentication_required", "Sign in to continue")
		return tokenClaims{}, false
	}
	pieces := strings.Split(parts[1], ".")
	if len(pieces) != 2 {
		writeError(w, 401, "invalid_session", "Session is no longer valid")
		return tokenClaims{}, false
	}
	unsigned, err := base64.RawURLEncoding.DecodeString(pieces[0])
	if err != nil {
		writeError(w, 401, "invalid_session", "Session is no longer valid")
		return tokenClaims{}, false
	}
	signature, err := base64.RawURLEncoding.DecodeString(pieces[1])
	mac := hmac.New(sha256.New, s.secret)
	_, _ = mac.Write([]byte(pieces[0]))
	if err != nil || !hmac.Equal(signature, mac.Sum(nil)) {
		writeError(w, 401, "invalid_session", "Session is no longer valid")
		return tokenClaims{}, false
	}
	var claims tokenClaims
	if json.Unmarshal(unsigned, &claims) != nil || claims.Type != "access" || claims.Subject == "" || claims.Session == "" || claims.Expires <= time.Now().Unix() {
		writeError(w, 401, "invalid_session", "Session is no longer valid")
		return tokenClaims{}, false
	}
	var valid bool
	err = s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM atom_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now())`, claims.Session, claims.Subject).Scan(&valid)
	if err != nil || !valid {
		writeError(w, 401, "invalid_session", "Session is no longer valid")
		return tokenClaims{}, false
	}
	return claims, true
}

func readCredentials(w http.ResponseWriter, r *http.Request) (credentials, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	var input credentials
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil {
		writeError(w, 400, "invalid_request", "Request body must be valid JSON")
		return credentials{}, false
	}
	if decoder.Decode(new(any)) != io.EOF {
		writeError(w, 400, "invalid_request", "Request must contain one JSON object")
		return credentials{}, false
	}
	return input, true
}

func normalizeEmail(value string) (string, error) {
	value = strings.ToLower(strings.TrimSpace(value))
	if len(value) > 254 {
		return "", errors.New("email too long")
	}
	parsed, err := mail.ParseAddress(value)
	if err != nil || parsed.Address != value || !strings.Contains(value, "@") {
		return "", errors.New("invalid email")
	}
	return value, nil
}
func randomToken(bytes int) (string, error) {
	value := make([]byte, bytes)
	if _, err := rand.Read(value); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(value), nil
}
func uniqueViolation(err error) bool {
	var pgErr interface{ SQLState() string }
	return errors.As(err, &pgErr) && pgErr.SQLState() == "23505"
}
func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{"code": code, "error": message, "status": status})
}
