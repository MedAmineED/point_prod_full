#!/usr/bin/env bash
# pull-prod.sh — copy the production database into the local one, for realistic tests.
#
#   tools/db/pull-prod.sh            dump prod (read-only), download, replace the local database
#   tools/db/pull-prod.sh --dump-only  only produce the local dump file
#
# Production is reached through tools/bridge/server.sh (its .env). Credentials are read from the
# DATABASE_URL of each side's api/.env and never printed. The local database is backed up to
# tmp/db-backups before being replaced. Production is never written to.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BRIDGE="$ROOT/tools/bridge/server.sh"
REMOTE_APP="${REMOTE_APP:-/var/www/point-prod}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOCAL_DIR="$ROOT/tmp/db-backups"
mkdir -p "$LOCAL_DIR"

# Prints "user password host port database" for a mysql:// URL, decoding percent-escapes.
url_parts() {
  node -e '
    const u = new URL(process.argv[1]);
    const d = (s) => decodeURIComponent(s);
    console.log([d(u.username), d(u.password), u.hostname, u.port || "3306", u.pathname.replace(/^\//, "")].join("\t"));
  ' "$1"
}

echo "1/4 dumping production database (read-only, single transaction)…"
"$BRIDGE" run "set -euo pipefail
  url=\$(grep -E '^DATABASE_URL=' $REMOTE_APP/api/.env | cut -d= -f2- | tr -d '\"')
  IFS=\$'\t' read -r user pass host port db < <(node -e '
    const u = new URL(process.argv[1]); const d = (s) => decodeURIComponent(s);
    console.log([d(u.username), d(u.password), u.hostname, u.port || \"3306\", u.pathname.replace(/^\\//, \"\")].join(\"\\t\"));
  ' \"\$url\")
  MYSQL_PWD=\"\$pass\" mariadb-dump --single-transaction --quick --no-tablespaces --triggers -h \"\$host\" -P \"\$port\" -u \"\$user\" \"\$db\" | gzip > /tmp/point-prod-$STAMP.sql.gz
  ls -la /tmp/point-prod-$STAMP.sql.gz"

echo "2/4 downloading…"
"$BRIDGE" download "/tmp/point-prod-$STAMP.sql.gz" "$LOCAL_DIR/prod-$STAMP.sql.gz"
"$BRIDGE" run "rm -f /tmp/point-prod-$STAMP.sql.gz"
echo "    saved $LOCAL_DIR/prod-$STAMP.sql.gz"

if [[ "${1:-}" == "--dump-only" ]]; then exit 0; fi

url="$(grep -E '^DATABASE_URL=' "$ROOT/api/.env" | cut -d= -f2- | tr -d '"')"
IFS=$'\t' read -r user pass host port db < <(url_parts "$url")
case "$host" in localhost|127.0.0.1|::1) ;; *) echo "Refusing: local DATABASE_URL points to $host, not localhost" >&2; exit 1 ;; esac

echo "3/4 backing up local database $db…"
MYSQL_PWD="$pass" mysqldump --single-transaction --quick --no-tablespaces -h "$host" -P "$port" -u "$user" "$db" 2>/dev/null | gzip > "$LOCAL_DIR/local-$STAMP.sql.gz" || echo "    (local database was empty or absent)"

echo "4/4 replacing local database $db with production data…"
MYSQL_PWD="$pass" mysql -h "$host" -P "$port" -u "$user" -e "DROP DATABASE IF EXISTS \`$db\`; CREATE DATABASE \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gunzip -c "$LOCAL_DIR/prod-$STAMP.sql.gz" | MYSQL_PWD="$pass" mysql -h "$host" -P "$port" -u "$user" "$db"
MYSQL_PWD="$pass" mysql -h "$host" -P "$port" -u "$user" -N -e "SELECT table_name, table_rows FROM information_schema.tables WHERE table_schema='$db' ORDER BY table_name"
echo "Done. Apply any newer local migrations with: npm run api:migrate"
