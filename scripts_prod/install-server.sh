#!/usr/bin/env bash
# =============================================================================
# One-time Ubuntu server setup — shared by every project and environment (PRE and PRO).
# Supports Ubuntu 22.04, 24.04 and 26.04 LTS. Idempotent: safe to run again (e.g. to update
# the deploy gate after a git pull).
#
# Copy the whole scripts_prod folder and run as root, over SSH:
#
#   scp -r scripts_prod ubuntu@<IP>:~          (from your PC)
#   sudo ADMIN_USER=ubuntu bash ~/scripts_prod/install-server.sh
#
# Then:  /opt/edge/.env + edge-up.sh   →   sudo bash add-project.sh <name> <pre|pro> "<pubkey>"
#
# Required:
#   ADMIN_USER   Your own sudo user (OVH: ubuntu). MUST already log in with an SSH key,
#                because password login is turned off.
# Optional:
#   SSH_PORT=22  TZ=Europe/Madrid  SWAP_GB=2
#
# Guide: docs/deployment/SHARED_SERVER.md
# =============================================================================

set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
export NEEDRESTART_MODE=a

SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
EDGE_DIR=/opt/edge
DEPLOY_USER=deploy
SSH_PORT="${SSH_PORT:-22}"
TZ_NAME="${TZ:-Europe/Madrid}"
SWAP_GB="${SWAP_GB:-2}"
ADMIN_USER="${ADMIN_USER:-${SUDO_USER:-}}"

# ── Output helpers ────────────────────────────────────────────────────────────
GREEN="\033[0;32m"; YELLOW="\033[1;33m"; RED="\033[0;31m"; RESET="\033[0m"
ok()   { echo -e "${GREEN}✅  $*${RESET}"; }
warn() { echo -e "${YELLOW}⚠️   $*${RESET}"; }
err()  { echo -e "${RED}❌  $*${RESET}" >&2; exit 1; }
step() { echo -e "\n${YELLOW}── $* ──${RESET}"; }

# =============================================================================
step "1/13 Pre-flight checks"
# =============================================================================
[ "$EUID" -eq 0 ] || err "Run as root: sudo ADMIN_USER=ubuntu bash $0"

# shellcheck disable=SC1091
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || err "This script is for Ubuntu (found: ${ID:-unknown})"
case "${VERSION_ID:-}" in
  22.04|24.04|26.04) ok "Ubuntu ${VERSION_ID} (${VERSION_CODENAME})" ;;
  *) warn "Ubuntu ${VERSION_ID} is not tested; continuing" ;;
esac

for f in server/deploy-gate server/deploy-backup edge/docker-compose.yml edge/.env.example edge/edge-up.sh; do
  [ -f "$SCRIPT_DIR/$f" ] || err "Missing $SCRIPT_DIR/$f — copy the whole scripts_prod folder (scp -r scripts_prod …)"
done
[[ "$SSH_PORT" =~ ^[0-9]+$ ]] || err "SSH_PORT must be a number"

[ -n "$ADMIN_USER" ] && [ "$ADMIN_USER" != "root" ] \
  || err "Set ADMIN_USER to your own sudo user (OVH images: ubuntu)"
id "$ADMIN_USER" &>/dev/null || err "User '$ADMIN_USER' does not exist"

# Lockout guard: password and root login are about to be disabled, and deploy keys cannot
# open a shell. The admin user must already log in with a key.
ADMIN_HOME="$(getent passwd "$ADMIN_USER" | cut -d: -f6)"
if [ ! -s "$ADMIN_HOME/.ssh/authorized_keys" ]; then
  err "$ADMIN_USER has no SSH key in $ADMIN_HOME/.ssh/authorized_keys.
     From your PC run:  ssh-copy-id $ADMIN_USER@<server>   (or add it in the OVH panel)
     then run this script again. Aborting so you are not locked out."
fi
ok "Admin user '$ADMIN_USER' has an SSH key"

# Ubuntu 26.04 ships Rust coreutils (uutils) for most tools. Check the flags these scripts use.
SELFTEST="$(mktemp -d)"
if install -d -m 750 -o root -g root "$SELFTEST/a" \
   && [ "$(stat -c %a "$SELFTEST/a")" = "750" ] \
   && date -Is >/dev/null \
   && touch -t 200001010000 "$SELFTEST/old" \
   && [ "$(find "$SELFTEST" -maxdepth 1 -name old -mtime +7 | wc -l)" -eq 1 ]; then
  ok "coreutils self-test passed"
  rm -rf "$SELFTEST"
