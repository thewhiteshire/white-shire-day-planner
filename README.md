# The White Shire Day Planner

Live: https://the-white-shire-day-planner.pages.dev/ (Cloudflare Pages, deployed by ZIP upload).

`main` holds the live V27 files recovered on 29 Nov 2026. This `v3-preview` branch is the complete v3 package, NOT yet live:
- `_worker.js` is the real live server file (recovered 4 Dec 2026 from the V27 package in Dropbox, original checksum 9d9ae263…), with two small changes: each listing now carries the Wix `openingHours` field, and long descriptions end at a full stop instead of mid-word.
- v2 front end (Finder branding, town search, nearest town, distance picker, save/share picks, numbered pins) plus: Quick Finder and My Yorkshire in the menu, full address and Directions in map pop-ups, opening times from Wix.
- `data.js` is a 4 Dec 2026 snapshot used only when Wix can't be reached.

Deploy: upload this folder as a Cloudflare PREVIEW first, check every town (listings, events, map pins), then Production on the owner's say-so.
The Wix key is a Cloudflare environment secret (WIX_API_KEY), never stored here.
