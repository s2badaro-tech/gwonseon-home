// 권선 작업실 공통 로그인 v10 (2026-12-05, 방 열쇠를 폴더 이름에서 — 방 목록은 rooms.json) / v9 (2026-12-01, 게시판 방 bbs 잠금·막기) / v8 (2026-12-01, 운영자가 정한 홈·방 이름) / v7 (2026-11-30, 사람마다 못 들어가는 방) / v6 (2026-11-29, 방 잠금) / v5 (2026-11-29, 뒤로가기 정리) / v4 (2026-11-27, Supabase) — 대문·작업기록·코일 관리·설정방이 함께 씀
// 이름 + PIN을 한 번 넣으면 Supabase 서버에서 출입증 하나를 받아, 세 방이 같은 출입증을 씀.
// PIN 자체는 저장하지 않습니다.
(function () {
  var API = 'https://difrlthubqaoeqyprhhj.supabase.co/functions/v1/api';
  var K = { wlTok: 'wr_token', wlName: 'wr_name', wlCfg: 'wr_cfg', coTok: 'coilinv_token', coName: 'coilinv_name', coSnap: 'coilinv_snap', stTok: 'st_token', stSup: 'st_sup' };
  function ls(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
    catch (e) { return null; }
  }
  function post(app, fn, args) {
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ app: app, fn: fn, args: args || [] }) })
      .then(function (r) { return r.json(); }, function () { throw new Error('인터넷 연결을 확인해 주세요.'); })
      .then(function (j) { if (j && j.ok) return j.v; throw new Error(String((j && j.e) || '서버 응답이 이상합니다').replace(/^(Exception|Error):\s*/, '').replace('[로그인]', '').trim()); });
  }
  // 출입증 하나를 세 방 자리에 모두 저장
  function saveAll(token, name, sup) {
    ls(K.wlCfg, null); ls(K.coSnap, null);
    ls(K.wlTok, token); ls(K.wlName, name); ls(K.coTok, token); ls(K.coName, name); ls(K.stTok, token);
    if (sup !== undefined) ls(K.stSup, sup ? 'Y' : null);
  }
  // Supabase로 옮긴 뒤 처음 한 번: 작업기록 출입증은 새 서버로 옮겨져 있으므로 코일·설정방도 같은 출입증을 씀
  if (ls('gw_sb1') !== '1') {
    var t = ls(K.wlTok);
    if (t) saveAll(t, ls(K.wlName) || ls(K.coName) || ''); else { ls(K.coTok, null); ls(K.stTok, null); }
    ls('gw_sb1', '1');
  }
  var GW = {
    name: function () { return ls(K.wlName) || ls(K.coName) || ''; },
    isSup: function () { return ls(K.stSup) === 'Y'; }, // 운영자
    stToken: function () { return ls(K.stTok) || ''; },
    stPost: function (fn, args) { return post('st', fn, args); },
    // 등급 이름 (운영자 > 관리자 > 팀원). 작업기록 설정을 기억해 둔 게 없으면 한 번 받아 옴
    role: function () {
      var c = null; try { c = JSON.parse(ls(K.wlCfg) || 'null'); } catch (e) {}
      if (!c || !c.me || String(c.me.name).replace(/\s/g, '') !== String(GW.name()).replace(/\s/g, '')) return '';
      return c.me.owner ? '운영자' : c.me.admin ? '관리자' : '팀원';
    },
    fetchRole: function () {
      var r = GW.role(), t = ls(K.wlTok); if (r || !t) return Promise.resolve(r);
      return post('wl', 'getConfig', [t]).then(function (c) { if (c && c.me && !c.login) ls(K.wlCfg, JSON.stringify(c)); return GW.role(); }, function () { return ''; });
    },
    loggedIn: function () { return !!(ls(K.wlTok) && ls(K.coTok) && ls(K.wlName) === ls(K.coName)); },
    // 로그인 → { name, mustChange }
    login: function (name, pin) {
      return post('wl', 'login', [name, pin]).then(function (r) { saveAll(r.token, r.name, r.sup); return { name: r.name, mustChange: !!r.mustChange }; });
    },
    // 한쪽 방에서 로그인했을 때: 그 방 출입증을 다른 방에도 그대로 씀 (서버에 다시 안 감)
    alsoLogin: function (which) {
      var t = which === 'wl' ? ls(K.coTok) : ls(K.wlTok), n = which === 'wl' ? ls(K.coName) : ls(K.wlName);
      if (t) saveAll(t, n);
      if (t) post('st', 'getAll', [t]).then(function (a) { ls(K.stSup, a && a.me && a.me.sup ? 'Y' : null); }, function () {});
      return Promise.resolve();
    },
    // PIN 바꾸기: 명단이 하나라 한 번 바꾸면 모든 방이 새 PIN. 지금 출입증은 그대로 씀
    changePin: function (name, oldPin, newPin) {
      var t = ls(K.wlTok) || ls(K.coTok);
      return post('wl', 'changePin', [t, oldPin, newPin]).then(function () { ls(K.wlCfg, null); });
    },
    logout: function () {
      var t = ls(K.wlTok) || ls(K.coTok) || ls(K.stTok);
      ls(K.wlTok, null); ls(K.coTok, null); ls(K.wlCfg, null); ls(K.coSnap, null); ls(K.stTok, null); ls(K.stSup, null);
      if (t) post('wl', 'logout', [t]).catch(function () {});
    }
  };

  // ───── v5 (2026-11-29) 뒤로가기 정리 ─────
  // 예전엔 방의 🏠를 누를 때마다 대문이 새 화면으로 하나씩 쌓여서, 나가려면 지나온 화면을 전부 뒤로가기 해야 했음.
  // 이제: 대문에서 들어온 방의 🏠는 '뒤로 한 칸'(쌓이지 않음). 휴대폰 뒤로가기 = 방 → 대문 → 앱 나가기.
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }
  var guardOn = false;
  // 대문에서 방으로 갈 때: 어느 방으로 갔는지 기억 (그 방의 🏠가 '뒤로 한 칸'으로 대문에 돌아가게)
  GW.go = function (u) {
    var a = new URL(u, location.href);
    ss('gw_nav', a.pathname);
    location.href = a.href;
  };
  // 방의 🏠: 대문에서 들어왔으면 뒤로 한 칸, 아니면(QR 등으로 바로 열었을 때) 지금 화면을 대문으로 바꿈 → 화면이 쌓이지 않음
  GW.home = function () {
    if (ss('gw_nav') === location.pathname && history.length > 1) { history.go(guardOn ? -2 : -1); return false; }
    location.replace(new URL('../', location.href).href);
    return false;
  };
  GW.atGate = function () { ss('gw_nav', null); };
  // 팝업(창)이 열려 있을 때 뒤로가기 = 그 창만 닫기. 창이 없으면 원래대로 뒤로(대문 또는 앱 나가기).
  // items: [[창 선택자, 닫기 버튼 선택자], ...]  닫기 버튼이 안 보이면(예: 꼭 PIN 바꿔야 할 때) 뒤로가기로 안 닫음
  GW.backGuard = function (items) {
    var skip = 0, tm = null;
    function vis(el) { return !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }
    function top() {
      for (var i = items.length - 1; i >= 0; i--) {
        var w = document.querySelector(items[i][0]), b = document.querySelector(items[i][1]);
        if (w && b && vis(w) && vis(b)) return b;
      }
      return null;
    }
    function sync() {
      if (skip) return;
      var o = !!top();
      if (o && !guardOn) { try { history.pushState({ gwGuard: 1 }, ''); guardOn = true; } catch (e) {} }
      else if (!o && guardOn) { guardOn = false; skip++; history.back(); }
    }
    window.addEventListener('popstate', function () {
      if (skip) { skip--; setTimeout(sync, 0); return; } // 창을 버튼으로 닫아서 우리가 한 칸 물린 것
      if (guardOn) { guardOn = false; var b = top(); if (b) b.click(); setTimeout(sync, 60); }
    });
    var mo = new MutationObserver(function () { clearTimeout(tm); tm = setTimeout(sync, 40); });
    mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  };
  // ───── v6 (2026-11-29) 방 잠금 ─────
  // 운영자가 ⚙ 운영자 메뉴에서 '업데이트 중'으로 잠근 방은 운영자만 들어감.
  // 대문 칸을 눌러도, 주소(/coil/ 등)로 바로 들어와도 이 파일이 확인해서 안내 화면을 덮음.
  // v10 (2026-12-05): 방 이름 목록을 여기 적지 않음 — 이 파일(auth.js)이 있는 곳 바로 아래 폴더 이름이 방 열쇠 (/bbs/ → bbs).
  //   새 방 폴더를 만들고 rooms.json에 한 줄 넣으면 잠금·막기·이름 바꾸기가 저절로 먹음. 운영자방(settings)은 방이 아님.
  var ROOM = (function () {
    var base = '/'; try { var cs = document.currentScript; if (cs && cs.src) base = new URL('.', cs.src).pathname; } catch (e) {}
    var p = location.pathname, rest = p.indexOf(base) === 0 ? p.slice(base.length) : '';
    var k = (rest.match(/^([A-Za-z0-9_-]+)\//) || [])[1] || '';
    return k === 'settings' ? '' : k;
  })();
  // v7: 운영자가 명단에서 '못 들어가는 방'으로 정한 방 (운영자는 막지 않음)
  GW.deniedNow = function (room) { var c = lockCache(); return !c.sup && !!(c.deny && c.deny.indexOf(room) >= 0); };
  GW.room = ROOM;
  function lockCache() { try { return JSON.parse(ls('gw_locks') || 'null') || { locks: {}, sup: false }; } catch (e) { return { locks: {}, sup: false }; } }
  GW.locks = function () { // 대문·설정방에서도 씀 → { locks:{coil:true..}, sup }
    return post('st', 'locks', [ls(K.stTok) || ls(K.wlTok) || '']).then(function (r) {
      ls('gw_locks', JSON.stringify(r)); ls(K.stSup, r.sup ? 'Y' : null); GW.applyNames(r); return r;
    }, function () { return lockCache(); });
  };
  // v8: 운영자방에서 바꾼 이름 → data-gw-name="coil" 같은 글자를 바꿈 (안 바꾼 이름은 화면 그대로)
  GW.names = function () { return lockCache().names || {}; };
  GW.applyNames = function (st) {
    var n = (st && st.names) || GW.names();
    if (!document.body) return;
    [].forEach.call(document.querySelectorAll('[data-gw-name]'), function (el) { var k = el.getAttribute('data-gw-name'); if (n[k]) el.textContent = n[k]; });
    if (ROOM && n[ROOM]) document.title = n[ROOM];
  };
  GW.lockedNow = function (room) { var c = lockCache(); return !!(c.locks && c.locks[room]) && !c.sup; };
  function lockScreen(st) {
    var el = document.getElementById('gwLock'), tag = document.getElementById('gwLockTag');
    var on = !!(st.locks && st.locks[ROOM]), dn = !st.sup && !!(st.deny && st.deny.indexOf(ROOM) >= 0);
    if (el && el.getAttribute('data-k') !== (dn ? 'deny' : 'lock')) { el.parentNode.removeChild(el); el = null; }
    if ((on && !st.sup) || dn) {
      if (!el) {
        el = document.createElement('div'); el.id = 'gwLock'; el.setAttribute('data-k', dn ? 'deny' : 'lock');
        el.setAttribute('style', 'position:fixed;inset:0;z-index:2147483000;background:#f2f4f7;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif;color:#1d2430');
        el.innerHTML = (dn ? '<div style="font-size:64px;line-height:1">🚫</div><div style="font-size:24px;font-weight:700;margin:16px 0 8px">이 방은 들어갈 수 없어요</div>' +
          '<div style="font-size:17px;color:#5b6677;line-height:1.6">필요하면 운영자에게 말해 주세요.</div>'
          : '<div style="font-size:64px;line-height:1">🔧</div><div style="font-size:24px;font-weight:700;margin:16px 0 8px">지금 업데이트 중이에요</div>' +
          '<div style="font-size:17px;color:#5b6677;line-height:1.6">잠시 후 다시 들어와 주세요.<br>급한 일은 운영자에게 말해 주세요.</div>') +
          '<button type="button" id="gwLockHome" style="margin-top:28px;min-width:220px;height:52px;border:0;border-radius:12px;background:#1f6fb2;color:#fff;font:inherit;font-size:18px;font-weight:700">🏠 처음 화면으로</button>' +
          '<button type="button" id="gwLockRe" style="margin-top:12px;min-width:220px;height:46px;border:0;border-radius:12px;background:#e3e6eb;color:#1d2430;font:inherit;font-size:16px;font-weight:700">🔄 다시 확인</button>';
        document.body.appendChild(el);
        document.getElementById('gwLockHome').onclick = function () { GW.home(); };
        document.getElementById('gwLockRe').onclick = function () { GW.locks().then(lockScreen); };
      }
    } else if (el) el.parentNode.removeChild(el);
    if (on && st.sup) {
      if (!tag) {
        tag = document.createElement('div'); tag.id = 'gwLockTag';
        tag.setAttribute('style', 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:2147483000;background:#c62828;color:#fff;font-size:13px;font-weight:700;padding:6px 12px;border-radius:999px;pointer-events:none;white-space:nowrap;opacity:.9');
        tag.textContent = '🔒 잠긴 방 · 운영자만 들어옴';
        document.body.appendChild(tag);
      }
    } else if (tag) tag.parentNode.removeChild(tag);
  }
  if (ROOM) {
    var runLock = function () { GW.applyNames(); lockScreen(lockCache()); GW.locks().then(lockScreen); };
    if (document.body) runLock(); else document.addEventListener('DOMContentLoaded', runLock);
    window.addEventListener('pageshow', function (e) { if (e.persisted) GW.locks().then(lockScreen); });
  }
  window.GW = GW;
})();
