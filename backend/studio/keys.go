package studio

import (
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"go.vicoworks.com/open-persona/server"

	"github.com/VicoAritonang/open-persona-app/backend/registry"
)

// A studio user's API keys are registry keys owned by the user's id. They
// always name their personas: "*" would reach every persona in the
// registry, not only the user's.

func (s *Studio) listKeys(w http.ResponseWriter, r *http.Request, u *User) error {
	rows, err := s.Registry.Pool().Query(r.Context(), s.q(`SELECT id, prefix, name, owner, personas, scopes, created_at, last_used_at, revoked_at
		FROM {{schema}}.api_keys WHERE owner = $1 ORDER BY created_at DESC`), u.ID)
	if err != nil {
		return err
	}
	keys, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (registry.Key, error) {
		var k registry.Key
		err := row.Scan(&k.ID, &k.Prefix, &k.Name, &k.Owner, &k.Personas, &k.Scopes, &k.CreatedAt, &k.LastUsedAt, &k.RevokedAt)
		return k, err
	})
	if err != nil {
		return err
	}
	if keys == nil {
		keys = []registry.Key{}
	}
	return writeJSON(w, http.StatusOK, map[string]any{"keys": keys, "scopes": server.AllScopes})
}

func (s *Studio) createKey(w http.ResponseWriter, r *http.Request, u *User) error {
	var req struct {
		Name     string   `json:"name"`
		Personas []string `json:"personas"`
		Scopes   []string `json:"scopes"`
	}
	if err := decode(r, &req); err != nil {
		return err
	}
	ctx := r.Context()
	if len(req.Personas) == 0 {
		return errorf(server.CodeInvalidArgument, "choose the personas this key may use")
	}
	rows, err := s.Registry.Pool().Query(ctx, s.q(`SELECT id FROM {{schema}}.projects WHERE user_id = $1`), u.ID)
	if err != nil {
		return err
	}
	mine, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, id := range req.Personas {
		if !slices.Contains(mine, id) {
			return errorf(server.CodeInvalidArgument, "%q is not one of your personas", id)
		}
	}
	for _, sc := range req.Scopes {
		if !slices.Contains(server.AllScopes, sc) {
			return errorf(server.CodeInvalidArgument, "unknown scope %q", sc)
		}
	}
	key, k, err := s.Registry.CreateKey(ctx, registry.KeySpec{Owner: u.ID, Name: trimmed(req.Name), Personas: req.Personas, Scopes: req.Scopes})
	if err != nil {
		return err
	}
	return writeJSON(w, http.StatusCreated, map[string]any{"key": key, "record": k})
}

func (s *Studio) revokeKey(w http.ResponseWriter, r *http.Request, u *User) error {
	tag, err := s.Registry.Pool().Exec(r.Context(), s.q(`UPDATE {{schema}}.api_keys SET revoked_at = now() WHERE id = $1 AND owner = $2 AND revoked_at IS NULL`),
		r.PathValue("kid"), u.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errNotFound
	}
	if s.OnKeyRevoked != nil {
		s.OnKeyRevoked(r.PathValue("kid"))
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// usage sums the user's keys' usage per day, persona and operation over
// ?days= (default 30).
func (s *Studio) usage(w http.ResponseWriter, r *http.Request, u *User) error {
	days := 30
	if d, err := strconv.Atoi(r.URL.Query().Get("days")); err == nil && d > 0 && d <= 365 {
		days = d
	}
	type row struct {
		Day              string `json:"day"`
		PersonaID        string `json:"persona"`
		Op               string `json:"op"`
		Events           int64  `json:"events"`
		PromptTokens     int64  `json:"prompt_tokens"`
		CompletionTokens int64  `json:"completion_tokens"`
	}
	rows, err := s.Registry.Pool().Query(r.Context(), s.q(`SELECT to_char(date_trunc('day', e.at), 'YYYY-MM-DD'), e.persona_id, e.op, count(*), sum(e.prompt_tokens), sum(e.completion_tokens)
		FROM {{schema}}.usage_events e JOIN {{schema}}.api_keys k ON k.id = e.key_id
		WHERE k.owner = $1 AND e.at >= $2 GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`), u.ID, time.Now().AddDate(0, 0, -days))
	if err != nil {
		return err
	}
	list, err := pgx.CollectRows(rows, func(cr pgx.CollectableRow) (row, error) {
		var x row
		err := cr.Scan(&x.Day, &x.PersonaID, &x.Op, &x.Events, &x.PromptTokens, &x.CompletionTokens)
		return x, err
	})
	if err != nil {
		return err
	}
	if list == nil {
		list = []row{}
	}
	return writeJSON(w, http.StatusOK, map[string]any{"days": days, "usage": list})
}
