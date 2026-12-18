# Ad Mini App (Cloudflare Worker, free plan)

Flow: bot sends "Watch Ad" web-app button -> this Worker page opens inside Telegram -> Monetag ad plays ->
Worker verifies (Telegram identity + signed link + minimum watch time) -> calls the bot -> the bot unlocks and sends the file.

## Deploy (no CLI): Cloudflare dashboard
1. Workers & Pages -> Create -> Worker -> name it (e.g. `board-ad-app`) -> Deploy -> Edit code -> paste `worker.js` -> Deploy.
2. Worker -> Settings -> Variables and Secrets:
   - Text variables: `MONETAG_ZONE_ID` (your Monetag zone id, digits), `AD_TYPE` (`interstitial` or `pop`),
     `MONETAG_SDK_URL`, `MIN_WATCH_SECONDS` (5), `BOT_API_URL` (your Render bot URL, no trailing slash).
   - **Secrets**: `BOT_TOKEN` and `SHARED_SECRET` (SHARED_SECRET must be exactly the same as on Render).
3. Copy the worker URL (`https://board-ad-app.<you>.workers.dev`).

## Deploy (CLI)
`npm i -g wrangler && wrangler login`, edit `wrangler.toml`, then `wrangler secret put BOT_TOKEN`,
`wrangler secret put SHARED_SECRET`, `wrangler deploy`.

## Connect
- Render env: `WORKER_URL` = the worker URL, `SHARED_SECRET` = same secret. (Or set the URL from /settings -> Ads.)
- In Monetag: add your `*.workers.dev` domain/mini app as the Telegram Mini App source for the zone.
- Bot: /settings -> Ads -> mode `timed` (one ad = N free hours) or `every` (ad on every episode / batch).

## Notes
- If the BOT changes (new token), update the `BOT_TOKEN` secret here too (it validates Telegram identity).
- Free Workers plan allows about 100k requests/day, plenty for this.
- The ad is confirmed on the client side plus a minimum-watch-time check. For stricter anti-fraud, use Monetag postbacks
  (the page already sends `ymid` = request id so postbacks can be added later).
