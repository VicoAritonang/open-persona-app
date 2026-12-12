#!/bin/sh
# Installs openpersona-cloud on an Ubuntu or Amazon Linux 2023 EC2 instance
# (t3.small is enough). Build the binary on your machine first, from backend/:
#   GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o deploy/aws/ec2/openpersona-cloud ./cmd/openpersona-cloud
# copy it and this directory to the instance, then run:
#   sudo DOMAIN=stream.example.com ./install.sh
# DOMAIN is the hostname Caddy gets a certificate for; several may be given,
# comma-separated, e.g. while moving from one name to another. Without a
# domain, use the instance's sslip.io name, e.g. 52-76-88-87.sslip.io. Safe
# to re-run: it upgrades the binary and keeps /etc/openpersona/openpersona.env.
set -eu
cd "$(dirname "$0")"

# Swap: a t3.small has 2 GB and none by default; 2 GB of swap absorbs
# spikes (several packs opening at once) instead of the OOM killer.
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ]; then
	fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
	grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
	sysctl -q vm.swappiness=10 && echo 'vm.swappiness=10' >/etc/sysctl.d/90-openpersona.conf
fi

install -m 0755 openpersona-cloud /usr/local/bin/openpersona-cloud
id openpersona >/dev/null 2>&1 || useradd --system --home /var/cache/openpersona --shell /usr/sbin/nologin openpersona
install -d -m 0750 -o root -g openpersona /etc/openpersona
[ -f /etc/openpersona/openpersona.env ] || install -m 0640 -o root -g openpersona openpersona.env.example /etc/openpersona/openpersona.env
install -m 0644 openpersona.service /etc/systemd/system/openpersona.service
systemctl daemon-reload
systemctl enable openpersona >/dev/null 2>&1
systemctl restart openpersona

# Caddy: TLS and the reverse proxy.
if ! command -v caddy >/dev/null 2>&1; then
	if command -v apt-get >/dev/null 2>&1; then
		# Caddy's own repository: the distribution's package lags years behind.
		export DEBIAN_FRONTEND=noninteractive
		apt-get install -yq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
		curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
		curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt >/etc/apt/sources.list.d/caddy-stable.list
		apt-get update -q && apt-get install -yq caddy
	else
		dnf install -yq 'dnf-command(copr)' && dnf copr enable -yq @caddy/caddy && dnf install -yq caddy
	fi
fi
if [ -n "${DOMAIN:-}" ]; then
	sed "s/^stream.example.com {/$(echo "$DOMAIN" | sed 's/ *, */, /g') {/" Caddyfile >/etc/caddy/Caddyfile
	caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
	systemctl enable caddy >/dev/null 2>&1
	systemctl reload-or-restart caddy
fi

systemctl --no-pager --lines=5 status openpersona || true
echo "Settings: /etc/openpersona/openpersona.env (then: systemctl restart openpersona)"
[ -n "${DOMAIN:-}" ] && echo "Serving https://$DOMAIN" || echo "No DOMAIN given: Caddy is installed but not configured"
