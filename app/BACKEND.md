# Free backend for shared appeals (research, 2026-12-17; nothing signed up or deployed)

**Decision (user, 2026-12-17): Cloudflare.** Built and tested in the local simulator; see README, "Shared mode".

**Need:** one appeal, its gifts and its news seen on every phone; the demo must stay up until about 2027-04-30; $0; no surprise charges; no personal data. Pet names and pet photos stay on the phone, as now.

## Official free-tier terms (read on each service's own pricing page, 2026-12-17)
| Service | Free limits that matter | Pauses when idle? | Over the limit | Card needed? |
|---|---|---|---|---|
| Cloudflare Workers + D1 (+ Pages for the site) | 100,000 requests/day; D1 5M rows read/day, 100,000 rows written/day, 5 GB | Not stated | D1: "API will return errors" (no charge) | Not stated |
| Firebase Spark (Firestore) | 50K reads, 20K writes/day; 1 GiB stored; hosting 360 MB/day transfer | Not stated | Not stated for Spark | "No payment method needed" |
| Supabase Free | Unlimited API requests; 500 MB database; 1 GB files | **Yes: "paused after 1 week of inactivity"** | Not stated | Not stated |
| Deno Deploy Free | 1M requests/month; KV 1 GiB | Compute idles only | Not stated | Not stated |
| Turso Free | 5 GB; 500M rows read/month | Not stated | Extra billed "once enabled" | "no credit card required" |

Sources: developers.cloudflare.com/workers/platform/pricing, /d1/platform/pricing, /kv/platform/pricing, /pages/platform/limits; supabase.com/pricing; firebase.google.com/pricing; deno.com/deploy/pricing; turso.tech/pricing.

## Ruled out
- **Deno Deploy:** its page says "Deno Deploy will be sunset in April 2027", the same month the demo must still be online.
- **Supabase:** a free project pauses after 1 week without use, so a judge could find it asleep in March or April.
- **Turso:** a database only. It still needs a server between it and the browser, so it adds a service and saves nothing.

## Recommended: Cloudflare Pages + a Worker + D1
- **One place:** the static site and the API share an address (no cross-site setup), and the free plan covers both.
- **Same checks on the server:** the Worker runs the same `bill.js` `give()`. Overpayment, a repeated tap and two people finishing one line are then refused for everyone, and **forged share links stop working**, because gifts live on the server, not in the link.
- **Fails safe:** when the daily limit is hit, D1 returns errors and charges nothing (per the D1 page).
- **Rough headroom, not measured:** about 3 requests per donor visit means roughly 30,000 visits a day inside 100,000 requests. Cost per 1,000 users: RM0 inside the limits.
- **Photos:** a shrunk animal photo (about 60 KB) could be stored in D1. The row size limit is unverified, and photos could also stay on the phone.

## Runner-up: Firebase Spark
- **For:** "No payment method needed" is the only explicit no-card statement found.
- **Against:** the browser writes straight to the database, so all checks live in security rules, which can't reuse `bill.js`. It also adds Google's SDK to the page (size not measured).

## Unverified, check before choosing
- Whether a Cloudflare free account needs a card, and whether Workers free allows commercial use (neither is stated on the pages read).
- Cloudflare's limits on how often one visitor can write (abuse control), and D1's maximum row size.
- Whether Firebase Spark still allows file storage for new projects.

## What you would do (I can't)
Create a free Cloudflare account and log in once with `npx wrangler login` on this PC. I would then write the Worker, add server tests, and deploy only after you say yes.
