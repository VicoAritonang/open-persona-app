package registry

import (
	"context"
	"log"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"go.vicoworks.com/open-persona/server"
)

var _ server.UsageRecorder = (*Recorder)(nil)

// Recorder takes the writes a request does not need to wait for off the
// request path: usage events and the last-used time of API keys. One
// goroutine collects them and writes them in batches (usage with COPY, key
// times with one UPDATE), so a burst of requests costs a few round trips
// instead of one each.
//
// On Lambda, call Flush before an invocation returns: a frozen environment
// runs no goroutines and may never thaw. On a long-running server the
// batches go out every Interval; call Close on shutdown.
type Recorder struct {
	write func(ctx context.Context, usage []server.Usage, touched []string) error
	opt   RecorderOptions

	events chan server.Usage
	flush  chan chan error
	stop   chan struct{}
	done   chan struct{}
	once   sync.Once

	mu      sync.Mutex
	touched map[string]bool
}

// RecorderOptions tunes a Recorder.
type RecorderOptions struct {
	Interval time.Duration // how long an event may wait (default 1s)
	MaxBatch int           // events written at once (default 200)
	Buffer   int           // events queued before RecordUsage writes inline (default 4096)
	Logf     func(format string, args ...any)
}

// NewRecorder starts a Recorder writing to the registry. Close it when done.
func (r *Registry) NewRecorder(opt RecorderOptions) *Recorder {
	return newRecorder(r.writeBatch, opt)
}

func newRecorder(write func(context.Context, []server.Usage, []string) error, opt RecorderOptions) *Recorder {
	if opt.Interval <= 0 {
		opt.Interval = time.Second
	}
	if opt.MaxBatch <= 0 {
		opt.MaxBatch = 200
	}
	if opt.Buffer <= 0 {
		opt.Buffer = 4096
	}
	if opt.Logf == nil {
		opt.Logf = log.Printf
	}
	rec := &Recorder{write: write, opt: opt, events: make(chan server.Usage, opt.Buffer),
		flush: make(chan chan error), stop: make(chan struct{}), done: make(chan struct{}), touched: map[string]bool{}}
	go rec.loop()
	return rec
}

// RecordUsage implements server.UsageRecorder. It queues the event; when the
// queue is full (the database is slow or down) it writes inline rather than
// drop it, which slows that request instead of losing billing data.
func (rec *Recorder) RecordUsage(ctx context.Context, u server.Usage) error {
	select {
	case rec.events <- u:
		return nil
	case <-rec.done:
	default:
	}
	return rec.write(ctx, []server.Usage{u}, nil)
}

// Touch records that a key was used now; the time is written with the next batch.
func (rec *Recorder) Touch(keyID string) {
	rec.mu.Lock()
	rec.touched[keyID] = true
	rec.mu.Unlock()
}

// Flush writes everything queued so far and waits for it.
func (rec *Recorder) Flush(ctx context.Context) error {
	reply := make(chan error, 1)
	select {
	case rec.flush <- reply:
	case <-rec.done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
	select {
	case err := <-reply:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Close writes what is queued and stops the goroutine.
func (rec *Recorder) Close(ctx context.Context) error {
	err := rec.Flush(ctx)
	rec.once.Do(func() { close(rec.stop) })
	select {
	case <-rec.done:
	case <-ctx.Done():
	}
	return err
}

func (rec *Recorder) loop() {
	defer close(rec.done)
	tick := time.NewTicker(rec.opt.Interval)
	defer tick.Stop()
	var batch []server.Usage
	write := func() error {
		// Drain what is already queued, so a flush covers every event
		// recorded before it.
		for len(rec.events) > 0 {
			batch = append(batch, <-rec.events)
		}
		rec.mu.Lock()
		var touched []string
		for id := range rec.touched {
			touched = append(touched, id)
		}
		clear(rec.touched)
		rec.mu.Unlock()
		if len(batch) == 0 && len(touched) == 0 {
			return nil
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		err := rec.write(ctx, batch, touched)
		if err != nil {
			rec.opt.Logf("registry: write %d usage events: %v (retrying)", len(batch), err)
			rec.mu.Lock()
			for _, id := range touched {
				rec.touched[id] = true
			}
			rec.mu.Unlock()
			if len(batch) > 50*rec.opt.MaxBatch { // the database is gone for long: keep the newest
				batch = append(batch[:0], batch[len(batch)-50*rec.opt.MaxBatch:]...)
			}
			return err
		}
		batch = batch[:0]
		return nil
	}
	for {
		select {
		case u := <-rec.events:
			batch = append(batch, u)
			if len(batch) >= rec.opt.MaxBatch {
				write()
			}
		case <-tick.C:
			write()
		case reply := <-rec.flush:
			reply <- write()
		case <-rec.stop:
			write()
			return
		}
	}
}

// writeBatch is the Recorder's database write.
func (r *Registry) writeBatch(ctx context.Context, usage []server.Usage, touched []string) error {
	if len(usage) > 0 {
		rows := make([][]any, len(usage))
		for i, u := range usage {
			rows[i] = []any{u.KeyID, u.PersonaID, u.Op, u.PromptTokens, u.CompletionTokens, u.Calls, u.Duration.Milliseconds()}
		}
		if _, err := r.pool.CopyFrom(ctx, pgx.Identifier{r.name, "usage_events"},
			[]string{"key_id", "persona_id", "op", "prompt_tokens", "completion_tokens", "calls", "duration_ms"}, pgx.CopyFromRows(rows)); err != nil {
			return err
		}
	}
	if len(touched) > 0 {
		if _, err := r.pool.Exec(ctx, r.q(`UPDATE {{schema}}.api_keys SET last_used_at = now() WHERE id = ANY($1)`), touched); err != nil {
			return err
		}
	}
	return nil
}