else
  rm -rf "$SELFTEST"
  err "coreutils self-test failed (Rust coreutils?). Switch to GNU coreutils and re-run:
     sudo apt install coreutils-from-gnu coreutils-from-uutils- --allow-remove-essential"
fi

# =============================================================================
step "2/13 System update and base packages"
# =============================================================================
apt-get update -y
apt-get -o Dpkg::Options::="--force-confold" upgrade -y
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg jq htop ufw fail2ban python3-systemd \
  unattended-upgrades apt-listchanges chrony needrestart logrotate cron apache2-utils
timedatectl set-timezone "$TZ_NAME" || warn "Could not set timezone $TZ_NAME"
systemctl enable --now chrony >/dev/null 2>&1 || true
ok "Packages installed, timezone $TZ_NAME, time sync on"

# =============================================================================
step "3/13 Swap"
# =============================================================================
if [ -n "$(swapon --show --noheadings)" ]; then
  ok "Swap already present"
elif [ "$SWAP_GB" -gt 0 ]; then
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ok "Swap file of ${SWAP_GB} GB created"
fi

# =============================================================================
step "4/13 Docker CE (official repository)"
# =============================================================================
if ! command -v docker &>/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  DOCKER_SUITE="$VERSION_CODENAME"
  if ! curl -fsI "https://download.docker.com/linux/ubuntu/dists/${DOCKER_SUITE}/Release" >/dev/null; then
    warn "Docker has no packages for '${DOCKER_SUITE}' yet; using 'noble' (24.04)"
    DOCKER_SUITE=noble
  fi
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu ${DOCKER_SUITE} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  ok "Docker installed (${DOCKER_SUITE})"
else
  ok "Docker already installed ($(docker --version))"
fi

# Merge our settings into daemon.json (keeps anything already there).
mkdir -p /etc/docker
[ -s /etc/docker/daemon.json ] || echo '{}' > /etc/docker/daemon.json
DOCKER_SETTINGS='{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" },
  "live-restore": true,
  "no-new-privileges": true,
  "userland-proxy": false
}'
NEW_DAEMON="$(jq -s '.[0] * .[1]' /etc/docker/daemon.json <(echo "$DOCKER_SETTINGS"))"
if [ "$NEW_DAEMON" != "$(jq . /etc/docker/daemon.json)" ]; then
  echo "$NEW_DAEMON" > /etc/docker/daemon.json
  systemctl restart docker
  ok "daemon.json updated (log rotation, live-restore, no-new-privileges)"
else
  ok "daemon.json already up to date"
fi
systemctl enable --now docker >/dev/null

# =============================================================================
step "5/13 Deploy user"
# =============================================================================
if ! id "$DEPLOY_USER" &>/dev/null; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
  ok "User '$DEPLOY_USER' created"
fi
passwd -l "$DEPLOY_USER" >/dev/null # no password login, ever
usermod -aG docker "$DEPLOY_USER"
# Not in sudo. NOTE: the docker group is equivalent to root, which is why every deploy key
# is locked to deploy-gate (see add-project.sh).

DEPLOY_HOME="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
install -d -m 755 -o root -g root "$DEPLOY_HOME/.ssh"
# Root-owned so the deploy user cannot change its own keys. Keys are added by add-project.sh;
# existing lines are kept when this script runs again.
touch "$DEPLOY_HOME/.ssh/authorized_keys"
chown root:root "$DEPLOY_HOME/.ssh/authorized_keys"
chmod 644 "$DEPLOY_HOME/.ssh/authorized_keys"
ok "Deploy user ready (keys: add-project.sh)"

# =============================================================================
step "6/13 Deploy gate and backup tool"
# =============================================================================
install -d -m 755 -o root -g root /etc/deploy-gate
install -m 755 -o root -g root "$SCRIPT_DIR/server/deploy-gate" /usr/local/bin/deploy-gate
install -m 755 -o root -g root "$SCRIPT_DIR/server/deploy-backup" /usr/local/bin/deploy-backup
install -m 755 -o root -g root "$SCRIPT_DIR/add-project.sh" /usr/local/sbin/add-project
ok "deploy-gate, deploy-backup and add-project installed"

