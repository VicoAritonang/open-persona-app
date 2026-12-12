package worker

import "testing"

func TestValidName(t *testing.T) {
	for _, s := range []string{
		"open-persona-api",
		"openpersona_api",
		"open-persona-api:live",
		"123456789012:function:open-persona-api",
		"arn:aws:lambda:ap-southeast-1:123456789012:function:open-persona-api",
		"arn:aws:lambda:ap-southeast-1:123456789012:function:open-persona-api:$LATEST",
	} {
		if !ValidName(s) {
			t.Errorf("%q should be valid", s)
		}
	}
	for _, s := range []string{
		"",
		"https://en67llg6dl3ypqdpcu4thynyue0uxgrv.lambda-url.ap-southeast-1.on.aws",
		"https://en67llg6dl3ypqdpcu4thynyue0uxgrv.lambda-url.ap-southeast-1.on.aws/",
		"open persona",
		"arn:aws:lambda:ap-southeast-1:123:function:x",
	} {
		if ValidName(s) {
			t.Errorf("%q should be invalid", s)
		}
	}
}
