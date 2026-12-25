# Putting ki-ide.com online

AIDE's download page is a folder of plain files. It runs on the server that also hosts JobScanner, as a second site in the
web server there, Caddy. Both sites have their own name, files and certificate.

## Once

`SERVER` stands for the server's address. The commands run on the Mac, in the folder of this repository.

1. **Point the names to the server.** `ki-ide.com` and `www.ki-ide.com` each need an A record with the server's address,
   the same one that JobScanner's domain has. On Cloudflare, both are "DNS only". Wait until `dig +short ki-ide.com` shows it,
   because Caddy asks for the certificates right after step 4.
2. **Let JobScanner's setup keep this site.** Its `provision.sh` writes `/etc/caddy/Caddyfile` anew each time. So this line goes
   at the end of `deploy/linux/Caddyfile` in the JobScanner repository. As long as the folder is empty, Caddy only notes that.

       import /etc/caddy/sites/*.caddy

3. **Copy the page**, as described below.
4. **Add the site.** The script puts that line on the server too, if it isn't there yet:

       ssh root@SERVER mkdir -p /root/ki-ide
       scp site-server/add-site.sh site-server/ki-ide.caddy root@SERVER:/root/ki-ide/
       ssh root@SERVER bash /root/ki-ide/add-site.sh

   The script tries the new setup on a copy first, and JobScanner stays online meanwhile. If something is wrong, the server
   keeps the files it had.

To take the site off again, delete `/etc/caddy/sites/ki-ide.caddy` on the server and run `systemctl reload caddy`. After a change
to `ki-ide.caddy`, do step 4 again.

## The languages

The page is in English at `/`, in German at `/de/` and in Turkish at `/tr/`. All three come from `site/index.html`, and their words
are in `site/words`. A name that is missing in one of them stops `npm run site`. AIDE's own words there are the same as in the app
(`src/shared/words`), and each language has its own pictures of it in `site/img`.

The start page goes to the language of the visitor's system by itself (`site/language.js`), and stays in English for all others.
A language that someone picks at the top is kept in their browser. Links to `/de/` and `/tr/` always open that language.

## Mac and Windows

The page offers both downloads. Before anything is drawn, `site/system.js` picks the one for the visitor's computer, with its first
steps, and people can switch to the other one. On a phone or a tablet, the page also says that AIDE doesn't run there. What is only
for one system has `data-for` in `site/index.html`, and its words are under `mac` and `windows` in `site/words`.

## The video

`site/video/aide.mp4` is the commercial, made smaller. Its words are in English, so `de.vtt` and `tr.vtt` have subtitles for the
other pages. For a new video, also change the subtitles, the times of the scenes in `site/index.html`, and their words:

    ffmpeg -i COMMERCIAL.mp4 -c:v libx264 -preset slow -crf 27 -profile:v high -pix_fmt yuv420p -map_metadata -1 -c:a aac -b:a 112k -movflags +faststart site/video/aide.mp4

Browsers load nothing of it but the first picture, `aide.webp`, until someone presses play.

## The code and the legal notice

The page links to AIDE's code on GitHub, with the ask for a star, and leaves that out while GitHub answers `404`.

The legal notice and the privacy notice are one page per language, at `/legal/`, `/de/legal/` and `/tr/legal/`. Whose they are
stands in `legal-notice.json` next to `package.json`, which stays out of Git:

    { "name": "Erika Mustermann", "address": ["Musterstraße 1", "12345 Musterstadt", "Germany"], "email": "erika@example.com" }

Without that file, `npm run site` leaves out these pages and the link to them, and says so. `npm run site -- --preview` shows
everything, with the made-up name above if there is no file. Change the privacy notice in `site/words` when the server starts to
keep more than it does now, such as a log of visits.

## For each new version

Put the new version number into `package.json`, and then:

    npm run package:mac
    npm run package:win
    npm run site
    COPYFILE_DISABLE=1 tar -C dist/site -cf - . | ssh root@SERVER 'set -e
      new=/srv/ki-ide-$(date +%Y%m%d-%H%M%S); mkdir "$new"
      tar -C "$new" --no-same-owner -xf -
      chmod -R u=rwX,go=rX "$new"; ln -sfn "$new" /srv/ki-ide'

`/srv/ki-ide` points to the newest copy, so going back is one `ln -sfn` to the one before. Each copy takes about 300 MB. Delete
old ones by hand.

Browsers keep the zips for a year, so a zip that was online never changes under the same version number.

## Check it

    curl -sI https://ki-ide.com/
    curl -sI https://ki-ide.com/de/
    curl -sI https://ki-ide.com/tr/
    curl -sI https://www.ki-ide.com/
    curl -s https://JOBSCANNER-DOMAIN/healthz

The first three answer `200`, the next leads to `https://ki-ide.com/`, and JobScanner still says `ok`.

Then download AIDE from the page on a Mac and on Windows, and open it. A build that is only signed for local use needs "Open
Anyway" on a Mac, and one without a signature needs "Run anyway" on Windows. The page explains both. With an Apple Developer ID and
a certificate for Windows these steps go away, and so do their texts in `site/words`.
