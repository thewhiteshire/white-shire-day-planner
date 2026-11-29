# The White Shire Day Planner

Live: https://the-white-shire-day-planner.pages.dev/ (Cloudflare Pages, Production deployment 8ffd2497, V27, 30 Oct 2026).

INCOMPLETE BACKUP - recovered from the live site on 29 Nov 2026. See RECOVERY_NOTES.txt.
- Exact copies (checksums match the live SHA256SUMS): app.js, data.js, styles.css, sw.js.
- Missing: `_worker.js` (Wix data routes /api/towns, /api/planner-data, /api/postcode-pins), index.html, _headers,
  _redirects, manifest.webmanifest, robots.txt, assets/. Do not deploy from this repository until they are restored.
- The Wix key is a Cloudflare environment secret (WIX_API_KEY), never stored here.
