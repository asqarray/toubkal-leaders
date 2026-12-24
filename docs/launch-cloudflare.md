# Launching toubkal-leaders.com with Cloudflare

The website is a Node.js app with a database and uploaded photos, so it needs a small server that is always on.
Cloudflare sits in front of it: it manages the domain, gives free HTTPS, caches the photos and protects against attacks.

**Recommended setup (about €5 a month):** a small Linux server (Hetzner CX22, DigitalOcean or OVH, 2 GB RAM) running the site in Docker, connected to Cloudflare with a **Cloudflare Tunnel**. The tunnel means the server needs no open ports and no SSL certificate of its own.

## 1. Put the domain on Cloudflare
1. Buy the domain (for example `toubkal-leaders.com`) if you don't have it yet. You can buy it directly in Cloudflare (Domain Registration) — then step 3 is done for you.
2. In the Cloudflare dashboard: **Add a domain** → type the domain → choose the **Free** plan.
3. If the domain is with another registrar, Cloudflare shows two nameservers (like `fish.ns.cloudflare.com`). Put them at your registrar in place of the old ones. It takes from a few minutes to 24 hours.
4. In **SSL/TLS** choose **Full**. In **SSL/TLS → Edge Certificates** turn on **Always Use HTTPS**.

## 2. Create the tunnel
1. Cloudflare dashboard → **Zero Trust** → **Networks → Tunnels** → **Create a tunnel** → **Cloudflared** → name it `toubkal-leaders`.
2. On the "Install connector" screen choose **Docker** and copy the long token after `--token` (keep it secret).
3. **Public hostname**: domain `toubkal-leaders.com`, path empty, service **HTTP** → `app:3000`. Add a second hostname `www` → `app:3000`.

## 3. Start the site on the server
```bash
# on a fresh Ubuntu server
curl -fsSL https://get.docker.com | sh
git clone https://github.com/<you>/toubkal-leaders.git && cd toubkal-leaders
cp .env.example .env
nano .env        # set BASE_URL=https://toubkal-leaders.com, ADMIN_PASSWORD, TUNNEL_TOKEN (and optionally the rest)
docker compose up -d --build
```
Open https://toubkal-leaders.com — it's live. Log in at `/admin`.

## 4. First things in the admin
- **Settings → AI:** paste the DeepSeek API key (from platform.deepseek.com → API keys) and fill in **Company knowledge**.
- **Settings → Bank:** account holder, bank, IBAN, SWIFT (used in the automatic deposit email).
- **Settings → Email:** SMTP details so emails are really sent (for Gmail: smtp.gmail.com, port 465, your address and an App Password). Test with a booking.
- Change the admin password.

## 5. Updates and backups
```bash
cd toubkal-leaders && git pull && docker compose up -d --build     # update
tar czf backup-$(date +%F).tgz data uploads                         # backup (do it weekly)
```

## 6. Moving from mount-toubkal.com (keep your Google ranking)
If mount-toubkal.com will point to the new site, add it to Cloudflare too and create a **Redirect Rule** (Rules → Redirect Rules):
`mount-toubkal.com/*` → `https://toubkal-leaders.com/${1}` with status **301**, and map old pages to the matching new ones (see `docs/keyword-analysis.md`).
Then add the new site to **Google Search Console** and submit `https://toubkal-leaders.com/sitemap.xml`.

## Cloudflare settings that help
- **Caching → Configuration:** Browser Cache TTL "Respect existing headers" (the site already sends long cache headers for photos).
- **Speed → Optimization:** turn on Brotli. Do **not** turn on "Rocket Loader" (it can break the chat and booking form).
- **Security → Bots:** Bot Fight Mode on.
- Never cache `/admin` or `/api` (Cloudflare doesn't cache HTML by default, so nothing to do unless you add cache rules).
