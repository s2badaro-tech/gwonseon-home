// 권선 작업실 대문 (깃허브 시험판) - 화면 파일을 휴대폰에 저장해 두고 바로 띄움.
// 화면을 먼저 보여주고, 뒤에서 새 버전을 받아 다음 번에 씀.
var CACHE = 'gate-v33';
// v32 (2026-12-24): version.json(새 버전 확인)과 app/(설치 파일)은 저장하지 않고 늘 인터넷에서
// v31 (2026-12-05): 방 화면 주소는 rooms.json에서 — offline이 gate(기본)인 방은 여기 같이 저장. own = 방에 따로 sw.js, none = 저장 안 함
var FILES = ['./', './index.html', './auth.js', './rooms.json', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];
function roomFiles() {
  return fetch('./rooms.json', { cache: 'reload' }).then(function (r) { return r.json(); }).then(function (d) {
    return (d.rooms || []).filter(function (r) { return r && r.key && (r.offline || 'gate') === 'gate'; }).map(function (r) { return './' + r.key + '/'; });
  }).catch(function () { return []; });
}
self.addEventListener('install', function (e) {
  e.waitUntil(Promise.all([caches.open(CACHE), roomFiles()]).then(function (a) { return a[0].addAll(FILES.concat(a[1]).map(function (f) { return new Request(f, { cache: 'reload' }); })); }));
  self.skipWaiting();
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE && k.split('-')[0] === CACHE.split('-')[0]; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/\/version\.json$|\/app\//.test(u.pathname)) return;
  if (e.request.cache === 'reload' && e.request.mode !== 'navigate') return; // [업데이트] 버튼이 새 파일을 받을 때는 저장된 옛 화면을 주지 않음
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request.url, { cache: 'no-cache' }).then(function (r) { if (r && r.ok) c.put(e.request, r.clone()); return r; }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
