#!/usr/bin/env bash
# server.sh — SSH wrapper so Claude Code can manage a remote server.
# Credentials are read from .env (never printed). Usage:
#   ./server.sh test
#   ./server.sh run "systemctl status nginx"
#   ./server.sh upload ./local.conf /etc/app/local.conf
#   ./server.sh download /var/log/syslog ./syslog
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$DIR/.env}"

[[ -f "$ENV_FILE" ]] || { echo "Missing $ENV_FILE (copy .env.example)" >&2; exit 1; }

# Parse .env without executing it; only SSH_* keys are accepted.
while IFS='=' read -r key val; do
  [[ "$key" =~ ^[[:space:]]*# || -z "$key" ]] && continue
  key="${key//[[:space:]]/}"
  [[ "$key" == SSH_* ]] || continue
  val="${val%\"}"; val="${val#\"}"; val="${val%\'}"; val="${val#\'}"
  export "$key=$val"
done < "$ENV_FILE"

: "${SSH_HOST:?SSH_HOST not set in .env}"
: "${SSH_USER:?SSH_USER not set in .env}"
SSH_PORT="${SSH_PORT:-22}"

OPTS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10
      -o ControlMaster=auto -o ControlPersist=60
      -o "ControlPath=${TMPDIR:-/tmp}/ssh-bridge-%r@%h:%p")
SCP_OPTS=(-P "$SSH_PORT" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10)
PREFIX=()

if [[ -n "${SSH_KEY_PATH:-}" ]]; then
  KEY="${SSH_KEY_PATH/#\~/$HOME}"
  OPTS+=(-i "$KEY" -o BatchMode=yes -o IdentitiesOnly=yes)
  SCP_OPTS+=(-i "$KEY" -o BatchMode=yes -o IdentitiesOnly=yes)
elif [[ -n "${SSH_PASSWORD:-}" ]]; then
  command -v sshpass >/dev/null || { echo "Password auth needs sshpass (apt install sshpass)" >&2; exit 1; }
  export SSHPASS="$SSH_PASSWORD"
  PREFIX=(sshpass -e)
else
  echo "Set SSH_KEY_PATH or SSH_PASSWORD in .env" >&2; exit 1
fi

TARGET="$SSH_USER@$SSH_HOST"
cmd="${1:-}"; shift || true

case "$cmd" in
  test)     "${PREFIX[@]}" ssh "${OPTS[@]}" "$TARGET" 'echo "connected as $(whoami) on $(hostname)"' ;;
  run)      [[ $# -ge 1 ]] || { echo "usage: run \"<command>\"" >&2; exit 1; }
            "${PREFIX[@]}" ssh "${OPTS[@]}" "$TARGET" "$@" ;;
  upload)   [[ $# -eq 2 ]] || { echo "usage: upload <local> <remote>" >&2; exit 1; }
            "${PREFIX[@]}" scp -r "${SCP_OPTS[@]}" "$1" "$TARGET:$2" ;;
  download) [[ $# -eq 2 ]] || { echo "usage: download <remote> <local>" >&2; exit 1; }
            "${PREFIX[@]}" scp -r "${SCP_OPTS[@]}" "$TARGET:$1" "$2" ;;
  *)        echo "usage: $0 {test|run <cmd>|upload <local> <remote>|download <remote> <local>}" >&2; exit 1 ;;
esac
