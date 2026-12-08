#!/usr/bin/env bash
set -euo pipefail
umask 077

if (( $# > 1 )); then
  echo "Usage: npm run deploy -- [commit|--working-tree]" >&2
  exit 2
fi

cd "$(git rev-parse --show-toplevel)"
config_dir="${XDG_CONFIG_HOME:-$HOME/.config}"
state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/email-butler"
releases_dir="$state_dir/releases"
service=email-butler.service
base_url=http://127.0.0.1:24672
source_ref=${1:-HEAD}

if [[ ! -r "$config_dir/email-butler/environment" ]]; then
  echo "Create $config_dir/email-butler/environment before deploying." >&2
  exit 1
fi

mkdir -p "$releases_dir" "$state_dir/backups"
exec 9>"$state_dir/deploy.lock"
if ! flock --exclusive --nonblock 9; then
  echo "Another Email Butler deployment is in progress." >&2
  exit 1
fi

if [[ $source_ref == --working-tree ]]; then
  label="$(git rev-parse --short HEAD)-working"
else
  commit="$(git rev-parse --verify --end-of-options "$source_ref^{commit}")"
  label=${commit:0:12}
fi

release="$(mktemp -d "$releases_dir/$label.XXXXXX")"
pending_link="$state_dir/.release-link"
cleanup() {
  rm -f -- "$pending_link"
  if [[ "$(readlink "$state_dir/current" || true)" != "$release" ]]; then
    rm -rf -- "$release"
  fi
}
trap cleanup EXIT

if [[ $source_ref == --working-tree ]]; then
  git ls-files -z --cached --others --exclude-standard |
    while IFS= read -r -d '' file; do
      case "$file" in
        .env.example) ;;
        .env*) continue ;;
      esac
      if [[ -f $file || -L $file ]]; then
        printf '%s\0' "$file"
      fi
    done |
    tar --null -T - -cf - |
    tar -xf - -C "$release"
else
  git archive "$commit" |
    tar --exclude='.env' --exclude='.env.*' -xf - -C "$release"
fi

cd "$release"
if [[ "$(node --version)" != "v$(cat .nvmrc)" ]]; then
  echo "Select Node $(cat .nvmrc) in your shell before deploying this revision." >&2
  exit 1
fi
mkdir .release-bin
cp --reflink=auto -- "$(command -v node)" .release-bin/node
export PATH="$release/.release-bin:$PATH"
npm ci --no-audit --no-fund
npm run check
npm run build

database="$state_dir/data/email-butler.db"
backup="$state_dir/backups/${release##*/}.db"
schema_version() {
  if [[ -f $database ]]; then
    node --input-type=module - "$database" <<'NODE'
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2], { readOnly: true });
console.log(db.prepare("PRAGMA user_version").get().user_version);
db.close();
NODE
  fi
}

old_schema="$(schema_version)"
if [[ -f $database ]]; then
  node --input-type=module - "$database" "$backup" <<'NODE'
import { backup, DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2], { readOnly: true });
await backup(db, process.argv[3]);
db.close();
NODE
fi

set_release_link() {
  ln -s "$1" "$pending_link"
  mv -Tf -- "$pending_link" "$state_dir/$2"
}

install_service() {
  install -Dm0644 "$1/deploy/email-butler.service" "$config_dir/systemd/user/$service"
  systemctl --user daemon-reload
}

healthy() {
  for (( attempt=0; attempt<20; attempt++ )); do
    if systemctl --user is-active --quiet "$service" &&
      curl --noproxy '*' --fail --silent --max-time 2 "$base_url/" >/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

old_release="$(readlink "$state_dir/current" || true)"
old_previous="$(readlink "$state_dir/previous" || true)"
install_service "$release"
set_release_link "$release" current
if systemctl --user restart "$service" && healthy; then
  systemctl --user enable "$service"
  if [[ -n $old_release ]]; then
    set_release_link "$old_release" previous
  fi
  if [[ ${old_previous%/*} == "$releases_dir" && ${old_previous##*/} =~ ^[0-9a-f]{7,12}(-working)?\.[[:alnum:]]{6}$ && $old_previous != "$old_release" ]]; then
    rm -rf -- "$old_previous"
  fi
  echo "Email Butler deployed from $source_ref."
  exit 0
fi

echo "The new release failed its health check." >&2
systemctl --user stop "$service"
if [[ -n $old_release && "$(schema_version)" == "$old_schema" ]]; then
  install_service "$old_release"
  set_release_link "$old_release" current
  if systemctl --user restart "$service" && healthy; then
    echo "The previous release is serving again." >&2
  fi
elif [[ -z $old_release ]]; then
  rm -f -- "$state_dir/current"
else
  echo "The database schema changed. The service is stopped; the backup is $backup." >&2
fi
journalctl --user-unit="$service" --lines=20 --no-pager >&2 || true
exit 1