# =============================================================================
step "7/13 Edge stack (/opt/edge: Traefik, socket proxy, pgAdmin)"
# =============================================================================
docker network inspect edge >/dev/null 2>&1 || docker network create edge >/dev/null
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$EDGE_DIR"
install -m 640 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$SCRIPT_DIR/edge/docker-compose.yml" "$EDGE_DIR/docker-compose.yml"
install -m 640 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$SCRIPT_DIR/edge/.env.example" "$EDGE_DIR/.env.example"
install -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$SCRIPT_DIR/edge/edge-up.sh" "$EDGE_DIR/edge-up.sh"
ok "Network 'edge' and $EDGE_DIR ready"

# =============================================================================
step "8/13 Firewall (UFW)"
# =============================================================================
# No `ufw --force reset`: re-running keeps any rule you added by hand.
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw limit "${SSH_PORT}/tcp" comment 'SSH (rate limited)' >/dev/null
ufw allow 80/tcp  comment 'HTTP (Lets Encrypt + redirect)' >/dev/null
ufw allow 443/tcp comment 'HTTPS' >/dev/null
ufw --force enable >/dev/null
ok "UFW: deny incoming; allow ${SSH_PORT} (limited), 80, 443"
warn "Docker-published ports bypass UFW: only the edge Traefik may publish ports"

# =============================================================================
step "9/13 SSH hardening"
# =============================================================================
# A drop-in named 00-* is read BEFORE the cloud-init 50-cloud-init.conf that turns
# PasswordAuthentication on, and sshd keeps the first value it reads.
cat > /etc/ssh/sshd_config.d/00-server-hardening.conf <<EOF
# Managed by install-server.sh
Port ${SSH_PORT}
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
PubkeyAuthentication yes
PermitRootLogin no
MaxAuthTries 3
MaxSessions 4
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding local
ClientAliveInterval 300
ClientAliveCountMax 2
AllowUsers ${ADMIN_USER} ${DEPLOY_USER}
EOF
chmod 644 /etc/ssh/sshd_config.d/00-server-hardening.conf
rm -f /etc/ssh/sshd_config.d/00-rutamigo-hardening.conf # name used by an earlier version
mkdir -p /run/sshd
sshd -t || err "sshd config test failed; nothing was restarted"

# Ubuntu 24.04+ uses socket activation: the port lives in ssh.socket.
if [ "$SSH_PORT" != "22" ] && systemctl is-enabled ssh.socket &>/dev/null; then
  install -d /etc/systemd/system/ssh.socket.d
  printf '[Socket]\nListenStream=\nListenStream=%s\n' "$SSH_PORT" \
    > /etc/systemd/system/ssh.socket.d/override.conf
  systemctl daemon-reload
  systemctl restart ssh.socket
fi
systemctl restart ssh 2>/dev/null || systemctl restart sshd

# Capture first, then grep: `sshd -T | grep -q` fails under pipefail (grep exits early,
# sshd gets SIGPIPE) even when the line is there.
SSHD_EFFECTIVE="$(sshd -T)"
SSHD_SUMMARY="$(grep -iE '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) ' <<<"$SSHD_EFFECTIVE" || true)"
grep -qi '^passwordauthentication no' <<<"$SSHD_EFFECTIVE" \
  || err "PasswordAuthentication is still on. Effective values:
$SSHD_SUMMARY
     Check: grep -Rni PasswordAuthentication /etc/ssh/sshd_config /etc/ssh/sshd_config.d/"
grep -qi '^permitrootlogin no' <<<"$SSHD_EFFECTIVE" \
  || err "PermitRootLogin is still on. Effective values:
$SSHD_SUMMARY"
ok "SSH: keys only, no root, AllowUsers ${ADMIN_USER} ${DEPLOY_USER}, port ${SSH_PORT}"
warn "Keep this session open and test a NEW login in another terminal before logging out"

# =============================================================================
step "10/13 fail2ban"
# =============================================================================
cat > /etc/fail2ban/jail.local <<EOF
[DEFAULT]
bantime  = 1d
findtime = 10m
maxretry = 3
ignoreip = 127.0.0.1/8 ::1
backend  = systemd

