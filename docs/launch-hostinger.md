# Launching on Hostinger (with Cloudflare in front)

Hostinger runs Node.js web apps on its web hosting and Cloud plans (check that **Websites → Add website** offers **Node.js app** in hPanel; if your plan doesn't, a Hostinger **VPS** works with `docs/launch-cloudflare.md`).

## 1. Create the Node.js app
1. hPanel → **Websites → Add website → Node.js app** → **Import Git repository** → connect GitHub → choose `asqarray/toubkal-leaders`, branch `main`.
2. Build settings:
   - **Node.js version:** 24 (or 22)
   - **Install command:** `npm install --omit=dev` (default is fine)
   - **Build command:** leave empty
   - **Entry file / start command:** `server.js` (or `npm start`)
3. **Environment variables** (same screen, or the app's settings later):

| Name | Value |
|---|---|
| `NODE_ENV` | `production` |
| `BASE_URL` | `https://toubkalleader.com` |
| `ADMIN_PASSWORD` | a long password (used on the first start only) |
| `DATA_DIR` | a folder **outside** the app, e.g. `/home/uXXXXXXX/toubkal-data/data` |
| `UPLOADS_DIR` | e.g. `/home/uXXXXXXX/toubkal-data/uploads` |
| `DEEPSEEK_API_KEY` | optional — can be pasted later in Admin → Settings → AI |

   `DATA_DIR` and `UPLOADS_DIR` keep the database and your uploaded photos safe when the app is redeployed from GitHub. Find your home folder (`/home/u…`) in hPanel → File Manager or Advanced → SSH.
4. Deploy. Hostinger gives a temporary address — open it and check the site, then log in at `/admin`.

## 2. Connect your domain through Cloudflare
1. In hPanel, attach your domain to the Node.js app (Domains / Connect domain) and note the **IP address** Hostinger shows for it (hPanel → website → **DNS / Nameservers** or the A record).
2. Cloudflare → **Add a domain** → Free plan. Cloudflare copies your existing DNS records; make sure the root (`@`) and `www` **A/CNAME records point to Hostinger** and are **Proxied** (orange cloud).
3. At the registrar (Hostinger, if you bought the domain there: hPanel → Domains → **Nameservers → Change**), set the two Cloudflare nameservers.
4. Cloudflare **SSL/TLS → Full** (Hostinger has its own free SSL; turn it on in hPanel too), and **Always Use HTTPS**.
5. Don't turn on Rocket Loader. Never cache `/admin` or `/api`.

## 3. After launch
- Admin → **Settings**: DeepSeek key, bank/IBAN, email sending (Hostinger email works: host `smtp.hostinger.com`, port 465, your mailbox and its password), company knowledge.
- Change the admin password.
- Back up `toubkal-data/` weekly (File Manager → compress → download).
- Updates: push to GitHub, then **Redeploy** in hPanel (or turn on auto-deploy).


## Automatic emails (cron job)

The site sends its automatic emails (deposit reminders, pre-departure guides, review requests…) by itself every minute. Hostinger can pause a Node.js app when nobody visits, so add a safety net:

1. In **Admin → Email automation**, copy the private address at the bottom of the page (it looks like `https://toubkalleader.com/api/cron?key=…`).
2. In hPanel, open **Advanced → Cron Jobs**, choose "Custom", every 15 minutes, and use the command `curl -s "PASTE-THE-ADDRESS-HERE" > /dev/null`.

## Email sending with your Hostinger mailbox

In hPanel → **Emails**, create `info@toubkalleader.com`. Then in **Admin → Settings → Email**: host `smtp.hostinger.com`, port `465`, secure on, user `info@toubkalleader.com` and the mailbox password. Press "Send test email".
