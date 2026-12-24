# Putting ki-ide.com online

AIDE's download page is a folder of plain files. It runs on the server that also hosts JobScanner, as a second site in the
web server there, Caddy. Both sites have their own name, files and certificate.

## Once

1. **Point the names to the server.** `ki-ide.com` and `www.ki-ide.com` each need an A record with the server's address,
   the same one that JobScanner's domain has. On Cloudflare, both are "DNS only". Wait until `dig +short ki-ide.com` shows it,
   because Caddy asks for the certificates right after step 4.
2. **Let JobScanner's setup keep this site.** Its `provision.sh` writes `/etc/caddy/Caddyfile` anew each time. So this line goes
   at the end of `deploy/linux/Caddyfile` in the JobScanner repository. Step 4 adds it on the server:

       import /etc/caddy/sites/*.caddy

   Without any file in that folder, Caddy only notes that it is empty.
3. **Copy the page**, as described below.
4. **Add the site**, as root on the server:

       cp -p /etc/caddy/Caddyfile /root/Caddyfile.before-ki-ide
       tail -c1 /etc/caddy/Caddyfile | grep -q . && echo >> /etc/caddy/Caddyfile
       echo 'import /etc/caddy/sites/*.caddy' >> /etc/caddy/Caddyfile
       install -D -m 0644 ki-ide.caddy /etc/caddy/sites/ki-ide.caddy
       set -a; . /etc/jobscanner/caddy.env; set +a
       caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && systemctl reload caddy

   A reload doesn't interrupt JobScanner. To undo it, put the copy back and reload again.

## For each new version

Put the new version number into `package.json`, and then:

    npm run package:mac
    npm run site
    COPYFILE_DISABLE=1 tar -C dist/site -cf - . | ssh root@SERVER 'set -e
      new=/srv/ki-ide-$(date +%Y%m%d-%H%M%S); mkdir "$new"
      tar -C "$new" --no-same-owner -xf -
      chmod -R u=rwX,go=rX "$new"; ln -sfn "$new" /srv/ki-ide'

`/srv/ki-ide` points to the newest copy, so going back is one `ln -sfn` to the one before. Each copy takes about 130 MB. Delete
old ones by hand.

## Check it

    curl -sI https://ki-ide.com/ | head -1                 # 200
    curl -sI https://www.ki-ide.com/ | grep -i location    # https://ki-ide.com/
    curl -sf https://JOBSCANNER-DOMAIN/healthz             # ok

Then download AIDE from the page on a Mac and open it. A build that is only signed for local use needs "Open Anyway" there,
which the page explains. With an Apple Developer ID that step goes away, and so does its text in `site/index.html`.