[sshd]
enabled = true
port    = ${SSH_PORT}

# Repeat offenders: banned for a week.
[recidive]
enabled  = true
backend  = auto
logpath  = /var/log/fail2ban.log
bantime  = 1w
findtime = 1d
maxretry = 3
EOF
systemctl enable fail2ban >/dev/null
systemctl restart fail2ban
ok "fail2ban: sshd (1 day) + recidive (1 week)"

# =============================================================================
step "11/13 Kernel network hardening (sysctl)"
# =============================================================================
# ip_forward is left alone: Docker needs it.
cat > /etc/sysctl.d/99-server-hardening.conf <<'EOF'
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_source_route = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.icmp_echo_ignore_broadcasts = 1
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
vm.swappiness = 10
EOF
sysctl --system >/dev/null
ok "sysctl hardening applied"

# =============================================================================
step "12/13 Automatic security updates"
# =============================================================================
cat > /etc/apt/apt.conf.d/50unattended-upgrades <<'EOF'
Unattended-Upgrade::Allowed-Origins {
    "${distro_id}:${distro_codename}";
    "${distro_id}:${distro_codename}-security";
    "${distro_id}ESMApps:${distro_codename}-apps-security";
    "${distro_id}ESM:${distro_codename}-infra-security";
};
Unattended-Upgrade::Package-Blacklist {};
Unattended-Upgrade::AutoFixInterruptedDpkg "true";
Unattended-Upgrade::MinimalSteps "true";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-New-Unused-Dependencies "true";
Unattended-Upgrade::Remove-Unused-Dependencies "false";
Unattended-Upgrade::Automatic-Reboot "false";
EOF
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Download-Upgradeable-Packages "1";
APT::Periodic::AutocleanInterval "7";
APT::Periodic::Unattended-Upgrade "1";
EOF
systemctl enable --now unattended-upgrades >/dev/null
ok "Unattended security upgrades on (no automatic reboot)"

# =============================================================================
step "13/13 Housekeeping"
# =============================================================================
cat > /etc/cron.d/deploy-housekeeping <<EOF
# Managed by install-server.sh
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Sundays 04:00: remove images unused for 7+ days (running ones are kept)
0 4 * * 0 ${DEPLOY_USER} docker image prune -af --filter until=168h >/dev/null 2>&1
EOF
chmod 644 /etc/cron.d/deploy-housekeeping
rm -f /etc/cron.d/rutamigo # replaced by deploy-housekeeping + deploy-projects

cat > /etc/logrotate.d/deploy-projects <<EOF
/opt/*/logs/*.log {
    weekly
    rotate 8
    compress
    missingok
    notifempty
    su ${DEPLOY_USER} ${DEPLOY_USER}
    create 0640 ${DEPLOY_USER} ${DEPLOY_USER}
}
EOF
rm -f /etc/logrotate.d/rutamigo
ok "Weekly image prune, log rotation for /opt/*/logs"

# =============================================================================
# Summary
# =============================================================================
PUBLIC_IP="$(curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
echo ""
echo -e "${GREEN}════════════════════ Server ready ════════════════════${RESET}"
echo ""
echo "Next steps:"
echo "  1. In ANOTHER terminal, check you can still log in:  ssh ${ADMIN_USER}@${PUBLIC_IP}"
echo "  2. Edge (Traefik + pgAdmin) for this server:"
echo "       sudo -u ${DEPLOY_USER} cp ${EDGE_DIR}/.env.example ${EDGE_DIR}/.env"
echo "       sudo -u ${DEPLOY_USER} nano ${EDGE_DIR}/.env && sudo chmod 600 ${EDGE_DIR}/.env"
echo "       sudo -u ${DEPLOY_USER} ${EDGE_DIR}/edge-up.sh"
echo "  3. One project per deploy key (pre on this server):"
echo "       sudo add-project rutamigo pre \"ssh-ed25519 AAAA… github-actions-rutamigo-pre\""
echo "  4. GitHub repo → Settings → Secrets and variables → Actions (see FEATURE_DEPLOY.md)."
echo "       PRE_HOST=${PUBLIC_IP}   PRE_SSH_KNOWN_HOSTS = output of: ssh-keyscan -p ${SSH_PORT} ${PUBLIC_IP}"
echo ""
