package registry

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"go.vicoworks.com/open-persona/server"
)

// fakeStore counts what a Recorder writes.
type fakeStore struct {
	mu      sync.Mutex
	events  int
	batches int
	touched map[string]int
	fail    atomic.Bool
	block   chan struct{} // when set, writes wait for it
}

func (f *fakeStore) write(ctx context.Context, usage []server.Usage, touched []string) error {
	if f.block != nil {
		<-f.block
	}
	if f.fail.Load() {
		return errors.New("database down")
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.events += len(usage)
	if len(usage) > 0 {
		f.batches++
	}
	if f.touched == nil {
		f.touched = map[string]int{}
	}
	for _, id := range touched {
		f.touched[id]++
	}
	return nil
}

func (f *fakeStore) counts() (events, batches int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.events, f.batches
}

func TestRecorderBatchesConcurrentEvents(t *testing.T) {
	f := &fakeStore{}
	rec := newRecorder(f.write, RecorderOptions{Interval: time.Hour, MaxBatch: 100, Logf: t.Logf})
	defer rec.Close(context.Background())

	var wg sync.WaitGroup
	for g := 0; g < 50; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 20; i++ {
				rec.RecordUsage(context.Background(), server.Usage{KeyID: "k", Op: "knowledge"})
				rec.Touch("key_a")
			}
		}()
	}
	wg.Wait()
	if err := rec.Flush(context.Background()); err != nil {
		t.Fatal(err)
	}
	events, batches := f.counts()
	if events != 1000 {
		t.Fatalf("wrote %d events, want 1000", events)
	}
	if batches > 15 { // 1000 events at MaxBatch 100: about 10 writes, not 1000
		t.Fatalf("%d batches for 1000 events", batches)
	}
	if f.touched["key_a"] < 1 || f.touched["key_a"] > batches+1 {
		t.Fatalf("key_a touched %d times in %d batches", f.touched["key_a"], batches)
	}
}

func TestRecorderWritesOnInterval(t *testing.T) {
	f := &fakeStore{}
	rec := newRecorder(f.write, RecorderOptions{Interval: 20 * time.Millisecond, Logf: t.Logf})
	defer rec.Close(context.Background())
	rec.RecordUsage(context.Background(), server.Usage{KeyID: "k"})
	deadline := time.Now().Add(2 * time.Second)
	for {
		if events, _ := f.counts(); events == 1 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the event was not written by the interval")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestRecorderWritesInlineWhenFull(t *testing.T) {
	f := &fakeStore{block: make(chan struct{})}
	rec := newRecorder(f.write, RecorderOptions{Interval: time.Hour, MaxBatch: 1, Buffer: 1, Logf: t.Logf})
	// The first event starts a batch write that blocks; the second fills the
	// queue; the third must not be dropped and must not wait forever.
	done := make(chan struct{})
	go func() {
		for i := 0; i < 3; i++ {
			rec.RecordUsage(context.Background(), server.Usage{KeyID: "k"})
		}
		close(done)
	}()
	time.Sleep(50 * time.Millisecond)
	close(f.block) // the database answers again
	<-done
	if err := rec.Close(context.Background()); err != nil {
		t.Fatal(err)
	}
	if events, _ := f.counts(); events != 3 {
		t.Fatalf("wrote %d events, want 3", events)
	}
}

func TestRecorderKeepsEventsWhileDatabaseIsDown(t *testing.T) {
	f := &fakeStore{}
	f.fail.Store(true)
	rec := newRecorder(f.write, RecorderOptions{Interval: time.Hour, Logf: func(string, ...any) {}})
	rec.RecordUsage(context.Background(), server.Usage{KeyID: "k"})
	rec.Touch("key_a")
	if err := rec.Flush(context.Background()); err == nil {
		t.Fatal("flush reported success while the database is down")
	}
	f.fail.Store(false)
	if err := rec.Close(context.Background()); err != nil {
		t.Fatal(err)
	}
	if events, _ := f.counts(); events != 1 || f.touched["key_a"] != 1 {
		t.Fatalf("after recovery: %d events, key_a touched %d times; want 1 and 1", events, f.touched["key_a"])
	}
}
