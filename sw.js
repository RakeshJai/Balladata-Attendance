const CACHE_PREFIX = `baladatta-attendance:${self.registration.scope}:`;
const CACHE_NAME = `${CACHE_PREFIX}v52`;
const APP_PAGE = new URL('index.html', self.registration.scope).href;
const APP_ASSETS = new Set([
  'manifest.json',
  'assets/lotus.svg',
  'assets/kolam.svg',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/traditional/temple_gopuram_study.jpg',
  ...['Level0', 'Level1', 'Level2', 'Level3', 'Level4', 'Level5', 'Level6', 'Volunteers']
    .map(level => 'assets/flowers/' + level + '.jpg'),
  'css/styles.css?v=51',
  'js/store.js?v=51',
  'js/sheets-api.js?v=51',
  'js/student-mgr.js?v=51',
  'js/dashboard.js?v=51',
  'js/app.js?v=51'
].map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll([APP_PAGE, ...APP_ASSETS]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names
        .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map(name => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;

  if (request.mode === 'navigate' &&
      (pathname === new URL(self.registration.scope).pathname || pathname === new URL(APP_PAGE).pathname)) {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.match(APP_PAGE, { cacheName: CACHE_NAME })) || Response.error()
    ));
  } else if (APP_ASSETS.has(request.url)) {
    event.respondWith(caches.match(request, { cacheName: CACHE_NAME })
      .then(cached => cached || fetch(request)));
  }
});
