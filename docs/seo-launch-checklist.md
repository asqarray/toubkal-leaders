# SEO launch checklist

What the site already does: unique titles (≤60 characters) and descriptions (≤160, tour descriptions end with the price), one H1 per page, canonical URLs, structured data (TravelAgency, WebSite, TouristTrip with prices, BreadcrumbList, BlogPosting, FAQPage, ItemList), XML sitemap with images, RSS feed, robots.txt, 1200×630 share images, image sizes and alt text, lazy loading, a preloaded hero image, and 301 redirects from every old mount-toubkal.com page (`seed/redirects.js`).

## On launch day
1. **Google Search Console** → add `https://toubkal-leaders.com` (URL-prefix) → choose "HTML tag" → paste only the code into Admin → Settings → "Google Search Console code" → Verify. Then **Sitemaps** → submit `sitemap.xml`.
2. **Bing Webmaster Tools** → import from Search Console (one click), or paste the code in Settings.
3. **Moving from mount-toubkal.com:** keep that domain registered. In Cloudflare add a Redirect Rule `mount-toubkal.com/*` → `https://toubkal-leaders.com/${1}` (301, keep path). The new site then sends each old page to its matching new page. In Search Console, on the old property use **Settings → Change of address**.
4. **Google Business Profile** (the biggest win for "Toubkal guide" searches): create or update it as "Toubkal Leaders – Mountain Guides", category *Tour operator* / *Trekking agency*, address in Aroumd/Imlil, phone +212 671 455 266, website link, 10+ real photos. Ask every happy guest for a Google review.
5. **Same name, address and phone everywhere:** TripAdvisor, Facebook, Instagram, GetYourGuide/Viator listings — update them to the new name and website, and add the social links in Admin → Settings so they appear in the structured data.
6. Test a tour page in Google's **Rich Results Test** and a share preview with the **Facebook Sharing Debugger**.

## Every month
- Publish 2–4 new articles (Admin → SEO shows keyword gaps with a "Write with AI" button). Edit AI drafts with your own experience and photos before publishing — Google rewards first-hand content.
- Check Search Console → Performance: pages with many impressions but few clicks need a better title/description.
- Replace stock/old photos with recent ones from your treks (Admin → Pictures).

## Next big step
- A **French version** (and later German/Spanish): many Toubkal and Sahara travellers search in French. Translated pages with `hreflang` tags can roughly double the searches the site appears in.
