#!/bin/sh
# Builds the Lambda bootstrap (arm64, provided.al2023) into build/, and
# build/openpersona-lambda.zip for uploading in the AWS console (lambda.md).
# With SAM instead: sam deploy --guided   (first time; afterwards: sam deploy)
set -eu
cd "$(dirname "$0")"
VERSION=${VERSION:-$(git describe --tags --always 2>/dev/null || echo dev)}
mkdir -p build
GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -tags lambda.norpc -trimpath \
  -ldflags "-s -w -X main.version=$VERSION" -o build/bootstrap ../../../cmd/openpersona-lambda
# Lambda runs bootstrap only if the zip records it as executable; zips made
# on Windows usually do not, so write the mode explicitly.
PY=$(command -v python3 || command -v python)
"$PY" - <<'EOF'
import zipfile
info = zipfile.ZipInfo("bootstrap", date_time=(2026, 1, 1, 0, 0, 0))
info.external_attr, info.create_system, info.compress_type = 0o100755 << 16, 3, zipfile.ZIP_DEFLATED
with zipfile.ZipFile("build/openpersona-lambda.zip", "w") as z, open("build/bootstrap", "rb") as f:
    z.writestr(info, f.read())
EOF
ls -l build/bootstrap build/openpersona-lambda.zip
