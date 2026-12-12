# The hosted backend (studio API, serving API, registry) as one container,
# for running the whole lab locally with ../docker-compose.yml. It builds
# against the library version pinned in go.mod, not a local go.work.

FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOWORK=off go build -trimpath -ldflags="-s -w" -o /openpersona-cloud ./cmd/openpersona-cloud

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 op && mkdir -p /home/op/packs && chown op /home/op/packs
COPY --from=build /openpersona-cloud /usr/local/bin/openpersona-cloud
USER op
WORKDIR /home/op
EXPOSE 8080
# The schema is created or upgraded on every start (migrations are idempotent).
ENTRYPOINT ["/bin/sh", "-c", "openpersona-cloud registry migrate && exec openpersona-cloud serve -addr :8080 -packs /home/op/packs"]
