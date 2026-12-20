// Partly Rainy: オフラインでも遊べるようにする Service Worker
//  ・ゲーム本体(HTML・画像・フォント)は、最初に開いたときに保存する
//  ・音楽は、ページから「このファイルを保存して」と頼まれたものだけ保存する(端末が使う形式だけ。容量を節約)
//  ・読み込みは「ネット優先」: つながっていれば、毎回、最新版を取って保存し直す。オフラインのときだけ、保存した版を出す(更新が、これまでどおり届く)
//  ・ほかのサイト(ランキングのサーバーなど)の通信には、さわらない
const VER = 'pr-v1';
const SHELL = ['./', 'index.html', 'title.png', 'yodaka.woff', 'manifest.webmanifest',
  'favicon-16.png', 'apple-touch-icon.png', 'maison.png'];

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
  if (url.origin !== self.location.origin) return;                      // ほかのサイト(ランキングのサーバーなど)は、さわらない

  // ネット優先: つながっていれば、毎回、最新版を取りに行って、保存し直す。つながらないとき(オフライン)だけ、保存した版を返す
  e.respondWith((async () => {
    const cache = await caches.open(VER);
    const key = req.mode === 'navigate' ? 'index.html' : req;           // ページは、?lang=ja などの付いたURLでも、同じ版を探す
    const saved = () => cache.match(key, { ignoreSearch: true });
    try {
      const net = fetch(req);
      net.catch(() => {});   // 時間切れで保存した版を返したあとに、ネットが失敗しても、エラーを出さない
      const cached = await saved();
      // 保存した版があるときだけ、ネットが遅い(4秒)なら、保存した版を先に出す。保存した版がなければ、ネットを待つ
      const res = cached ? await withTimeout(net, 4000) : await net;
      if (res && res.ok) cache.put(key, res.clone());
      return res;
    } catch (err) {
      return (await saved()) || (req.mode === 'navigate' ? await cache.match('./', { ignoreSearch: true }) : undefined) || Response.error();
    }
  })());
});
