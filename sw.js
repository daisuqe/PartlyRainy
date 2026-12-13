// Partly Rainy: オフラインでも遊べるようにする Service Worker
//  ・ゲーム本体(HTML・画像・フォント)は、最初に開いたときに保存する
//  ・音楽は、ページから「このファイルを保存して」と頼まれたものだけ保存する(端末が使う形式だけ。容量を節約)
//  ・HTML は「ネットを先に試して、だめなら保存した版」(更新が、すぐ届く)。それ以外は「保存した版をすぐ出して、裏で更新」
//  ・ほかのサイト(ランキングのサーバーなど)の通信には、さわらない
const VER = 'pr-v1';
const SHELL = ['./', 'index.html', 'title.png', 'yodaka.woff', 'manifest.webmanifest',
  'favicon-16.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VER).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VER).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', e => {
  const d = e.data;
  if (!d || d.type !== 'cache' || !Array.isArray(d.urls)) return;
  e.waitUntil(caches.open(VER).then(c => Promise.all(d.urls.map(u => c.match(u).then(hit => hit || c.add(u)).catch(() => {})))));
});

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;       // 音声の Range 要求などは、そのままネットへ
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                      // ほかのサイトは、さわらない

  if (req.mode === 'navigate') {                                        // ページ本体: ネット優先、だめなら保存した版
    e.respondWith((async () => {
      const cache = await caches.open(VER);
      try {
        const res = await withTimeout(fetch(req), 4000);
        if (res && res.ok) cache.put('index.html', res.clone());
        return res;
      } catch (err) {
        return (await cache.match('index.html', { ignoreSearch: true })) || (await cache.match('./', { ignoreSearch: true })) || Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {                                          // 画像・フォント・音楽など: 保存した版をすぐ出して、裏で更新
    const cache = await caches.open(VER);
    const hit = await cache.match(req, { ignoreSearch: true });
    const update = fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(update); return hit; }
    return (await update) || Response.error();
  })());
});
