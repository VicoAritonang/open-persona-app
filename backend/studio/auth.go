package studio

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"

	"go.vicoworks.com/open-persona/server"

	"github.com/VicoAritonang/open-persona-app/backend/registry"
)

// SessionPrefix starts every session token.
const SessionPrefix = "ops_"

const sessionTTL = 30 * 24 * time.Hour

// User is a studio account.
type User struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"created_at"`
}

// Session is what sign-up and sign-in return. The token is shown once.
type Session struct {
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expires_at"`
	User      *User     `json:"user"`
}

var errUnauthenticated = errorf(server.CodeUnauthenticated, "sign in first")

func bearer(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
		return strings.TrimSpace(h[7:])
	}
	return ""
}

func (s *Studio) authenticate(r *http.Request) (*User, error) {
	token := bearer(r)
	if !strings.HasPrefix(token, SessionPrefix) {
		return nil, errUnauthenticated
	}
	u := &User{}
	err := s.Registry.Pool().QueryRow(r.Context(), s.q(`SELECT u.id, u.email, u.name, u.created_at
		FROM {{schema}}.sessions s JOIN {{schema}}.users u ON u.id = s.user_id
		WHERE s.token_sha256 = $1 AND s.expires_at > now()`), registry.HashKey(token)).Scan(&u.ID, &u.Email, &u.Name, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errUnauthenticated
	}
	return u, err
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Name     string `json:"name,omitempty"`
	Invite   string `json:"invite,omitempty"`
}

func (s *Studio) signup(w http.ResponseWriter, r *http.Request) error {
	var c credentials
	if err := decode(r, &c); err != nil {
		return err
	}
	if s.InviteCode != "" && subtle.ConstantTimeCompare([]byte(c.Invite), []byte(s.InviteCode)) != 1 {
		return errorf(server.CodePermissionDenied, "sign-up needs a valid invite code")
	}
	email := strings.ToLower(trimmed(c.Email))
	if a, err := mail.ParseAddress(email); err != nil || a.Address != email || len(email) > 254 {
		return errorf(server.CodeInvalidArgument, "enter a valid email address")
	}
	if len(c.Password) < 8 || len(c.Password) > 72 {
		return errorf(server.CodeInvalidArgument, "a password has 8 to 72 characters")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	u := &User{ID: server.NewID("usr_"), Email: email, Name: trimmed(c.Name)}
	if u.Name == "" {
		u.Name = email[:strings.IndexByte(email, '@')]
	}
	err = s.Registry.Pool().QueryRow(r.Context(), s.q(`INSERT INTO {{schema}}.users (id, email, name, password_hash) VALUES ($1,$2,$3,$4) RETURNING created_at`),
		u.ID, u.Email, u.Name, string(hash)).Scan(&u.CreatedAt)
	if isUniqueViolation(err) {
		return errorf(codeConflict, "an account with this email already exists")
	}
	if err != nil {
		return err
	}
	return s.startSession(w, r, u, http.StatusCreated)
}

// dummyHash keeps a sign-in for an unknown email as slow as a wrong password.
var dummyHash, _ = bcrypt.GenerateFromPassword([]byte("openpersona-dummy-password"), bcrypt.DefaultCost)

func (s *Studio) login(w http.ResponseWriter, r *http.Request) error {
	var c credentials
	if err := decode(r, &c); err != nil {
		return err
	}
	u := &User{}
	var hash string
	err := s.Registry.Pool().QueryRow(r.Context(), s.q(`SELECT id, email, name, created_at, password_hash FROM {{schema}}.users WHERE lower(email) = lower($1)`),
		trimmed(c.Email)).Scan(&u.ID, &u.Email, &u.Name, &u.CreatedAt, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		bcrypt.CompareHashAndPassword(dummyHash, []byte(c.Password))
		return errorf(server.CodeUnauthenticated, "wrong email or password")
	}
	if err != nil {
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(c.Password)) != nil {
		return errorf(server.CodeUnauthenticated, "wrong email or password")
	}
	return s.startSession(w, r, u, http.StatusOK)
}

func (s *Studio) startSession(w http.ResponseWriter, r *http.Request, u *User, status int) error {
	b := make([]byte, 32)
	rand.Read(b)
	sess := &Session{Token: SessionPrefix + base64.RawURLEncoding.EncodeToString(b), ExpiresAt: time.Now().Add(sessionTTL).UTC(), User: u}
	if _, err := s.Registry.Pool().Exec(r.Context(), s.q(`INSERT INTO {{schema}}.sessions (token_sha256, user_id, expires_at) VALUES ($1,$2,$3)`),
		registry.HashKey(sess.Token), u.ID, sess.ExpiresAt); err != nil {
		return err
	}
	// Sweep this user's expired sessions while we are here.
	s.Registry.Pool().Exec(r.Context(), s.q(`DELETE FROM {{schema}}.sessions WHERE user_id = $1 AND expires_at < now()`), u.ID)
	return writeJSON(w, status, sess)
}

func (s *Studio) logout(w http.ResponseWriter, r *http.Request) error {
	if token := bearer(r); token != "" {
		if _, err := s.Registry.Pool().Exec(r.Context(), s.q(`DELETE FROM {{schema}}.sessions WHERE token_sha256 = $1`), registry.HashKey(token)); err != nil {
			return err
		}
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Studio) me(w http.ResponseWriter, r *http.Request, u *User) error {
	return writeJSON(w, http.StatusOK, u)
}
