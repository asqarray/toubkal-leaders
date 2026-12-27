# ⵣ Toubkal Leaders

An AI-powered website for Mount Toubkal treks and Sahara tours, with a complete admin panel. The design is built around Amazigh identity: Tifinagh script, rug patterns, and the Atlas-green, saffron and terracotta palette.

## What's inside

**Public website**
- An animated "two worlds" hero (Atlas mountains ⇄ Sahara) with parallax, floating Tifinagh letters and a scroll-reveal animation.
- 14 tours (8 treks, 5 Sahara tours, 1 combined), each with a day-by-day itinerary, altitude profile, inclusions and an online booking form.
- **Booking → automatic email.** The guest gets an email with the deposit amount and your **IBAN, SWIFT and payment reference**, plus a personal note written by AI. You get notified too.
- A **journal with 26 SEO articles**, each targeting a researched keyword (see `docs/keyword-analysis.md`).
- **Amnay, the AI chat assistant (DeepSeek).** It answers questions using your real tours and prices and hands over to a human when needed.
- An **AI trip planner** on the homepage.
- A WhatsApp button, contact form, sitemap, schema.org data and Open Graph cards.

**Admin panel** (`/admin`)
- **Inbox:** every chat, contact message and booking in one place. Reply live in the website chat and/or by email, get an AI draft reply, or switch a chat between AI autopilot and human mode.
- **Bookings:** change status (awaiting deposit → deposit received → confirmed) with an automatic email to the guest, edit amounts, re-send the deposit email, and preview it.
- **Tours & prices:** edit all prices in one table, or open a tour to edit text, itinerary, pictures and SEO. AI buttons write, improve and translate (to French) and fill SEO fields.
- **Blog:** markdown editor with live SEO score. The **AI article writer** creates a full post from a keyword.
- **SEO & keywords:** the keyword plan, showing which keywords are covered, with a "Write with AI" button for each gap.
- **Pictures:** drag-and-drop upload and a media library.
- **Reviews:** manage the testimonials shown on the site.
- **Settings:** company info, bank/IBAN and deposit %, SMTP email, DeepSeek key and AI personality, password.
- A **dashboard AI assistant** for social posts, pricing ideas, translations and so on.

## Run it

