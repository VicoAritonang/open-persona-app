package health

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestHealthReportsAndSharesPings(t *testing.T) {
	var pings atomic.Int32
	var fail atomic.Bool
	c := New("lambda", "v1.2.3", func(ctx context.Context) error {
		pings.Add(1)
		time.Sleep(20 * time.Millisecond)
		if fail.Load() {
			return errors.New("dial tcp ep-secret-host.neon.tech: refused")
		}
		return nil
	})
	c.CacheFor = 200 * time.Millisecond
	c.OpenPacks = func() int { return 2 }
	c.Models = map[string]string{"chat": "openrouter:x/y", "embed": "off"}

	get := func() (int, Report, string) {
		rec := httptest.NewRecorder()
		c.ServeHTTP(rec, httptest.NewRequest("GET", "/health", nil))
		var rep Report
		json.Unmarshal(rec.Body.Bytes(), &rep)
		return rec.Code, rep, rec.Body.String()
	}

	code, rep, _ := get()
	if code != 200 || rep.Status != "ok" || rep.Tier != "lambda" || rep.Version != "v1.2.3" || !rep.ColdStart || rep.PacksOpen != 2 {
		t.Fatalf("first report: %d %+v", code, rep)
	}
	if rep.Checks["chat"].Model != "openrouter:x/y" || rep.Checks["embed"].Status != "off" || rep.Checks["database"].Status != "ok" {
		t.Fatalf("checks: %+v", rep.Checks)
	}
	if _, rep, _ := get(); rep.ColdStart {
		t.Fatal("the second request still reports a cold start")
	}

	// 50 monitors polling at once cost no extra ping inside CacheFor.
	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); get() }()
	}
	wg.Wait()
	if n := pings.Load(); n != 1 {
		t.Fatalf("%d pings, want 1 within the cache window", n)
	}

	// Once the cache expires, a failing database turns the report to 503,
	// without leaking the driver's message.
	fail.Store(true)
	time.Sleep(250 * time.Millisecond)
	code, rep, body := get()
	if code != http.StatusServiceUnavailable || rep.Status != "down" || rep.Checks["database"].Status != "down" {
		t.Fatalf("database down: %d %+v", code, rep)
	}
	if strings.Contains(body, "neon.tech") || strings.Contains(body, "refused") {
		t.Fatalf("the report leaks the driver error: %s", body)
	}
}
