#!/bin/bash
# Adds AIDE's site to the server's Caddy, next to the one that is there. Run it as root, in the folder with ki-ide.caddy.
# Caddy takes the new setup only if all of it is valid. If anything goes wrong, the files are put back as they were.
# It can be run again, for a new ki-ide.caddy or after JobScanner's provision.sh.
set -euo pipefail

main=/etc/caddy/Caddyfile
site=/etc/caddy/sites/ki-ide.caddy
line='import /etc/caddy/sites/*.caddy'
new="$(dirname "$0")/ki-ide.caddy"
for file in "$new" "$main" /etc/jobscanner/caddy.env /srv/ki-ide/index.html; do
  [ -r "$file" ] || { echo "There is no $file, so nothing was changed." >&2; exit 1; }
done

kept="/root/caddy-before-ki-ide-$(date +%Y%m%d-%H%M%S)"
mkdir "$kept"
cp -p "$main" "$kept/Caddyfile"
[ ! -e "$site" ] || cp -p "$site" "$kept/ki-ide.caddy"
put_back() {
  trap - EXIT
  cp -p "$kept/Caddyfile" "$main"
  if [ -e "$kept/ki-ide.caddy" ]; then cp -p "$kept/ki-ide.caddy" "$site"; else rm -f "$site"; fi
  echo "That didn't work. The files are as they were, and Caddy goes on with the setup it had." >&2
}
trap put_back EXIT

install -D -m 0644 "$new" "$site"
if ! grep -qxF "$line" "$main"; then
  [ -z "$(tail -c1 "$main")" ] || echo >> "$main"
  echo "$line" >> "$main"
fi
# The main file reads its names from here, as it does when the service starts.
(set -a; . /etc/jobscanner/caddy.env; set +a; caddy validate --config "$main" --adapter caddyfile)
systemctl reload caddy

trap - EXIT
echo "ki-ide.com is on. The files from before are in $kept."