Requires **Node.js 22.5+** (it uses the built-in SQLite, so there's nothing to compile).

```bash
npm install
cp .env.example .env      # optional — everything is also editable in the admin
npm start                 # http://localhost:3000  ·  admin: http://localhost:3000/admin
```

On first start an admin account is created. If you didn't set `ADMIN_PASSWORD`, the generated password is printed in the console and saved to `data/ADMIN_PASSWORD.txt`. Log in, change it in Settings, then delete that file.

### First things to do in the admin
1. **Settings → Bank & deposit:** your IBAN, SWIFT, account holder and deposit %.
2. **Settings → Email (SMTP):** until this is set, emails are saved to `data/outbox/` and not sent.
3. **Settings → AI:** paste your DeepSeek API key and click *Test AI connection*.
4. **Settings → Company:** phone, WhatsApp, email and public site URL.
5. **Pictures:** upload your real photos, then set them on each tour.
6. **Reviews / About:** add your real reviews and team.

## Deploying

**Launch:** on Hostinger web hosting follow `docs/launch-hostinger.md`; on any VPS follow `docs/launch-cloudflare.md` (Docker + Cloudflare Tunnel).

Any host that runs Node 22+ with a **persistent disk** will work (a VPS with PM2/nginx, Railway, Render, Fly.io…). Keep these folders on persistent storage:
- `data/` — the database, session secret and outbox
- `uploads/` — your photos

Example on a VPS:
```bash
npm install --omit=dev
NODE_ENV=production pm2 start server.js --name toubkal-leaders
```
Put it behind HTTPS (nginx + Let's Encrypt, or your host's TLS). `NODE_ENV=production` makes the login cookie HTTPS-only.

Back up `data/toubkal-leaders.db` and `uploads/` regularly.

## Project layout
```
server.js              Express app
src/db.js              SQLite schema & helpers
src/ai.js              DeepSeek integration (chat, planner, emails, writer) + fallbacks
src/mailer.js          Booking/IBAN email, notifications, replies
src/routes/            public.js · api.js (chat, planner) · admin.js
seed/                  starting tours, 26 blog posts, keyword map
views/                 EJS templates (public + admin)
public/                CSS, JS, SVG art (regenerate with `npm run art`)
docs/keyword-analysis.md
```

## Notes
- The AI never invents prices: it only sees what's in the database. Without a DeepSeek key, the site still works: chat messages go to your inbox and the planner uses built-in rules.
- Facts in the seeded content (altitudes, guide rules, distances) were written carefully, but please review the tours and prices to match exactly what you offer.

## Tour photos

`public/img/photos/` holds real photos taken from mount-toubkal.com: one main picture and a gallery for every tour, plus page-header panoramas (`hero-*.webp`). The tour-to-photo list is in `seed/photos.js`.

- A new install puts them on the tours automatically.
- `npm run photos` adds them to an existing database, but only for tours that still use an illustration or have an empty gallery. `npm run photos -- --force` overwrites every tour's main picture and gallery.
- They are listed in Admin → Pictures and in every "Pick from library" picker.

## Prices, team and videos from mount-toubkal.com

- **Phone / WhatsApp:** +212 671 455 266 and the Aroumd address are the defaults (Admin → Settings).
- **Summer and winter prices:** each tour has a summer price, an optional winter price and optional group prices (per person by group size, e.g. `2: 142 / 180`, `3-6: 133 / 165`). The booking form and confirmation email use the right one for the group size and start date. Winter months are set in Admin → Settings (default Dec–Mar). The prices for six tours come from matching trips on mount-toubkal.com (`seed/prices.js`).
- **Team:** Admin → Team (shown on the About page). Seeded from the "Meet the team" page, with photos in `public/img/team/`.
- **YouTube videos:** each tour has a list of creator videos (Admin → Tours → YouTube videos, one per line: `link | title | creator`). They appear on the tour page and the Treks/Sahara/Combined pages, and only load from YouTube when a visitor presses play. The starting list is in `seed/videos.js`.
- `npm run import-old-site` brings an existing database up to date with all of the above (add `-- --force` to overwrite prices, photos and videos).

## AI: DeepSeek or Google Gemini

Add a DeepSeek key, a Gemini key, or both in **Admin → Settings → AI**. Choose the main one; with both, the other takes over automatically when the main one fails (no credit, overloaded, down). Each has a **Test** button. For Gemini, leave the model empty: the site picks the fastest current model your key can use (Flash-Lite) and tries the next one when a model is busy. **Load models** lists every model your key can use.

## The chat assistant: travel advisor and sales agent

Amnay answers travel questions from the site's own content (tours, prices, itineraries, journal articles, team, the "Company knowledge" box) and works like a good local travel agent:
- asks one question at a time to learn dates, group size, fitness and interests;
- recommends the 1–2 best tours with the **exact price for the group and season** (computed by the site, never by the AI);
- offers to email the trip details and asks for the guest's email once;
- never invents discounts or availability: only what you write in **Settings → AI → Sales goals**.

After each message the AI keeps a **sales profile** of the conversation (dates, group, interests, doubts, score 0–100, stage, next step). It is shown in **Admin → Inbox** (filter "Best leads"). When a guest gives their email, the **trip details email** goes out at once (itinerary, what is included, their price, booking button), and the AI **follow-up** 24 hours later if they have not booked.

## Welcome message and free guides (lead generation)

A few seconds after a visitor lands (8 by default), or when they scroll halfway down, Amnay greets them in their language and offers a free guide in exchange for their email:
- the **Toubkal Climbing Guide** on mountain pages, the **Sahara Desert Guide** on desert pages;
- the guide is emailed at once as a PDF in their language, with a link to the web version (`/guides/toubkal`, `/guides/sahara`) and the matching trips;
- the chat then opens and Amnay asks when they travel and how many they are, so the sales conversation starts; the AI follow-up email goes out the next day;
- the lead appears in **Admin → Inbox** (marked 📘 guide, with its sales profile) and you get an email.

The message shows once per visitor (not again for 3 days if they close it), never on booking, contact or guide pages. Turn it off or change the delay in **Settings → Automatic replies**. In the chat, Amnay also offers the guide when a visitor is interested but not ready to book.

The guide texts are in `views/guides/`. After changing them, run `npm run i18n` (translations) and `npm run guides` (the PDFs, on a computer with Playwright; the site must be running locally).

## Automatic replies

**Admin → Settings → 🤖 Automatic replies.** Amnay answers guests for you, in their language, from the website's facts:
- **Website chat:** if a guest asks for a person (or Amnay hands over) and nobody answers within 10 minutes (you choose), Amnay helps them meanwhile and says the team will also reply.
- **Contact form:** the message is answered by email at once (or written as a draft for you).
- **Your mailbox:** emails guests send to info@toubkalleader.com are read every 2 minutes (IMAP, same account as email sending; Hostinger: imap.hostinger.com, port 993) and answered in the same email thread, or drafted for you. Only emails arriving after you turn it on are answered, and nothing in the mailbox is changed.

Each channel can be set to **Answer automatically**, **Draft for me** or **Off**. Safety rules: payments, payment proofs, changes, cancellations, refunds, complaints and custom quotes are never answered automatically (the draft waits for you in the Inbox, marked "🤖 draft ready", and you get an email); newsletters and automatic emails are ignored; at most 3 automatic emails to the same person a day. Every automatic email says it was written by Amnay and that the team reads every conversation.

## Content studio (content automation)

**Admin → Content studio** prepares social media posts and blog drafts from the website's own content:
- **Plan next week**: 3 Instagram/Facebook posts (a tour in season, tips from a journal article, an Amazigh culture story) with captions in English and French, hashtags, the photo to use and a tracked link.
- **One post** about any tour, article or culture topic.
- **Blog draft** for the most important keyword of the SEO plan that has no article yet (saved unpublished).
- **Autopilot**: every week on the day you choose, it prepares next week's posts (and optionally a blog draft) and emails you to review.

Nothing is posted automatically: approve, copy the caption, post it (or schedule it free in Meta Business Suite) and mark it as posted. Open-source schedulers that post for you (Postiz, Mixpost) need their own server with Docker, PostgreSQL and Redis, which web hosting plans don't offer; they can be added later on a VPS.

## Languages (English, French, Dutch, German, Spanish)

- Each language has its own address: `/` (English), `/fr`, `/nl`, `/de`, `/es` — with `hreflang` tags, a multilingual sitemap and a language switcher in the header. Visitors whose browser is set to one of these languages see a one-time suggestion to switch.
- **Tours, articles and team** are translated with AI and stored in the database. See and edit them in **Admin → Translations**. When you change an English tour or article, its translations refresh automatically in the background; versions you edit by hand are never overwritten.
- **Buttons, menus and labels** come from `locales/fr.json`, `nl.json`, `de.json`, `es.json`. After changing text in the templates run `npm run i18n` (with the site running and a DeepSeek key) to translate new strings.
- **Chat, trip planner and booking emails** follow the visitor's language.
- Fresh installs load the ready-made translations from `seed/translations.json`. Refresh that file with `npm run i18n -- --content --export`.

## Email automation (MJML)

Emails are designed with [MJML](https://github.com/mjmlio/mjml), the open-source email framework by Mailjet, so they look right in Gmail, Outlook, Apple Mail and on phones. All emails are sent in the language the guest used on the website. Configure everything in **Admin → Email automation**:

| Email | When | To |
|---|---|---|
| Booking confirmation with IBAN | at once | guest |
| Deposit reminder (with bank details) | 3 days after booking, if the deposit hasn't arrived | guest |
| Deposit overdue alert | 6 days after booking | you |
| Trip confirmed | when you mark the deposit as received | guest |
| Pre-departure guide (meeting point, packing list for the trip and season, AI weather tip) | 14 days before | guest |
| Final reminder (contacts, balance) | 2 days before | guest |
| Thank you + review request + next trip idea | 2 days after the trip | guest (unsubscribe link) |
| Chat follow-up written by AI | 24 h after a chat where the visitor left an email but didn't book | guest (unsubscribe link) |
| Contact form auto-reply | at once | guest |

Timings can be changed or any email turned off; each booking page shows its email timeline with "Send now" and "Cancel". Due emails are sent every minute; if the host puts the app to sleep, add a cron job that opens the private `/api/cron?key=…` address shown on the automation page every 15 minutes. Code: `src/automation.js` (rules and content) and `src/emails/layout.js` (design).
