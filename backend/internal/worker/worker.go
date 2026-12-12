// Package worker sends async jobs to the Lambda function that runs them.
//
// Both tiers dispatch the same way: the Lambda function invokes itself,
// and the EC2 server (openpersona-cloud serve) hands its jobs over too, so
// the always-on instance only holds connections that must stay open
// (streaming, gRPC) and never spends its CPU on a job.
package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	awslambda "github.com/aws/aws-sdk-go-v2/service/lambda"
	"github.com/aws/aws-sdk-go-v2/service/lambda/types"
)

// Event is the payload of an async worker invocation: one of a chat job
// (server.Server) or a studio training.
type Event struct {
	Job      string `json:"openpersona_job,omitempty"`
	Training string `json:"openpersona_training,omitempty"`
}

// Worker invokes the function that runs jobs and trainings.
type Worker struct {
	lc       *awslambda.Client
	function string
}

// functionName matches what Lambda's Invoke accepts: a name, a partial or
// full ARN, optionally with a version or alias. A Function URL is not one.
var functionName = regexp.MustCompile(`^(arn:aws[a-zA-Z-]*:lambda:[a-z0-9-]+:\d{12}:function:|\d{12}:function:)?[A-Za-z0-9_-]{1,64}(:[A-Za-z0-9_$-]+)?$`)

// ValidName reports whether s can name a function to invoke.
func ValidName(s string) bool { return functionName.MatchString(s) }

// Lambda returns a Worker for function (a name or ARN). Credentials and
// region come from the environment: the execution role on Lambda, the
// instance profile on EC2. It fails at once, rather than on every
// dispatch, when the name is not a function name or no credentials can be
// found (an EC2 instance without an IAM role).
func Lambda(ctx context.Context, function string) (*Worker, error) {
	if !ValidName(function) {
		return nil, fmt.Errorf("worker: %q is not a Lambda function name or ARN (a Function URL is not)", function)
	}
	cfg, err := config.LoadDefaultConfig(ctx)
	if err != nil {
		return nil, err
	}
	cctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if _, err := cfg.Credentials.Retrieve(cctx); err != nil {
		return nil, fmt.Errorf("worker: no AWS credentials to invoke %s (attach an IAM role that may invoke it): %w", function, err)
	}
	return &Worker{lc: awslambda.NewFromConfig(cfg), function: function}, nil
}

// Job is a server.Server Dispatch func.
func (w *Worker) Job(ctx context.Context, id string) error { return w.invoke(ctx, Event{Job: id}) }

// Training is a studio.Studio Dispatch func.
func (w *Worker) Training(ctx context.Context, id string) error {
	return w.invoke(ctx, Event{Training: id})
}

func (w *Worker) invoke(ctx context.Context, ev Event) error {
	payload, _ := json.Marshal(ev)
	_, err := w.lc.Invoke(ctx, &awslambda.InvokeInput{
		FunctionName: aws.String(w.function), InvocationType: types.InvocationTypeEvent, Payload: payload,
	})
	return err
}
