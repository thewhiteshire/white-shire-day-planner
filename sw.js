const CACHE = 'white-shire-planner-multitown-v35-addmore-2';
const ASSETS = ['/', '/index.html', '/styles.css', '/data.js', '/app.js', '/manifest.webmanifest', '/assets/the-white-shire-official-logo.jpg', '/assets/yorkshire-day-planner-hero.webp', '/assets/yorkshire-waterfall-fallback.jpg', '/assets/icon-192.png', '/assets/icon-512.png', '/assets/apple-touch-icon.png'];
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n!==CACHE).map(n=>caches.delete(n))))); self.clients.claim(); });
self.addEventListener('fetch', event => { const url = new URL(event.request.url); if(event.request.method !== 'GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/assets/videos/')) return;
 event.respondWith(fetch(event.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(event.request,copy));}return r;}).catch(()=>caches.match(event.request).then(r=>r||caches.match('/index.html'))));
});
