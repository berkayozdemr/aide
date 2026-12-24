#!/bin/bash
# Adds AIDE's site to the server's Caddy, next to the one that is there. Run it as root, with ki-ide.caddy in the same folder.
# It tries the new setup on a copy first, and only puts the files in place if all of it is valid. If Caddy then doesn't take
# it, they are put back. It can be run again, for a new ki-ide.caddy or after JobScanner's provision.sh.
set -euo pipefail
umask 022

live=/etc/caddy
new="$(dirname "$0")/ki-ide.caddy"
for file in "$new" "$live/Caddyfile" /etc/jobscanner/caddy.env /srv/ki-ide/index.html; do
  [ -r "$file" ] || { echo "There is no $file, so nothing was changed." >&2; exit 1; }
done
exec 9> /run/ki-ide-add-site.lock
flock -n 9 || { echo "It is already running, so this one changed nothing." >&2; exit 1; }

kept="/root/caddy-before-ki-ide-$(date +%Y%m%d-%H%M%S)"
mkdir "$kept"
cp -a "$live/." "$kept"

next="$(mktemp -d)"
trap 'rm -rf "$next"' EXIT
cp -a "$live/." "$next"
install -D -m 0644 "$new" "$next/sites/ki-ide.caddy"
if ! grep -qE '^[[:space:]]*import[[:space:]]+(/etc/caddy/)?sites/\*\.caddy([[:space:]]|$)' "$next/Caddyfile"; then
  [ -z "$(tail -c1 "$next/Caddyfile")" ] || echo >> "$next/Caddyfile"
  echo 'import /etc/caddy/sites/*.caddy' >> "$next/Caddyfile"
fi
sed "s#/etc/caddy/sites/#$next/sites/#" "$next/Caddyfile" > "$next/Caddyfile.try"
# The names in the main file come from here, as they do when the service starts.
if ! (set -a; . /etc/jobscanner/caddy.env; set +a; caddy validate --config "$next/Caddyfile.try" --adapter caddyfile); then
  echo "The new setup isn't valid, so nothing was changed." >&2
  exit 1
fi

# Each file changes in one go, and the site comes first. So the files on the disk are valid at every moment.
put() { cp -p "$1" "$2.new"; mv -f "$2.new" "$2"; }
trap '' INT TERM HUP
mkdir -p "$live/sites"
put "$next/sites/ki-ide.caddy" "$live/sites/ki-ide.caddy"
put "$next/Caddyfile" "$live/Caddyfile"
if ! systemctl reload caddy; then
  put "$kept/Caddyfile" "$live/Caddyfile"
  if [ -e "$kept/sites/ki-ide.caddy" ]; then put "$kept/sites/ki-ide.caddy" "$live/sites/ki-ide.caddy"; else rm -f "$live/sites/ki-ide.caddy"; fi
  echo "Caddy didn't take it. The files are as they were, and Caddy goes on with the setup it had." >&2
  exit 1
fi
echo "ki-ide.com is on. The files from before are in $kept."
