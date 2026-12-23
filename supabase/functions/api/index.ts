// 권선 작업실 서버 (Supabase Edge Function 'api') v1 — 2026-11-27 / v100 (2026-12-23): 매일 밤 백업에 소통라운지(글·댓글·수정기록)와 앱 설정 추가 / v99 (2026-12-13): 권선일지 최근 기록 기간 고르기 — recentRecords(token, days, 시작일, 끝일), 고른 날·기간이 오래돼도 빠짐없이 / v98 (2026-12-07): 상황판 관리자를 운영자방 '방별 관리자'에서 따로 정함(room.admins.board) — 상황판 ⚙ 관리(상황판 설정·부족 알림·QR 라벨 뽑기)만, 코일싱크 관리자는 지금처럼 상황판도 됨 / v97 (2026-12-06): 케이블 추천 '넘어가는 지점' 비율 wl.cableRatio(기본 0.4 = 5분의 2), getConfig.cableRatio · getCables/setCables ratio / v96 (2026-12-05): 포스코 등록표에 날짜별 재고(그날 끝 남은 양, usageWeek.stockDays) / v95 (2026-12-05): 상황판 ⚙ 관리 '작업 진행에 권선일지 기록' 보이기/숨기기(숨기면 최근 3일 코일 등록만 최신순), 작업 진행에서 TEST- 작업 뺌 / v92 (2026-12-05): 권선일지 'Lead선(가닥)'(3·6) + '케이블 사이즈' 칸, 관리자 '현장 케이블 사이즈' 목록 / v93 (12-05): 칸 이름 '케이블사이즈(현장보유기준)', 관리자는 사이즈만 적고 허용전류는 서버 표준표, 기록하기 칸 보이기·숨기기 화면(getFields·setHidden) / v94 (12-05): 기록하기 버튼 값 하나씩 보이기·숨기기(wl.optOff, setOptOff) / v84 (2026-12-01): 게시판 app 'bb' + 방 'bbs' / v85 (2026-12-01): 방별 관리자 (운영자방 '방별 관리자' 칸, 새 방은 ADMIN_ROOMS에 한 줄) / v86 (2026-12-03): 일반 환선 규격별 부족 알림 기준·규격 쉼(비활성) / v87 (2026-12-03): 사진 보기 = 로그인 확인 뒤 서버가 구글 도우미에게 사진을 받아 내려줌 (드라이브는 비공개 그대로) / v88 (2026-12-05): 방 목록을 저장소 맨 위 rooms.json 한 파일에서 읽음 (rooms.ts) / v89 (2026-12-05): 권선일지 예전 기록 넣기 (관리자, extra.예전 기록 · 찾아보기에만) / v90 (2026-12-05): 예전 기록 작업한 날 빈칸 허용 / v91 (2026-12-05): 예전 기록 문구 작업날짜
// 구글 Apps Script 세 개(작업기록 v30 · 코일 관리 v34 · ⚙ 설정방 v3)가 하던 일을 그대로 옮김.
// 화면은 지금처럼 { app, fn, args } 를 보내고 { ok, v } 또는 { ok:false, e } 를 받음.
//   app: 'wl' = 작업기록, 'co' = 코일 관리, 'st' = 설정방, 'sys' = 구글 도우미(비밀 열쇠 필요)
// 보안: 표는 모두 RLS가 켜져 있고 정책이 없어 공개 키로는 못 읽음. 여기서만 서비스 키(환경변수)로 다룸.
//       서비스 키는 Supabase가 이 함수에 넣어 주는 환경변수에만 있고, 코드·깃허브에는 없음.
// 권선 기록·코일 이력은 지우는 기능이 없음 (취소도 되돌림 줄을 더함).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { LOCK_ROOMS, HOME_ROOMS, ADMIN_ROOMS, ADMIN_NOTE } from './rooms.ts'; // v88: 방 목록 = rooms.json

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const VERSION = 'sb1';
const LOGIN_MARK = '[로그인]';
// 임시 PIN은 코드에 적지 않고 Supabase 비밀값(Edge Function Secrets) GW_TEMP_PIN 에서 읽음 (v82, 2026-11-30)
const TEMP_PIN = String(Deno.env.get('GW_TEMP_PIN') ?? '').trim();
function tempPin() { if (!TEMP_PIN) err('임시 PIN 비밀값(GW_TEMP_PIN)이 아직 설정되지 않았습니다. 운영자에게 말해 주세요.'); return TEMP_PIN; }
const TOKEN_DAYS = 30;
const DAY = 86400000;

// ───────────────── 공통 도구 ─────────────────
function kst(ms?: number) { return new Date((ms ?? Date.now()) + 9 * 3600000).toISOString(); }
function nowStr() { const k = kst(); return k.slice(0, 10) + ' ' + k.slice(11, 16); }
function today() { return kst().slice(0, 10); }
function dayStr(ms: number) { return kst(ms).slice(0, 10); }
function normName(s: any) { return String(s ?? '').replace(/\s+/g, ''); }
function num(v: any) { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : NaN; }
function r2(n: number) { return Math.round(n * 100) / 100; }
function txt(v: any) { const s = String(v ?? '').trim(); return /^[=+\-@]/.test(s) ? "'" + s : s; }
async function sha256hex(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function pinHash(salt: string, pin: string) { return 'h' + await sha256hex(String(salt) + String(pin)); }
function randHex(n = 32) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); }
function uuid() { return crypto.randomUUID(); }
function err(m: string): never { throw new Error(m); }
async function q(p: PromiseLike<any>): Promise<any> {
  const { data, error } = await p;
  if (error) throw new Error('저장소 오류: ' + (error.message || error));
  return data;
}
async function getSetting(key: string, def: any) {
  const r = await q(db.from('app_settings').select('value').eq('key', key).maybeSingle());
  return r ? (r as any).value : def;
}
async function putSetting(key: string, value: any) {
  await q(db.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() }));
}
async function secret(key: string) {
  const r: any = await q(db.from('app_secrets').select('value').eq('key', key).maybeSingle());
  return r ? String(r.value) : '';
}
// 구글 도우미(Apps Script)에게 일 시키기: 사진 저장, 메일, 백업 파일 쓰기
async function google(op: string, data: any) {
  const url = await secret('gas_url'), key = await secret('gas_key');
  if (!url || !key) err('구글 도우미 주소가 아직 설정되지 않았습니다.');
  const r = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: 'bridge', args: [key, op, data] }) });
  const j = await r.json().catch(() => null);
  if (!j || !j.ok) err('구글 도우미 오류: ' + ((j && j.e) || r.status));
  return j.v;
}
function bg(p: Promise<any>) { // 응답을 먼저 보내고 뒤에서 마저 함
  const er = (globalThis as any).EdgeRuntime;
  if (er && er.waitUntil) er.waitUntil(p.catch(() => {})); else p.catch(() => {});
}

// ───────────────── 사람 명단 · 로그인 (세 방이 같이 씀) ─────────────────
type Person = { id: number; name: string; wl_admin: boolean; owner: boolean; coil_admin: boolean; off: boolean; salt: string; pin_hash: string; temp: boolean; reg_at: string; last_seen: string };
async function people(): Promise<Person[]> {
  return (await q(db.from('people').select('*').order('sort').order('id'))) as any;
}
// 등급: 운영자(전체관리 Y) > 관리자 > 팀원. 운영자가 아무도 없으면 작업기록 관리자가 운영자 (예전 규칙, 잠김 방지)
function roles(P: Person[], p: Person) {
  const anyOwner = P.some((x) => x.owner && !x.off);
  const owner = p.owner || (!anyOwner && p.wl_admin);
  const anyCoil = P.some((x) => x.coil_admin);
  return {
    owner,
    wlAdmin: owner || p.wl_admin,
    coilAdmin: owner || p.coil_admin || (!anyCoil && p.wl_admin),
  };
}
function findP(P: Person[], name: any) { const n = normName(name); return P.find((u) => normName(u.name) === n); }
// v79 (2026-11-29): ⏸ 중지 = 로그인만 잠시 막음(PIN·기록 그대로, 다시 풀 수 있음). 🚪 탈퇴 = off(사용 안 함)와 같음: 로그인 불가, 명단에서 접어 둠, 기록은 이름 그대로 영구 보존
async function pauses(): Promise<any> { const v = await getSetting('people.paused', {}); return v && typeof v === 'object' ? v : {}; }
const PAUSE_MSG = '⏸ 지금은 사용이 잠시 멈춰 있어요. 운영자에게 말해 주세요.';
const LEFT_MSG = '🚪 탈퇴한 이름이에요. 다시 쓰려면 운영자에게 말해 주세요.';

async function login(app: string, name: string, pin: string) {
  const key = normName(name), now = Date.now();
  const f: any = await q(db.from('login_fails').select('*').eq('name_key', key).maybeSingle());
  const fails = f && f.until_ms > now ? f.fails : 0;
  if (fails >= 5) err('PIN을 5번 틀려서 10분 동안 잠겼습니다. 잠시 뒤에 다시 해보세요.');
  const P = await people(), u = findP(P, name);
  if (u && u.off) err(LEFT_MSG);
  if (u && (await pauses())[u.id]) err(PAUSE_MSG);
  if (!u || u.off || !u.salt || (await pinHash(u.salt, String(pin ?? '').trim())) !== u.pin_hash) {
    await q(db.from('login_fails').upsert({ name_key: key, fails: fails + 1, until_ms: now + 600000 }));
    const left = 4 - fails;
    err('이름 또는 PIN이 맞지 않습니다.' + (left <= 0 ? ' 10분 동안 잠깁니다.' : left <= 2 ? ' (' + left + '번 더 틀리면 10분 잠김)' : '') + (app === 'co' ? ' 등록은 관리자에게 부탁하세요.' : ''));
  }
  await q(db.from('login_fails').delete().eq('name_key', key));
  const token = randHex(32);
  await q(db.from('sessions').insert({ token_hash: await sha256hex(token), person_id: u.id, created_ms: now, last_ms: now }));
  await q(db.from('people').update({ last_seen: nowStr() }).eq('id', u.id));
  // 30일 넘게 안 쓴 출입증 정리
  bg(q(db.from('sessions').delete().lt('last_ms', now - TOKEN_DAYS * DAY)));
  const R = roles(P, u);
  return { token, name: u.name, admin: app === 'co' ? R.coilAdmin : R.wlAdmin, owner: R.owner, sup: R.owner, mustChange: u.temp };
}
type Me = { id: number; name: string; admin: boolean; owner: boolean; wlAdmin: boolean; coilAdmin: boolean; mustChange: boolean; token: string; P: Person[]; p: Person };
async function me(token: any, app: string): Promise<Me> {
  if (!token) err(LOGIN_MARK + ' 다시 로그인해 주세요.');
  const th = await sha256hex(String(token));
  const s: any = await q(db.from('sessions').select('*').eq('token_hash', th).maybeSingle());
  if (!s) err(LOGIN_MARK + ' 다시 로그인해 주세요.');
  const [P, pz] = await Promise.all([people(), pauses()]), u = P.find((x) => x.id === s.person_id);
  if (u && pz[u.id]) { await q(db.from('sessions').delete().eq('person_id', u.id)); err(LOGIN_MARK + ' ' + PAUSE_MSG); }
  if (!u || u.off || !u.pin_hash) { await q(db.from('sessions').delete().eq('token_hash', th)); err(LOGIN_MARK + ' PIN이 바뀌었거나 명단에서 빠졌습니다. 다시 로그인해 주세요.'); }
  const now = Date.now();
  if (now - s.last_ms > TOKEN_DAYS * DAY) { await q(db.from('sessions').delete().eq('token_hash', th)); err(LOGIN_MARK + ' ' + TOKEN_DAYS + '일 넘게 안 써서 로그인이 끝났습니다. 다시 로그인해 주세요.'); }
  if (now - s.last_ms > 3600000) bg(Promise.all([q(db.from('sessions').update({ last_ms: now }).eq('token_hash', th)), q(db.from('people').update({ last_seen: nowStr() }).eq('id', u.id))]));
  const R = roles(P, u);
  return { id: u.id, name: u.name, admin: app === 'co' ? R.coilAdmin : R.wlAdmin, owner: R.owner, wlAdmin: R.wlAdmin, coilAdmin: R.coilAdmin, mustChange: u.temp, token: String(token), P, p: u };
}
async function logout(token: any) {
  if (token) await q(db.from('sessions').delete().eq('token_hash', await sha256hex(String(token))));
  return { ok: true };
}
async function changePin(app: string, token: any, oldPin: any, newPin: any) {
  const m = await me(token, app);
  newPin = String(newPin ?? '').trim();
  if (!/^\d{4,8}$/.test(newPin)) err('새 PIN은 숫자 4~8자리로 정해주세요.');
  if (TEMP_PIN && newPin === TEMP_PIN) err(TEMP_PIN + '은 임시 PIN이라 쓸 수 없습니다. 다른 숫자로 정해주세요.');
  if ((await pinHash(m.p.salt, String(oldPin ?? '').trim())) !== m.p.pin_hash) err('지금 PIN이 맞지 않습니다.');
  const salt = uuid();
  await q(db.from('people').update({ salt, pin_hash: await pinHash(salt, newPin), temp: false }).eq('id', m.id));
  // 다른 휴대폰 출입증은 끝냄 (지금 이 휴대폰은 그대로)
  const th = await sha256hex(m.token);
  await q(db.from('sessions').delete().eq('person_id', m.id).neq('token_hash', th));
  if (app === 'st') await stLog(m.name, '내 PIN 바꿈', m.name, '', '');
  return { ok: true };
}
async function resetPinRow(u: Person) {
  const salt = uuid();
  await q(db.from('people').update({ salt, pin_hash: await pinHash(salt, tempPin()), temp: true }).eq('id', u.id));
  await q(db.from('sessions').delete().eq('person_id', u.id)); // 그 사람 휴대폰은 다시 로그인
}
async function stLog(who: string, what: string, target: string, before: any, after: any) {
  await q(db.from('settings_log').insert({ at: nowStr(), who, what, target, before: String(before ?? ''), after: String(after ?? '') }));
}

// ═════════════════ 작업기록 앱 (wl) ═════════════════
const KINDS: any = {
  motor: { sheet: '모터재권선', title: '모터 재권선', fields: [
    ['ledgerNo', '작업번호', 'text'], ['customer', '고객·설비', 'text'], ['maker', '제조사', 'text'],
    ['target', '권선 대상', 'pick', ['고정자', '회전자']], ['kw', '출력(kW)', 'num'],
    // v10 (5단계): 극수·전압·주파수는 버튼(기본 4극·440V·60Hz), 회전수는 화면에서 뺌(옛 기록 값은 그대로 보관), 슬롯수는 극수별 버튼
    ['poles', '극수', 'pick', ['2', '4', '6', '8', '10', '12']], ['volt', '전압(V)', 'pick', ['220', '380', '440', '3300', '6600']],
    ['hz', '주파수(Hz)', 'pick', ['60', '50']], ['rpm', '회전수(rpm)', 'num'], ['slots', '슬롯수', 'slots'],
    ['windType', '권선형식(2층 중첩권, 단층 중첩권/동심권)', 'pick', ['2층 중첩권', '단층 중첩권', '단층 동심권']],
    ['wireKind', '코일 종류', 'pick', ['AIW', '인버터', '인롤', '기타']],
    ['wire', '코일선경(mm)', 'wire', ['0.7', '0.75', '0.8', '0.85', '0.9', '0.95', '1.0', '1.1', '1.2', '1.3', '1.4']],
    ['strands', '가닥수', 'step'], ['turns', '코일턴수', 'step'], ['series', '직렬수', 'step'], ['parallel', '병렬수', 'text'],
    ['pitch', '피치', 'pitch'], ['connMode', '결선 방식', 'pick', ['이극', '동극']], ['conn', '결선', 'pick', ['1Y', '2Y', '3Y', '4Y', '1Δ', '2Δ', '3Δ', '4Δ', '1Y-Δ', '2Y-Δ', '3Y-Δ', '4Y-Δ']],
    // v92 (12-05): 리드수 → 'Lead선(가닥)', 보기 3·6만(9는 직접 입력). 옆에 케이블 사이즈(예 14SQ) — 추천은 관리자 '현장 케이블 사이즈' 목록에서만
    ['leads', 'Lead선(가닥)', 'pick', ['3', '6']], ['cable', '케이블사이즈(현장보유기준)', 'cable'], ['coilKg', '폐코일 무게(kg)', 'num'], ['memo', '메모', 'area'],
  ] },
  coil: { sheet: '마그네틱코일', title: '마그네틱 코일', fields: [
    ['ledgerNo', '작업번호', 'text'], ['maker', '제조사', 'text'], ['model', '모델명', 'text'], ['kw', '출력(kW)', 'num'],
    ['size', '코일 배치 타입', 'select', ['단일 코일형', '다극코일형', '기타']],
    ['ringID', '보빈 내경(mm)', 'num', [], { when: 'size', is: '단일 코일형' }], ['ringOD', '보빈 외경(mm)', 'num', [], { when: 'size', is: '단일 코일형' }],
    ['ringH', '보빈 높이(mm)', 'num', [], { when: 'size', is: '단일 코일형' }],
    ['coilPoles', '극편 개수', 'select', ['2', '4', '6', '8', '12'], { when: 'size', is: '다극코일형' }],
    ['mpID', '내경 ID(mm)', 'num', [], { when: 'size', is: '다극코일형' }], ['mpOD', '코어 외경 OD(mm)', 'num', [], { when: 'size', is: '다극코일형' }],
    ['mpH', '극편 높이 H(mm)', 'num', [], { when: 'size', is: '다극코일형' }],
    ['coilVolt', '코일전압(V)', 'list', ['24', '110', '220', '380', '440']], ['acdc', 'AC/DC', 'list', ['AC', 'DC']],
    ['hz', '주파수(Hz)', 'list', ['60', '50', '50/60']], ['turns', '코일턴수', 'num'],
    ['wire', '코일선경(mm)', 'wire', ['0.7', '0.75', '0.8', '0.85', '0.9', '0.95', '1.0', '1.1', '1.2', '1.3', '1.4']],
    ['ohm', '코일저항(Ω)', 'num'], ['bobbin', '보빈치수(내경, 외경, 높이)', 'text', [], { when: 'size', is: '기타' }],
    ['coilG', '코일무게(g)', 'num'], ['memo', '메모', 'area'],
  ] },
};
const RANGES = {
  motor: { kw: [0.1, 2000], rpm: [100, 3600], slots: [6, 200], strands: [1, 40], turns: [1, 300], leads: [3, 12], coilKg: [0.05, 1000], wire: [0.1, 3.0] },
  coil: { kw: [0.01, 2000], turns: [10, 30000], ohm: [0.01, 10000], wire: [0.05, 3.0], coilG: [1, 100000], ringID: [1, 1000], ringOD: [1, 1500], ringH: [1, 1000], mpID: [1, 1000], mpOD: [1, 1500], mpH: [1, 1000] },
};
// v9: 작업기록 관리자는 그 방 자료(현황·수정기록·엑셀·사진)까지. 사람·권한·백업은 설정방(운영자)
// 화면에서만 뺀 칸 (옛 기록 값·엑셀·백업에는 그대로 남음)
const FORM_GONE: any = { motor: ['rpm'] };
const ADMIN_LITE = ['stats', 'changeLog', 'links', 'exportAll', 'recent', 'checks', 'checkOk', 'getCables', 'setCables']; // v92: 케이블 사이즈 목록은 작업기록 관리자도
// v92 (12-05): 현장 케이블 사이즈 목록 app_settings 'wl.cables' = [{ s:'14SQ', a:88 }] (a = 허용전류 A, 추천 계산에 씀).
// v93 (12-05 경선 님): 관리자는 사이즈만 적음. 허용전류는 아래 표준표(600V IV 전선 공중 1가닥, 주위 30℃)에서 서버가 붙임.
// 표에 없는 사이즈(예 16SQ·25SQ)는 앞뒤 사이즈 사이를 비례로 어림. 처음 목록(아직 저장 전) = 표 전체
const CABLE_AMP: [number, number][] = [[1.25, 19], [2, 27], [3.5, 37], [5.5, 49], [8, 61], [14, 88], [22, 115], [30, 139], [38, 162], [50, 190], [60, 217], [80, 257], [100, 298], [125, 344], [150, 395], [200, 469], [250, 556], [325, 650], [400, 745], [500, 842]];
function cableAmp(sq: number) {
  const T = CABLE_AMP; if (!(sq > 0)) return 0;
  for (let i = 0; i < T.length; i++) {
    if (T[i][0] === sq) return T[i][1];
    if (T[i][0] > sq) { if (!i) return Math.round(T[0][1] * Math.pow(sq / T[0][0], 0.62)); const [x0, y0] = T[i - 1], [x1, y1] = T[i]; return Math.round(y0 + (y1 - y0) * (sq - x0) / (x1 - x0)); }
  }
  const L = T[T.length - 1]; return Math.round(L[1] * Math.pow(sq / L[0], 0.62));
}
const CABLE_DEF = CABLE_AMP.filter((x) => x[0] >= 2 && x[0] <= 325).map((x) => ({ s: x[0] + 'SQ', a: x[1] }));
// v97 (12-06 경선 님): 보유 두 사이즈 사이에서 아래 사이즈를 쓰는 범위 (0.4 = 간격의 5분의 2까지 아래, 넘으면 위)
async function wlCableRatio() { const v = Number(await getSetting('wl.cableRatio', 0.4)); return v > 0 && v < 1 ? v : 0.4; }
async function wlCables() { const v = await getSetting('wl.cables', null); return Array.isArray(v) ? v.map((x: any) => ({ s: x.s, a: cableAmp(parseFloat(x.s)) })) : CABLE_DEF; }
function cableName(t: string) { t = String(t || '').trim().toUpperCase().replace(/\s+/g, '').replace(/(MM2|MM²|㎟|SQ)$/i, ''); return /^\d+(\.\d+)?$/.test(t) ? t + 'SQ' : ''; }
const GUIDE_URL: any = { mp: 'https://s2badaro-tech.github.io/gwonseon-home/worklog/guide_mp.jpg' };
function kindDef(k: string) { const d = KINDS[k]; if (!d) err('알 수 없는 종류: ' + k); return d; }
function cellTxt(v: any) { const s = String(v ?? ''); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function vget(r: any, key: string) { const v = r.vals ? r.vals[key] : undefined; return v === undefined || v === null ? '' : String(v); }
// v89 (12-05): 예전 기록(노트에 적던 옛 작업) = extra['예전 기록']에 넣은 사람·날을 적어 둠. 찾아보기에만 보이고 현황·통계·상황판·확인할 기록에는 안 섞임
const OLD_KEY = '예전 기록';
function isOld(r: any) { return !!(r && r.extra && r.extra[OLD_KEY]); }
function sizeFix(v: string) { return v === '링형' ? '단일 코일형' : v; }

async function wlKinds() {
  const hidden: string[] = await getSetting('wl.hidden', []);
  const lists: any = await getSetting('wl.lists', {});
  const H: any = {}; hidden.forEach((t) => { t = String(t).replace(/\s*:\s*/, ':').trim(); if (t) H[t] = 1; });
  const out: any = {};
  Object.keys(KINDS).forEach((k) => {
    const tag = k === 'motor' ? '모터:' : '코일:';
    out[k] = { title: KINDS[k].title, fields: KINDS[k].fields.filter((f: any) => !H[f[1]] && !H[tag + f[1]] && (FORM_GONE[k] || []).indexOf(f[0]) < 0).map((f: any) => {
      const l = lists[tag + f[1]] || lists[f[1]]; const g = f.slice(); if (l && l.length) g[3] = l; return g;
    }) };
  });
  return out;
}
async function getConfig(token: any) {
  let m: Me;
  try { m = await me(token, 'wl'); } catch (_e) { return { login: true }; }
  return { kinds: await wlKinds(), me: { name: m.name, admin: m.admin, owner: m.owner, mustChange: m.mustChange }, opts: { editOwnOnly: (await getSetting('wl.editOwnOnly', false)) === true }, ranges: RANGES, coilSpecs: await wlCoilSpecs(), cables: await wlCables(), cableRatio: await wlCableRatio(), optOff: await getSetting('wl.optOff', null), checks: m.admin ? await wlCheckCount().catch(() => 0) : 0 };
}
// v70: 작업기록 선경 확인용 = 코일 앱에 등록된 규격 목록 그대로 (코일 관리 화면에서 고치면 여기도 같이 바뀜, 따로 관리 안 함)
async function wlCoilSpecs() {
  try {
    const S = await coSet(), out: any = {};
    Object.keys(S.specsBy || {}).forEach((k) => { if (k !== '인롤') out[k] = (S.specsBy[k] || []).map((x: string) => specTxt(x)); });
    out['인롤'] = (await coTypes()).filter((t: any) => t.spec).map((t: any) => specTxt(t.spec));
    return out;
  } catch (_e) { return null; }
}
async function findSame(kind: string, key: string, value: any, token: any) {
  await me(token, 'wl');
  const def = kindDef(kind), f = def.fields.find((x: any) => x[0] === key);
  const want = String(value ?? '').replace(/\s+/g, '').toLowerCase();
  if (!f || !want) return [];
  let rows: any[];
  if (key === 'ledgerNo') rows = await q(db.from('work_records').select('*').eq('kind', kind).ilike('ledger_no', '%' + String(value).trim().replace(/[%_]/g, '') + '%').order('seq').limit(200));
  else rows = await q(db.from('work_records').select('*').eq('kind', kind).order('seq'));
  const sumKeys = kind === 'motor' ? ['target', 'kw', 'poles'] : ['size', 'turns', 'wire'];
  return rows.filter((r) => vget(r, key).replace(/\s+/g, '').toLowerCase() === want).slice(0, 20)
    .map((r) => ({ id: r.record_id, date: isOld(r) ? '📒예전 ' + (r.recorded_at.slice(0, 10) || '작업날짜 모름') : r.recorded_at, author: r.author, sum: sumKeys.map((k) => vget(r, k)).filter(String).join(' ') }));
}
// v2 (2단계 오프라인 저장): 휴대폰이 같은 저장을 두 번 보내도(신호가 끊겨 대답을 못 받은 경우) 한 번만 처리.
// 요청ID를 먼저 선점하고, 끝나면 결과를 남겨 둠. 같은 ID가 또 오면 남겨 둔 결과를 그대로 돌려줌.
async function onceReq(reqId: any, fn: () => Promise<any>): Promise<any> {
  const id = String(reqId || '').slice(0, 80);
  if (!id) return fn();
  const { error } = await db.from('req_claims').insert({ req_id: id });
  if (error) {
    if (!/duplicate|unique/i.test(error.message)) err('저장소 오류: ' + error.message);
    for (let i = 0; i < 10; i++) {
      const r: any = await q(db.from('req_claims').select('result').eq('req_id', id).maybeSingle());
      if (r && r.result) return Object.assign({}, r.result, { dup: true });
      await new Promise((ok) => setTimeout(ok, 500));
    }
    err('응답 없음 (같은 기록을 저장하는 중입니다)');
  }
  try {
    const out = await fn();
    await db.from('req_claims').update({ result: out ?? { ok: true } }).eq('req_id', id);
    return out;
  } catch (e) {
    await db.from('req_claims').delete().eq('req_id', id);
    throw e;
  }
}
async function saveRecord(rec: any, token: any) {
  const m = await me(token, 'wl');
  rec = rec || {};
  const kind = rec.kind, def = kindDef(kind), now = nowStr();
  const old: any = rec.id ? await q(db.from('work_records').select('*').eq('record_id', String(rec.id)).maybeSingle()) : null;
  if (old && old.kind !== kind) err('기록 종류가 맞지 않습니다.');
  if (old && (await getSetting('wl.editOwnOnly', false)) === true && !m.admin && normName(old.author) !== normName(m.name)) err('[권한] 남의 기록은 관리자만 고칠 수 있습니다. 관리자에게 말해 주세요.');
  const vals: any = Object.assign({}, old ? old.vals : {});
  def.fields.forEach((f: any) => {
    if (!rec.values || rec.values[f[0]] === undefined) return; // 화면에서 숨긴 칸은 그대로 둠
    let v: any = String(rec.values[f[0]]).trim();
    if ((f[2] === 'num' || f[2] === 'step' || f[2] === 'slots') && v !== '' && !isNaN(Number(v))) v = String(Number(v));
    if (f[2] === 'cable' && cableName(v)) v = cableName(v); // v92: '14' · '14sq' · '14mm2' → '14SQ'
    vals[f[0]] = v;
  });
  let photo = old ? old.photo : '';
  if (rec.photo && rec.photo.data) {
    const id = String(rec.id || old?.record_id || 'R' + Date.now());
    const url = await google('uploadPhoto', { name: rec.photo.name || id + '.jpg', type: rec.photo.type || 'image/jpeg', data: rec.photo.data });
    photo = (photo ? photo + '\n' : '') + url;
  }
  if (old) {
    await q(db.from('work_records').update({ vals, photo, ledger_no: vals.ledgerNo || '', edited_at: now, editor: m.name }).eq('record_id', old.record_id));
    const logs: any[] = [];
    def.fields.concat([[null, '사진']]).forEach((f: any) => {
      const a = f[0] ? cellTxt(vget(old, f[0])) : cellTxt(old.photo), b = f[0] ? cellTxt(vals[f[0]] ?? '') : cellTxt(photo);
      if (a !== b) logs.push({ at: now, who: m.name, kind_title: def.title, record_id: old.record_id, ledger_no: cellTxt(vals.ledgerNo || ''), field: f[1], before: a, after: f[1] === '사진' ? '(사진 추가) ' + b : b });
    });
    if (logs.length) await q(db.from('work_edits').insert(logs));
    if (!isOld(old)) await wlCheckSync(old.record_id, kind, vals, m, true);
    return { ok: true, id: old.record_id };
  }
  const id = String(rec.id || 'R' + Date.now());
  if (rec.legacy) { // v89: 예전 기록 넣기 (관리자만). 날짜 = 실제 작업한 날, 작성자 = 원래 작업자(모르면 '(모름)')
    if (!m.admin) err('[권한] 예전 기록은 관리자만 넣을 수 있습니다.');
    const d = String(rec.legacy.date || '').trim(), worker = String(rec.legacy.worker || '').trim().replace(/^[=+\-@']+/, '').slice(0, 20);
    if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < '1970-01-01' || d > today())) err('작업날짜가 이상합니다: ' + d); // v90: 노트에 날짜가 없으면 빈칸 허용
    await q(db.from('work_records').insert({ record_id: id, kind, recorded_at: d ? d + ' 00:00' : '', author: worker || '(모름)', ledger_no: vals.ledgerNo || '', vals, photo, extra: { [OLD_KEY]: '넣은 사람 ' + m.name + ' · ' + now } }));
    return { ok: true, id, old: true };
  }
  // v2: 신호가 없어 늦게 올라온 기록은 휴대폰에서 실제로 저장한 시각으로 남김
  await q(db.from('work_records').insert({ record_id: id, kind, recorded_at: usedAt(rec.ts) || now, author: m.name, ledger_no: vals.ledgerNo || '', vals, photo }));
  await wlCheckSync(id, kind, vals, m, false);
  return { ok: true, id };
}
// ───── v71: 관리자 확인할 기록 (경고 뜬 채 저장 · 버튼에 없는 숫자를 직접 친 기록). 기록은 그대로 저장, 확인 목록(wl_checks)에만 올림 ─────
const STRAND_WARN = 20;
const SLOTS_BY_POLES: any = { '2': [24, 36, 48], '4': [36, 48, 60, 72], '6': [36, 54, 72, 90], '8': [48, 72, 96], '10': [60, 90, 120], '12': [72, 108, 144] };
function wlFlags(kind: string, vals: any, K: any, specs: any) {
  const out: string[] = [], g = (k: string) => String(vals[k] ?? '').trim();
  const wire = g('wire'), wk = kind === 'motor' ? g('wireKind').toUpperCase() : '', inroll = wk === '인롤';
  if (wire) {
    const ents = wire.split(/[,，\/+]/).map((p) => p.trim()).filter(String);
    if (!inroll) {
      const many = ents.map((p) => p.match(/^([0-9]*\.?[0-9]+)\s*[×xX*]\s*([0-9]+)$/)).filter((m) => m && Number(m[2]) >= STRAND_WARN).map((m: any) => specTxt(m[1]) + '×' + m[2]);
      if (many.length) out.push('가닥수 ' + STRAND_WARN + ' 이상: ' + many.join(', '));
    }
    if (specs) {
      const key = Object.keys(specs).find((k) => k.toUpperCase() === wk);
      const L: any = {}; (key ? [key] : Object.keys(specs).filter((k) => k !== '인롤')).forEach((k) => (specs[k] || []).forEach((x: string) => { L[specTxt(x)] = 1; }));
      if (Object.keys(L).length) {
        const sz = ents.map((p) => (inroll ? p : p.replace(/\s*[×xX*]\s*[0-9]+$/, ''))).filter((x) => x && !L[specTxt(x)]);
        if (sz.length) out.push('현장에 없는 코일: ' + Array.from(new Set(sz)).join(', '));
      }
    }
  }
  if (!inroll && !out.some((x) => x.indexOf('가닥수') === 0) && Number(g('strands')) >= STRAND_WARN) out.push('가닥수 ' + STRAND_WARN + ' 이상: ' + g('strands'));
  // v77: 극수·이극/동극에 안 맞는 병렬 수 결선 (이극 k=극수, 동극 k=극수÷2, k가 병렬 수로 나누어떨어져야 함)
  if (kind === 'motor') {
    const P = parseInt(g('poles'), 10), cm = g('conn').match(/^\s*(\d+)\s*(Y|Δ|D)/i), con = g('connMode') === '동극';
    if (P >= 2 && P % 2 === 0 && cm) { const N = parseInt(cm[1], 10), k = con ? P / 2 : P; if (N && k % N) out.push('결선 안 맞음: ' + P + '극 ' + (con ? '동극' : g('connMode') === '이극' ? '이극' : '') + ' ' + g('conn')); }
  }
  const isNum = (v: string) => v !== '' && !isNaN(Number(v));
  (K[kind] ? K[kind].fields : []).forEach((f: any) => {
    const v = g(f[0]); if (!isNum(v)) return;
    if (['pick', 'list', 'select'].indexOf(f[2]) >= 0 && f[3] && f[3].length && f[3].every((o: string) => isNum(String(o).split('/')[0]))) {
      if (!f[3].some((o: string) => Number(o) === Number(v) || o === v)) out.push('직접 입력: ' + f[1] + ' ' + v);
    }
    if (f[2] === 'slots') { const L = SLOTS_BY_POLES[g('poles')]; if (L && L.indexOf(Number(v)) < 0) out.push('직접 입력: ' + f[1] + ' ' + v); }
  });
  return out;
}
async function wlCheckSync(id: string, kind: string, vals: any, m: Me, isEdit: boolean) {
  try {
    if (/^TEST-/i.test(id) || /^TEST-/i.test(String(vals.ledgerNo || ''))) return; // 부하 시험 기록은 안 올림
    const old: any = await q(db.from('wl_checks').select('*').eq('record_id', id).maybeSingle());
    if (isEdit && m.admin) { // 관리자가 고치면 확인한 것으로 봄
      if (old && !old.done_at) await q(db.from('wl_checks').update({ done_at: nowStr(), done_by: m.name, done_how: '수정' }).eq('record_id', id));
      return;
    }
    const reasons = wlFlags(kind, vals, await wlKinds(), await wlCoilSpecs());
    const kept = old && !old.done_at ? (old.reasons || []).filter((r: string) => r.indexOf(REQ_MARK) === 0 || r.indexOf(EXTRA_MARK) === 0) : []; // v74: 수정 요청·코일 추가 사용 줄은 남김
    if (!reasons.length && !kept.length) {
      if (old && !old.done_at) await q(db.from('wl_checks').update({ done_at: nowStr(), done_by: m.name, done_how: '고쳐서 경고 없어짐' }).eq('record_id', id));
      return;
    }
    if (old && old.done_at && JSON.stringify(old.reasons) === JSON.stringify(reasons)) return; // 이미 확인한 내용 그대로면 다시 안 올림
    kept.forEach((r: string) => { if (reasons.indexOf(r) < 0) reasons.push(r); }); // 남이 넣은 수정 요청·코일 추가 사용은 지우지 않음
    await q(db.from('wl_checks').upsert({ record_id: id, kind, ledger_no: String(vals.ledgerNo || ''), author: old ? old.author : m.name, reasons, created_at: old ? old.created_at : nowStr(), done_at: null, done_by: null, done_how: null }));
  } catch (e) { console.error('wlCheckSync', e); }
}
// v72: 남의 기록 🙋 수정 요청 → 확인할 기록에 같이 뜸. 요청 내용은 수정기록(work_edits)에도 영구로 남김
const REQ_MARK = '🙋 수정 요청';
// v74: 코일 추가 사용(한 번 더 감음) — 코일 앱에서 사유와 함께 저장하면 그 작업 기록의 '확인할 기록'에 한 줄씩 올라감. 수정기록에도 영구로 남김
const EXTRA_MARK = '➕ 코일 추가 사용';
const EXTRA_REASONS = ['코일 불량', '턴수 오차', '작업자 실수', '기타'];
async function extraCheck(job: string, line: string, who: string) {
  try {
    const no = String(job || '').trim().split(/\s+/)[0]; if (!no || isTestNo(no)) return;
    const rs: any[] = await q(db.from('work_records').select('*').eq('ledger_no', no).order('seq', { ascending: false }).limit(1));
    const r = rs[0]; if (!r) return;
    const old: any = await q(db.from('wl_checks').select('*').eq('record_id', r.record_id).maybeSingle());
    const reasons = old && !old.done_at ? (old.reasons || []).concat([line]) : [line];
    await q(db.from('wl_checks').upsert({ record_id: r.record_id, kind: r.kind, ledger_no: no, author: r.author, reasons, created_at: old && !old.done_at ? old.created_at : nowStr(), done_at: null, done_by: null, done_how: null }));
    await q(db.from('work_edits').insert({ at: nowStr(), who, kind_title: KINDS[r.kind].title, record_id: r.record_id, ledger_no: no, field: '코일 추가 사용', before: '', after: line.replace(EXTRA_MARK + ' ', '') }));
  } catch (e) { console.error('extraCheck', e); }
}
async function editRequest(token: any, id: any, text: any) {
  const m = await me(token, 'wl');
  id = String(id || ''); const t = String(text || '').trim().slice(0, 300);
  if (!t) err('무엇이 틀렸는지 적어 주세요.');
  const r: any = await q(db.from('work_records').select('*').eq('record_id', id).maybeSingle());
  if (!r) err('기록을 찾을 수 없습니다.');
  const line = REQ_MARK + ' (' + m.name + ', ' + nowStr().slice(5, 16) + '): ' + t;
  const old: any = await q(db.from('wl_checks').select('*').eq('record_id', id).maybeSingle());
  const reasons = old && !old.done_at ? (old.reasons || []).concat([line]) : [line];
  await q(db.from('wl_checks').upsert({ record_id: id, kind: r.kind, ledger_no: vget(r, 'ledgerNo'), author: r.author, reasons, created_at: old && !old.done_at ? old.created_at : nowStr(), done_at: null, done_by: null, done_how: null }));
  await q(db.from('work_edits').insert({ at: nowStr(), who: m.name, kind_title: KINDS[r.kind].title, record_id: id, ledger_no: vget(r, 'ledgerNo'), field: '수정 요청', before: '', after: t }));
  return { ok: true };
}
async function wlCheckCount() { const r: any = await db.from('wl_checks').select('record_id', { count: 'exact', head: true }).is('done_at', null); return r.count || 0; }
async function recordHistory(token: any, id: any) {
  await me(token, 'wl');
  const r: any[] = await q(db.from('work_edits').select('*').eq('record_id', String(id)).order('id', { ascending: false }).limit(100));
  return r.map((x) => ({ when: x.at, who: x.who, field: x.field, from: x.before, to: x.after }));
}
async function getGuide(token: any, key: any) { await me(token, 'wl'); const u = GUIDE_URL[key]; if (!u) err('그림이 없습니다'); return u; }
function recLabel(k: string, r: any, withExtra: boolean) {
  const g = (x: string) => vget(r, x);
  if (k === 'motor') return [g('target'), g('kw') && g('kw') + 'kW', g('poles') && g('poles') + 'P', withExtra ? g('customer') : ''].filter(String).join(withExtra ? ' · ' : ' ');
  return [sizeFix(g('size')), withExtra && g('coilPoles') ? g('coilPoles') + '극' : '', g('turns') && g('turns') + '턴', withExtra ? g('maker') : ''].filter(String).join(withExtra ? ' · ' : ' ');
}
// v99 (2026-12-13 경선 님): 시작일·끝일(yyyy-mm-dd)을 주면 그 기간만 (하루면 둘 다 같은 날). 안 주면 예전처럼 최근 days일.
async function recentRecords(token: any, days: any, start?: any, end?: any) {
  await me(token, 'wl');
  const isDay = (x: any) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  let from: string, to: string, cap = 500;
  if (isDay(start)) {
    from = start; to = isDay(end) ? end : today();
    if (from > to) { const t = from; from = to; to = t; }
    cap = 3000;
  } else {
    days = Math.min(Math.max(parseInt(days, 10) || 30, 1), 400);
    from = dayStr(Date.now() - (days - 1) * DAY); to = today();
  }
  const upto = dayStr(Date.parse(to + 'T12:00:00Z') + DAY); // 끝일 다음 날 (이 날짜 글자 앞까지)
  const rows: any[] = await q(db.from('work_records').select('*')
    .or('and(recorded_at.gte.' + from + ',recorded_at.lt.' + upto + '),and(edited_at.gte.' + from + ',edited_at.lt.' + upto + ')').limit(10000));
  const list: any[] = [];
  const inRange = (w: any) => { const d = String(w || '').slice(0, 10); return !!w && d >= from && d <= to; };
  rows.forEach((r) => {
    const base = { id: r.record_id, kind: r.kind, title: KINDS[r.kind].title, no: vget(r, 'ledgerNo'), label: recLabel(r.kind, r, true), photo: !!r.photo };
    if (inRange(r.recorded_at) && !isOld(r)) list.push(Object.assign({ when: r.recorded_at, type: '새 기록', who: r.author }, base));
    if (inRange(r.edited_at)) list.push(Object.assign({ when: r.edited_at, type: '수정', who: r.editor }, base));
  });
  list.sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
  return list.slice(0, cap);
}
function recOut(def: any, r: any) {
  const v: any = {}; def.fields.forEach((f: any) => { v[f[0]] = vget(r, f[0]); });
  if (v.size !== undefined) v.size = sizeFix(v.size);
  return { id: r.record_id, date: r.recorded_at, author: r.author, photo: r.photo || '', edited: r.edited_at || '', values: v, old: isOld(r) ? 1 : 0 };
}
async function allRecords(kind: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const r: any[] = await q(db.from('work_records').select('*').eq('kind', kind).order('seq', { ascending: false }).range(from, from + 999));
    out.push(...r); if (r.length < 1000) break;
  }
  return out;
}
async function listRecords(kind: string, token: any) {
  await me(token, 'wl'); const def = kindDef(kind);
  return (await allRecords(kind)).map((r) => recOut(def, r));
}
async function listRecordsPage(kind: string, token: any, start: any, count: any) {
  await me(token, 'wl'); const def = kindDef(kind);
  const keys = def.fields.map((f: any) => f[0]);
  start = Math.max(0, parseInt(start, 10) || 0);
  count = Math.min(Math.max(parseInt(count, 10) || 300, 1), 1000);
  const { count: total, error } = await db.from('work_records').select('record_id', { count: 'exact', head: true }).eq('kind', kind);
  if (error) err('저장소 오류: ' + error.message);
  if (start >= (total || 0)) return { total: total || 0, keys, rows: [] };
  const rows: any[] = await q(db.from('work_records').select('*').eq('kind', kind).order('seq', { ascending: false }).range(start, start + count - 1));
  return { total: total || 0, keys, rows: rows.map((r) => [r.record_id, r.recorded_at, r.author, r.photo || '', r.edited_at || ''].concat(keys.map((k: string) => k === 'size' ? sizeFix(vget(r, k)) : vget(r, k)), [isOld(r) ? 1 : 0])) };
}
async function wlStats() {
  const month = today().slice(0, 7), P = await people();
  const kinds = [];
  for (const k of Object.keys(KINDS)) {
    const x: any = { title: KINDS[k].title, total: 0, month: 0, edited: 0, authors: {}, old: 0 };
    for (let from = 0; ; from += 1000) {
      const r: any[] = await q(db.from('work_records').select('recorded_at,author,edited_at,extra').eq('kind', k).order('seq').range(from, from + 999));
      r.forEach((y) => { if (isOld(y)) { x.old++; return; } x.total++; if (String(y.recorded_at).indexOf(month) === 0) x.month++; if (y.edited_at) x.edited++; const w = y.author || '이름없음'; x.authors[w] = (x.authors[w] || 0) + 1; });
      if (r.length < 1000) break;
    }
    x.authors = Object.keys(x.authors).map((w) => [w, x.authors[w]]).sort((p: any, q2: any) => q2[1] - p[1]);
    kinds.push(x);
  }
  return { month, users: P.length, kinds };
}
// 엑셀로 내려받기용: 시트와 같은 칸 순서
async function wlExport() {
  const out: any = {};
  for (const k of Object.keys(KINDS)) {
    const def = KINDS[k], extraKeys: string[] = [];
    const rows = (await allRecords(k)).reverse();
    rows.forEach((r) => Object.keys(r.extra || {}).forEach((h) => { if (extraKeys.indexOf(h) < 0) extraKeys.push(h); }));
    const head = ['기록ID', '기록일시', '작성자'].concat(def.fields.map((f: any) => f[1]), extraKeys, ['사진', '수정일시', '수정자']);
    out[k] = { name: def.sheet, head, rows: rows.map((r) => [r.record_id, r.recorded_at, r.author].concat(def.fields.map((f: any) => vget(r, f[0])), extraKeys.map((h) => String((r.extra || {})[h] ?? '')), [r.photo, r.edited_at, r.editor])) };
  }
  const ed: any[] = await q(db.from('work_edits').select('*').order('id'));
  out.edits = { name: '수정기록', head: ['수정일시', '수정자', '종류', '기록ID', '작업번호', '칸', '바꾸기 전', '바꾼 후'], rows: ed.map((e) => [e.at, e.who, e.kind_title, e.record_id, e.ledger_no, e.field, e.before, e.after]) };
  return out;
}
const WL_ADMIN: any = {
  listUsers: async (m: Me) => m.P.map((u) => { const R = roles(m.P, u); return { name: u.name, admin: R.wlAdmin, owner: R.owner, temp: u.temp, reg: u.reg_at, last: u.last_seen }; }),
  addUser: async (m: Me, a: any) => {
    const name = String(a.name || '').trim().replace(/^[=+\-@']+/, '');
    if (!name) err('이름을 적어주세요.'); if (name.length > 20) err('이름이 너무 깁니다.');
    if (findP(m.P, name)) err(name + " 님은 이미 등록되어 있습니다. (PIN을 잊었으면 'PIN 초기화')");
    const salt = uuid();
    await q(db.from('people').insert({ name, wl_admin: !!a.admin, salt, pin_hash: await pinHash(salt, tempPin()), temp: true, reg_at: nowStr(), sort: m.P.length + 1 }));
    return { name, pin: TEMP_PIN, site: 'https://s2badaro-tech.github.io/gwonseon-home/' };
  },
  deleteUser: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('없는 사용자입니다: ' + a.name);
    if (normName(u.name) === normName(m.name)) err('자기 자신은 지울 수 없습니다.');
    if (roles(m.P, u).owner) err('운영자는 여기서 바꾸거나 지울 수 없습니다.');
    if (roles(m.P, u).wlAdmin && m.P.filter((x) => roles(m.P, x).wlAdmin).length <= 1) err('관리자가 한 명은 있어야 합니다.');
    // 기록은 이름으로 남아 있으므로 그대로. 명단에서만 '사용 안 함'으로 (줄을 지우지 않음)
    await q(db.from('people').update({ off: true, salt: '', pin_hash: '' }).eq('id', u.id));
    await q(db.from('sessions').delete().eq('person_id', u.id));
    await stLog(m.name, '사용 안 함 (작업기록 관리에서 삭제)', u.name, '사용', '사용 안 함');
    return { ok: true };
  },
  resetPin: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('없는 사용자입니다: ' + a.name);
    if (normName(u.name) === normName(m.name)) err("내 PIN은 위쪽 '내 정보' → PIN 바꾸기에서 바꿔주세요.");
    await resetPinRow(u);
    return { name: u.name, pin: TEMP_PIN, site: 'https://s2badaro-tech.github.io/gwonseon-home/' };
  },
  setRole: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('없는 사용자입니다: ' + a.name);
    if (normName(u.name) === normName(m.name)) err('자기 역할은 바꿀 수 없습니다.');
    if (roles(m.P, u).owner) err('운영자는 여기서 바꾸거나 지울 수 없습니다.');
    await q(db.from('people').update({ wl_admin: !!a.admin }).eq('id', u.id));
    return { ok: true };
  },
  stats: async () => wlStats(),
  statsNow: async () => wlStats(),
  recent: async () => {
    const rows: any[] = await q(db.from('work_records').select('*').order('seq', { ascending: false }).limit(300));
    const list: any[] = [];
    rows.forEach((r) => {
      const label = (vget(r, 'ledgerNo') ? '#' + vget(r, 'ledgerNo') + ' ' : '') + recLabel(r.kind, r, false);
      if (!isOld(r)) list.push({ when: r.recorded_at, type: '새 기록', who: r.author, kind: KINDS[r.kind].title, label });
      if (r.edited_at) list.push({ when: r.edited_at, type: '수정', who: r.editor, kind: KINDS[r.kind].title, label });
    });
    list.sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
    return list.slice(0, 30);
  },
  // v87: 드라이브 사진 폴더 주소는 운영자(폴더 주인)에게만. 관리자는 찾아보기에서 기록별 사진을 봄
  links: async (m: Me) => ({ sheet: '', photos: m.owner ? await getSetting('wl.photoFolder', '') : '', site: 'https://s2badaro-tech.github.io/gwonseon-home/worklog/', excel: true }),
  exportAll: async () => wlExport(),
  refreshCache: async () => ({ ok: true }),
  getOpts: async () => ({ editOwnOnly: (await getSetting('wl.editOwnOnly', false)) === true }),
  setOpt: async (_m: Me, a: any) => { if (a.key === 'editOwnOnly') await putSetting('wl.editOwnOnly', !!a.on); return { editOwnOnly: (await getSetting('wl.editOwnOnly', false)) === true }; },
  // 숨길 칸 · 선택목록 (예전 시트 '설정' 탭 D·F·G열)
  getLists: async () => ({ hidden: await getSetting('wl.hidden', []), lists: await getSetting('wl.lists', {}) }),
  // v93 (12-05): 기록하기 칸 보이기·숨기기 화면. 모든 칸(숨긴 것 포함)과 지금 숨긴 목록을 줌. 숨겨도 저장된 값은 그대로 남음
  getFields: async () => {
    const out: any = {}, lists: any = await getSetting('wl.lists', {}); // v94: 버튼 값도 같이 (선택목록 고친 것 반영)
    Object.keys(KINDS).forEach((k) => { out[k] = { title: KINDS[k].title, tag: k === 'motor' ? '모터:' : '코일:', fields: KINDS[k].fields.filter((f: any) => (FORM_GONE[k] || []).indexOf(f[0]) < 0).map((f: any) => { const l = lists[(k === 'motor' ? '모터:' : '코일:') + f[1]] || lists[f[1]]; return [f[0], f[1], f[2], l && l.length ? l : (f[3] || [])]; }) }; });
    return { kinds: out, hidden: await getSetting('wl.hidden', []), optOff: await getSetting('wl.optOff', null) };
  },
  setHidden: async (m: Me, a: any) => {
    const hidden = (Array.isArray(a.hidden) ? a.hidden : []).map((x: any) => String(x).replace(/\s*:\s*/, ':').trim().slice(0, 80)).filter(String);
    const oldH = await getSetting('wl.hidden', []);
    await putSetting('wl.hidden', hidden);
    await q(db.from('work_edits').insert({ at: nowStr(), who: m.name, kind_title: '(설정)', record_id: '', ledger_no: '', field: '기록하기 숨긴 칸', before: (oldH || []).join(', ').slice(0, 5000), after: hidden.join(', ').slice(0, 5000) }));
    return { hidden };
  },
  // v94 (12-05 경선 님): 기록하기 버튼 값 하나씩 숨기기. { motor: { poles: ['10','12'] } } — 숨겨도 직접 적기·옛 기록은 그대로
  setOptOff: async (m: Me, a: any) => {
    const v: any = {}, src = a && a.off && typeof a.off === 'object' ? a.off : {};
    Object.keys(KINDS).forEach((k) => { const o = src[k]; v[k] = {}; if (!o || typeof o !== 'object') return;
      KINDS[k].fields.forEach((f: any) => { const L = o[f[0]]; if (Array.isArray(L) && L.length) v[k][f[0]] = L.map((x: any) => String(x).slice(0, 40)).slice(0, 100); }); });
    const old = await getSetting('wl.optOff', null); await putSetting('wl.optOff', v);
    await q(db.from('work_edits').insert({ at: nowStr(), who: m.name, kind_title: '(설정)', record_id: '', ledger_no: '', field: '기록하기 숨긴 버튼', before: JSON.stringify(old).slice(0, 5000), after: JSON.stringify(v).slice(0, 5000) }));
    return { optOff: v };
  },
  setLists: async (m: Me, a: any) => {
    const hidden = a.hidden === undefined ? await getSetting('wl.hidden', []) : String(a.hidden || '').split(/\n/).map((x) => x.trim()).filter(String); // v93: 숨길 칸은 새 화면에서, 여기선 안 보내면 그대로
    const lists: any = {};
    String(a.lists || '').split(/\n/).forEach((line) => {
      const i = line.indexOf('='); if (i < 0) return;
      const t = line.slice(0, i).replace(/\s*:\s*/, ':').trim(), items = line.slice(i + 1).split(/[,，、]/).map((x) => x.trim()).filter(String);
      if (t && items.length) lists[t] = items;
    });
    const oldH = await getSetting('wl.hidden', []), oldL = await getSetting('wl.lists', {});
    await putSetting('wl.hidden', hidden); await putSetting('wl.lists', lists);
    await q(db.from('work_edits').insert({ at: nowStr(), who: m.name, kind_title: '(설정)', record_id: '', ledger_no: '', field: '숨길 칸·선택목록', before: JSON.stringify({ hidden: oldH, lists: oldL }).slice(0, 5000), after: JSON.stringify({ hidden, lists }).slice(0, 5000) }));
    return { hidden, lists };
  },
  // v92·v93: 현장 케이블 사이즈 (사이즈만, 허용전류는 서버 표준표 cableAmp). 바꾼 것은 수정기록에
  getCables: async () => ({ list: await wlCables(), def: CABLE_DEF, ratio: await wlCableRatio() }),
  setCables: async (m: Me, a: any) => { // v93: 사이즈만 (줄바꿈·쉼표·띄어쓰기로 나눔). 허용전류는 cableAmp 표준표
    const list: any[] = [], seen: any = {}, bad: string[] = [];
    String(a.text || '').split(/[\n,，、\s]+/).forEach((t) => {
      t = t.trim(); if (!t) return;
      const s = cableName(t); if (!s || !(parseFloat(s) > 0) || parseFloat(s) > 1000) { bad.push(t); return; }
      if (!seen[s]) { seen[s] = 1; list.push({ s, a: cableAmp(parseFloat(s)) }); }
    });
    if (bad.length) err('이 글자를 사이즈로 못 읽었습니다: ' + bad.slice(0, 3).join(' / ') + ' (예: 14SQ)');
    if (!list.length) err('케이블 사이즈를 하나 이상 적어 주세요. 예: 14SQ');
    let ratio = await wlCableRatio(); const oldRatio = ratio; // v97
    if (a.ratio !== undefined && a.ratio !== '') { const r = Number(a.ratio); if (!(r >= 10 && r <= 90)) err('넘어가는 지점은 10~90 사이 숫자(%)로 적어 주세요. 예: 40'); ratio = Math.round(r) / 100; }
    list.sort((x, y) => parseFloat(x.s) - parseFloat(y.s));
    const old = await wlCables(); await putSetting('wl.cables', list.map((x) => ({ s: x.s })));
    const txt = (L: any[]) => L.map((x) => x.s).join(', ');
    await q(db.from('work_edits').insert({ at: nowStr(), who: m.name, kind_title: '(설정)', record_id: '', ledger_no: '', field: '현장 케이블 사이즈', before: txt(old).slice(0, 5000), after: txt(list).slice(0, 5000) }));
    if (ratio !== oldRatio) { await putSetting('wl.cableRatio', ratio); await q(db.from('work_edits').insert({ at: nowStr(), who: m.name, kind_title: '(설정)', record_id: '', ledger_no: '', field: '케이블 넘어가는 지점', before: Math.round(oldRatio * 100) + '%', after: Math.round(ratio * 100) + '%' })); }
    return { list, ratio };
  },
  changeLog: async () => {
    const r: any[] = await q(db.from('work_edits').select('*').order('id', { ascending: false }).limit(80));
    return r.map((x) => ({ when: x.at, who: x.who, kind: x.kind_title, id: x.record_id, no: x.ledger_no, field: x.field, from: x.before, to: x.after }));
  },
  backupInfo: async () => backupInfo(),
  backupNow: async () => backupNow(),
  // v71: 확인할 기록
  checks: async () => {
    const c: any[] = await q(db.from('wl_checks').select('*').is('done_at', null).order('created_at', { ascending: false }).limit(300));
    if (!c.length) return [];
    const rs: any[] = await q(db.from('work_records').select('*').in('record_id', c.map((x) => x.record_id)));
    const R: any = {}; rs.forEach((r) => { R[r.record_id] = r; });
    return c.filter((x) => R[x.record_id]).map((x) => { const r = R[x.record_id]; return { id: x.record_id, kind: r.kind, kindTitle: KINDS[r.kind].title, no: vget(r, 'ledgerNo'), label: recLabel(r.kind, r, true), who: r.author, when: r.recorded_at, edited: r.edited_at || '', reasons: x.reasons }; });
  },
  checkOk: async (m: Me, a: any) => {
    const id = String(a.id || ''); if (!id) err('기록이 없습니다.');
    await q(db.from('wl_checks').update({ done_at: nowStr(), done_by: m.name, done_how: '확인' }).eq('record_id', id).is('done_at', null));
    return { ok: true, left: await wlCheckCount() };
  },
};
async function wlAdmin(token: any, action: string, args: any) {
  const m = await me(token, 'wl');
  if (!m.admin) err('관리자만 쓸 수 있는 기능입니다.');
  if (!m.owner && ADMIN_LITE.indexOf(action) < 0) err('운영자만 쓸 수 있는 기능입니다.');
  const fn = WL_ADMIN[action]; if (!fn) err('없는 기능입니다: ' + action);
  return fn(m, args || {});
}

// ═════════════════ 코일 관리 앱 (co) ═════════════════
const ST_BLANK = '미등록'; // v80: 라벨만 먼저 뽑은 번호 (QR 찍고 선경·무게 넣으면 사용중). 재고·추천·상황판 어디에도 안 셈
const ST_USE = '사용중', ST_EMPTY = '소진', ST_VOID = '등록취소', ST_WAIT = '등록대기', TYPE_DEF = '일반 환선'; // v67: 등록대기 = 번호·라벨만, [최종 완료] 전엔 재고·데이터에 안 셈
const TYPES = ['출고', '입고', '실사조정'];
// v3 (3단계): 인롤 종류는 coil_types 표의 spec(규격)·unit(1대당 무게)로 정함. 관리 화면에서 이름·규격·1대당 무게를 고칠 수 있음.
const TYPE_ALIAS: any = { 'in-roll 환선': '인롤 4.5 환선', 'in-roll 나각선': '인롤 3.5×7 평각선', 'in-roll 4.0 환선': '인롤 4.5 환선', 'in-roll 3.0×7.3 나각선': '인롤 3.5×7 평각선' };
// 코일 선종(종류) 기본값: AIW가 주력. 규격 목록은 선종마다 따로 (2026-11-05 재고표 기준, 관리 화면에서 고침)
const KIND_DEF = ['AIW', '인버터', '인롤'];
const SPECS_DEF: any = {
  AIW: ['0.1', '0.12', '0.15', '0.18', '0.2', '0.23', '0.25', '0.28', '0.3', '0.32', '0.35', '0.37', '0.4', '0.45', '0.5', '0.55', '0.6', '0.65', '0.7', '0.75', '0.8', '0.85', '0.9', '0.95', '1.0', '1.05', '1.1', '1.15', '1.2', '1.25', '1.3', '1.35', '1.4', '1.45', '1.5', '1.6', '1.7', '1.8', '1.9', '2.0', '2.1', '2.2', '2.3', '2.4'],
  '인버터': ['0.8', '0.9', '1.1', '1.2', '1.3', '1.4'],
};
const CO_VERSION = 'v81';
const QR_APP_URL = 'https://s2badaro-tech.github.io/gwonseon-home/coil/';
// v81 (2026-12-03): specsOff = 선종별 '쉼'(비활성) 규격 — 등록 버튼·부족 알림에서 빠지지만 타래·이력은 그대로. specBlank = 규격 기준을 안 적었을 때 'common'(일반 환선 공통 기준) | 'none'(알림 없음)
const COIL_DEF = { safety: 50, mail: '', kinds: KIND_DEF, specsBy: SPECS_DEF, specsOff: {}, specBlank: 'common', locs: [], specs: [], prefix: 'C-', emptyKg: 0.2, defTare: 1, bobbinTxt: '' };
async function coSet() {
  const s = Object.assign({}, COIL_DEF, await getSetting('coil.settings', {}));
  return Object.assign(s, { bobbins: [] as any[] });
}
function specTxt(spec: any) { const s = String(spec ?? '').trim(); return /^\d*\.?\d+$/.test(s) ? String(Number(s)) : s.replace(/\s*[xX*×]\s*/g, '×'); }
function specKey(spec: any, kind: any, type: any) {
  type = String(type || '').trim();
  return String(spec || '').trim() + '|' + String(kind || '').trim().toUpperCase() + (type && type !== TYPE_DEF ? '|' + type : '');
}
function normNo(s: any, S: any) {
  s = String(s || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return '';
  const m = s.match(/(\d+)$/);
  if (!m) return s;
  if (/^TEST-?\d+$/.test(s)) return 'TEST-' + Number(m[1]); // v64: 시험용 코일 번호는 그대로 (C- 번호를 안 먹음)
  const pre = String(S.prefix || 'C-').toUpperCase();
  return pre + ('000' + Number(m[1])).slice(-Math.max(3, String(Number(m[1])).length));
}
async function coTypes() {
  const S = await coSet();
  const rows: any[] = await q(db.from('coil_types').select('*').order('sort').order('name'));
  const out: any[] = [];
  rows.forEach((r) => {
    const name = TYPE_ALIAS[r.name] || r.name; if (out.some((x) => x.name === name)) return;
    out.push({ name, tare: r.tare === null || r.tare === undefined ? null : Number(r.tare), alert: r.alert !== null && Number(r.alert) > 0 ? Number(r.alert) : null,
      spec: name === TYPE_DEF ? '' : specTxt(r.spec || ''), unit: Number(r.unit) > 0 ? Number(r.unit) : null });
  });
  if (!out.some((x) => x.name === TYPE_DEF)) out.unshift({ name: TYPE_DEF, tare: S.defTare, alert: S.safety, spec: '', unit: null });
  return out;
}
function typeOf(T: any[], name: any) {
  name = String(name || '').trim() || TYPE_DEF; name = TYPE_ALIAS[name] || name;
  return T.find((x) => x.name === name) || T.find((x) => x.name === TYPE_DEF);
}
async function readCoils(T?: any[], kind?: string, wait?: boolean) {
  T = T || await coTypes();
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    let qy = db.from('coils').select('*');
    if (kind) qy = qy.eq('kind', kind); // v64: 한 선종만 (부족 알림 확인 때 전체를 안 읽음)
    const r: any[] = await q(qy.order('seq').range(from, from + 999));
    r.forEach((c) => {
      if (c.status === ST_VOID) return; // v8: 잘못 등록해서 취소한 타래는 어디에도 안 셈
      if ((c.status === ST_WAIT || c.status === ST_BLANK) && !wait) return; // v67: 최종 완료 전 타래는 라벨 말고는 안 셈 · v80: 미등록 라벨도
      const t = typeOf(T!, c.ctype), t0 = c.tare === null || c.tare === undefined ? NaN : Number(c.tare);
      const noTare = t.tare != null && (!isFinite(t0) || (t0 <= 0 && t.tare > 0)), tare = noTare ? t.tare : isFinite(t0) ? t0 : 0;
      out.push({ no: String(c.no).toUpperCase(), spec: specTxt(c.spec), kind: c.kind, maker: c.maker, type: t.name, tare, tareSet: true, tareDef: noTare,
        rem: Number(c.rem) || 0, loc: c.loc, status: c.status || ST_USE, reg: c.reg_at, changed: c.changed_at, memo: c.memo });
    });
    if (r.length < 1000) break;
  }
  return out;
}
function coilOut(c: any) { return { no: c.no, spec: c.spec, kind: c.kind, type: c.type, maker: c.maker, tare: c.tare, tareSet: c.tareSet, rem: r2(c.rem), loc: c.loc, status: c.status, reg: c.reg, changed: c.changed, memo: c.memo }; }
async function readSpecs() {
  const r: any[] = await q(db.from('coil_specs').select('*'));
  const m: any = {}; r.forEach((x) => { m[x.key] = { safety: x.safety === null ? NaN : Number(x.safety), order: x.order_state, orderAt: x.order_at, orderMemo: x.order_memo }; });
  return m;
}
// v81: 일반 환선 규격 목록 (선종별 등록 규격·쉼 규격). 인롤·시험은 빼고. 규격은 specTxt 모양('1.0'→'1')
function regSpecs(S: any) {
  const on: any = {}, off: any = {};
  (S.kinds || []).forEach((k: string) => {
    if (k === '인롤' || String(k).toUpperCase() === TEST_KIND) return;
    ((S.specsBy || {})[k] || []).forEach((sp: string) => { on[specKey(specTxt(sp), k, '')] = { kind: k, spec: specTxt(sp) }; });
  });
  Object.keys(S.specsOff || {}).forEach((k) => (S.specsOff[k] || []).forEach((sp: string) => { const kk = specKey(specTxt(sp), k, ''); if (!on[kk]) off[kk] = { kind: k, spec: specTxt(sp) }; }));
  return { on, off };
}
async function stockCalc(kind?: string) {
  const T = await coTypes(), C = await readCoils(T, kind), P = await readSpecs(), S = await coSet(), R = regSpecs(S), g: any = {};
  C.forEach((c) => {
    const k = specKey(c.spec, c.kind, c.type);
    if (!g[k]) g[k] = { spec: c.spec, kind: c.kind, type: c.type, total: 0, count: 0, coils: [] };
    if (c.status !== ST_EMPTY) { g[k].total += c.rem; g[k].count++; }
    g[k].coils.push(coilOut(c));
  });
  Object.keys(P).forEach((k) => { if (!kind && !g[k] && P[k].order) { const p = k.split('|'); g[k] = { spec: p[0], kind: p[1], type: p[2] || TYPE_DEF, total: 0, count: 0, coils: [] }; } });
  // v81: 등록된 규격은 타래가 없어도(다 써도) 재고 0으로 늘 보임 → 기준 아래면 부족
  Object.keys(R.on).forEach((k) => { const r = R.on[k]; if (!g[k] && (!kind || String(kind).toUpperCase() === String(r.kind).toUpperCase())) g[k] = { spec: r.spec, kind: r.kind, type: TYPE_DEF, total: 0, count: 0, coils: [] }; });
  return Object.keys(g).map((k) => {
    const x = g[k], p = P[k] || {};
    x.total = r2(x.total);
    const tt = typeOf(T, x.type); x.safety = tt.alert; x.unit = tt.unit || null;
    // v81: 일반 환선은 규격마다 기준(coil_specs.safety)이 있으면 그 값(0 = 알림 없음), 없으면 공통 기준 또는 알림 없음(specBlank). 쉼 규격은 알림 없음
    if (tt.name === TYPE_DEF) {
      const own = p.safety, has = typeof own === 'number' && isFinite(own);
      x.reg = !!R.on[k]; x.off = !!R.off[k]; x.own = has ? own : null;
      x.safety = x.off ? null : has ? (own > 0 ? own : null) : (S.specBlank === 'none' && x.reg ? null : tt.alert);
    }
    if (x.unit) x.units = Math.floor(x.total / x.unit + 1e-9);
    x.order = p.order || ''; x.orderAt = p.orderAt || ''; x.orderMemo = p.orderMemo || '';
    x.low = x.safety != null && x.total < x.safety;
    x.coils.sort((a: any, b: any) => (a.no < b.no ? -1 : 1));
    return x;
  }).sort((a, b) => (b.low - a.low) || (num(a.spec) - num(b.spec)) || (a.kind < b.kind ? -1 : 1));
}
async function coInit(token: any) {
  const m = await me(token, 'co'), S = await coSet();
  return { me: { name: m.name, admin: m.admin, owner: m.owner, mustChange: m.mustChange }, version: CO_VERSION, users: m.P.filter((u) => !u.off).map((u) => u.name),
    worklogSite: 'https://s2badaro-tech.github.io/gwonseon-home/worklog/', sheetUrl: '', excel: m.admin,
    appUrl: QR_APP_URL, kinds: S.kinds, specsBy: S.specsBy, mail: m.admin ? S.mail : '', editReqs: m.admin ? await openReqs() : 0, locs: S.locs, specs: S.specs, prefix: S.prefix, bobbins: [], bobbinTxt: S.bobbinTxt, defTare: S.defTare, types: await coTypes(),
    targets: await targets(), stock: await stockCalc(), blanks: await blankRows() };
}
// v80: 미등록 라벨 번호 (라벨만 뽑아 둔 것)
async function blankRows() {
  const r: any[] = await q(db.from('coils').select('no,loc,reg_by,reg_at').eq('status', ST_BLANK).order('seq').limit(2000));
  return r.map((x) => ({ no: String(x.no).toUpperCase(), loc: x.loc, by: x.reg_by, at: x.reg_at }));
}
// 작업기록 앱의 최근 작업 (오늘 + 지난 2일)
async function recentJobs() {
  const to = today(), from = dayStr(Date.now() - 2 * DAY), byNo: any = {};
  const rows: any[] = await q(db.from('work_records').select('*').gte('recorded_at', from).order('seq', { ascending: false }).limit(800));
  rows.forEach((r) => {
    const no = vget(r, 'ledgerNo').trim(); if (!no || isOld(r)) return;
    const at = r.recorded_at, day = at.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}/.test(at) || day < from || day > to) return;
    const motor = r.kind === 'motor';
    const x = { no, src: motor ? '모터' : '코일', at, today: day === to, who: r.author,
      desc: (motor ? ['customer', 'target'] : ['maker', 'model']).map((k) => vget(r, k).trim()).filter(String).join(' '),
      kw: motor ? vget(r, 'kw').trim() : '', wire: vget(r, 'wire').trim(), wk: motor ? vget(r, 'wireKind').trim() : '' };
    if (!byNo[no] || byNo[no].at < at) byNo[no] = x;
  });
  // v74: 이미 코일 사용이 저장된 작업인지 (코일 앱에서 '추가 사용'인지 물어봄)
  const mv: any[] = await q(db.from('coil_moves').select('target').eq('type', '출고').gte('at', from).limit(5000)), U: any = {};
  mv.forEach((r) => { U[String(r.target || '').trim().split(/\s+/)[0]] = 1; });
  Object.keys(byNo).forEach((k) => { if (U[k]) byNo[k].used = true; });
  return Object.keys(byNo).map((k) => byNo[k]).sort((a, b) => (Number(isTestNo(a.no)) - Number(isTestNo(b.no))) || (a.at < b.at ? 1 : -1)).slice(0, 60);
}
async function targets() {
  const out: string[] = [], seen: any = {};
  const add = (t: any) => { t = String(t || '').trim(); if (t && !seen[t]) { seen[t] = 1; out.push(t); } };
  const mv: any[] = await q(db.from('coil_moves').select('target').neq('target', '').order('seq', { ascending: false }).limit(300));
  mv.forEach((r) => add(r.target));
  const wr: any[] = await q(db.from('work_records').select('*').order('seq', { ascending: false }).limit(120));
  wr.forEach((r) => {
    const no = vget(r, 'ledgerNo').trim(); if (!no) return;
    const extra = (r.kind === 'motor' ? ['customer', 'target'] : ['maker', 'model']).map((k) => vget(r, k).trim()).filter(String).join(' ');
    add(no + (extra ? ' ' + extra : ''));
  });
  return out.filter((t) => !isTestNo(t)).concat(out.filter((t) => isTestNo(t))).slice(0, 80);
}
function moveOut(r: any, cancelled: boolean) {
  return { id: r.id, at: r.at, no: r.no, type: r.type, spec: specTxt(r.spec), kind: r.kind, worker: r.worker, target: r.target, mode: r.mode,
    gross: r.gross === null ? '' : Number(r.gross), delta: r.delta === null ? '' : Number(r.delta), before: r.before === null ? '' : Number(r.before), after: r.after === null ? '' : Number(r.after),
    by: r.by, memo: r.memo, kw: r.kw, cancelled, seq: r.seq, edits: Array.isArray(r.edits) ? r.edits : [] };
}
// f = {no, worker, target, from, to, type, id, before(seq: 이보다 옛날 것), limit}
async function history(f: any, limit: number, S?: any) {
  S = S || await coSet();
  let qy = db.from('coil_moves').select('*').order('seq', { ascending: false }).limit(Math.min(limit, 5000));
  if (f.id) qy = qy.eq('id', String(f.id));
  if (f.no) qy = qy.eq('no', normNo(f.no, S));
  if (f.worker) qy = qy.eq('worker', String(f.worker));
  if (f.type) qy = qy.eq('type', String(f.type));
  if (f.target) qy = qy.ilike('target', '%' + String(f.target).replace(/[%_]/g, '') + '%');
  if (f.from) qy = qy.gte('at', String(f.from).slice(0, 10));
  if (f.to) qy = qy.lt('at', String(f.to).slice(0, 10) + '~');
  if (f.before) qy = qy.lt('seq', Number(f.before));
  const rows: any[] = await q(qy);
  const ids = rows.map((r) => r.id), cancelled: any = {};
  for (let i = 0; i < ids.length; i += 300) {
    const c: any[] = await q(db.from('coil_moves').select('cancel_of').in('cancel_of', ids.slice(i, i + 300)));
    c.forEach((x) => { cancelled[x.cancel_of] = 1; });
  }
  return rows.map((r) => moveOut(r, !!cancelled[r.id]));
}
// v5 (4-3): 작업마다 '원래 선경×가닥 → 실제로 감은 조합 · 단면적 %'를 남김 (가닥 수 기준, 찍은 보빈 수가 아님)
async function savePlan(job: string, p: any, who: string) {
  const row = { job, orig: txt(p.orig), actual: txt(p.actual), ratio: isFinite(num(p.ratio)) ? num(p.ratio) : null, kind: txt(p.kind), by: who, at: nowStr() };
  if (!row.orig) return;
  await q(db.from('job_plans').upsert(row));
}
async function plansFor(jobs: string[]) {
  const L = Array.from(new Set(jobs.filter(String))); if (!L.length) return {};
  const out: any = {};
  for (let i = 0; i < L.length; i += 200) (await q(db.from('job_plans').select('*').in('job', L.slice(i, i + 200)))).forEach((r: any) => { out[r.job] = { orig: r.orig, actual: r.actual, ratio: r.ratio === null ? null : Number(r.ratio), kind: r.kind }; });
  return out;
}
async function getHistory(token: any, f: any) {
  await me(token, 'co');
  f = f || {};
  const lim = Math.min(Math.max(parseInt(f.limit, 10) || 300, 1), 1000);
  const rows = await history(f, lim + 1);
  const more = rows.length > lim; if (more) rows.pop();
  const sum: any = {}, by: any = {};
  rows.forEach((r) => {
    if (r.type !== '출고' || r.cancelled) return;
    const k = r.spec + 'mm ' + r.kind;
    sum[k] = r2((sum[k] || 0) - num(r.delta));
    by[r.worker || '-'] = r2((by[r.worker || '-'] || 0) - num(r.delta));
  });
  return { rows, used: sum, usedBy: by, more: more ? rows[rows.length - 1].seq : 0, plans: await plansFor(rows.map((r) => String(r.target || ''))) };
}
async function getCoil(token: any, no: any) {
  await me(token, 'co');
  const S = await coSet(); no = normNo(no, S);
  const T = await coTypes();
  const r: any = await q(db.from('coils').select('*').eq('no', no).maybeSingle());
  if (!r) err(no + ' 번 타래를 찾지 못했습니다. 번호를 다시 확인하고, 그래도 안 되면 관리자에게 알려 주세요.');
  const c = (await readCoilRow(r, T));
  return { coil: coilOut(c), history: await history({ no }, 15, S) };
}
async function readCoilRow(c: any, T: any[]) {
  const t = typeOf(T, c.ctype), t0 = c.tare === null || c.tare === undefined ? NaN : Number(c.tare);
  const noTare = t.tare != null && (!isFinite(t0) || (t0 <= 0 && t.tare > 0)), tare = noTare ? t.tare : isFinite(t0) ? t0 : 0;
  return { no: String(c.no).toUpperCase(), spec: specTxt(c.spec), kind: c.kind, maker: c.maker, type: t.name, tare, tareSet: true, tareDef: noTare,
    rem: Number(c.rem) || 0, loc: c.loc, status: c.status || ST_USE, reg: c.reg_at, changed: c.changed_at, memo: c.memo };
}
async function findReq(reqId: any) {
  if (!reqId) return null;
  const r: any = (await q(db.from('coil_moves').select('*').eq('req_id', String(reqId)).order('seq', { ascending: false }).limit(1)))[0];
  if (!r) return null;
  return { id: r.id, no: r.no, before: Number(r.before), after: Number(r.after), delta: Number(r.delta), rem: Number(r.after), dup: true, low: '' };
}
function usedAt(ts: any) {
  const t = Number(ts), now = Date.now();
  if (!isFinite(t) || t <= 0) return '';
  if (now - t < 3 * 60000 || now - t > 7 * DAY) return '';
  const k = kst(t); return k.slice(0, 10) + ' ' + k.slice(11, 16);
}
function newMoveId() { const k = kst(); return 'L' + k.slice(2, 4) + k.slice(5, 7) + k.slice(8, 10) + k.slice(11, 13) + k.slice(14, 16) + k.slice(17, 19) + Math.floor(Math.random() * 90 + 10); }
async function logRow(o: any) {
  let id = newMoveId();
  for (let i = 0; i < 5; i++) {
    const { error } = await db.from('coil_moves').insert({ id, at: o.at || nowStr(), no: o.no, type: o.type, spec: o.spec, kind: o.kind, worker: txt(o.worker), target: txt(o.target), mode: o.mode || '',
      gross: o.gross === '' || o.gross === undefined ? null : o.gross, delta: o.delta, before: o.before, after: o.after, by: o.by, memo: txt(o.memo), req_id: o.reqId || '', kw: o.kw == null ? '' : txt(o.kw), cancel_of: o.cancelOf || '' });
    if (!error) return id;
    if (!/duplicate|unique/i.test(error.message)) err('저장소 오류: ' + error.message);
    id = newMoveId() + i;
  }
  err('기록 번호를 만들지 못했습니다. 다시 해 주세요.');
}
// 같은 타래를 두 사람이 동시에 저장할 때 숫자가 꼬이지 않게: 잔량이 그대로일 때만 바꿈
async function setRem(no: string, before: number, after: number, status: string, extra: any = {}) {
  const r: any[] = await q(db.from('coils').update(Object.assign({ rem: after, status, changed_at: nowStr() }, extra)).eq('no', no).eq('rem', before).select('no'));
  if (!r.length) err('방금 다른 사람이 이 타래를 저장했습니다. 타래를 다시 열고 한 번 더 해 주세요.');
}
async function saveMove(token: any, a: any) {
  const m = await me(token, 'co');
  a = a || {};
  if (TYPES.indexOf(a.type) < 0) err('쓰기·추가·무게 맞추기 중에서 하나를 골라주세요.');
  if (!m.admin && a.type !== '출고') err('코일 추가와 무게 맞추기는 관리자만 할 수 있습니다.');
  if (!m.admin) a.worker = m.name;
  const v = num(a.value);
  if (!isFinite(v) || v < 0) err('무게(kg)를 숫자로 넣어주세요.');
  if (a.type === '출고' && !String(a.target || '').trim()) err('작업번호를 넣어주세요.');
  if (String(a.kw ?? '').trim() !== '') {
    const k = num(a.kw);
    if (!isFinite(k) || k <= 0 || k > 5000 || !/\d/.test(String(a.kw))) err('kW는 숫자로 넣어주세요 (예: 37). 지금: ' + String(a.kw).slice(0, 20));
    a.kw = String(r2(k));
  }
  const at = usedAt(a.ts);
  // v74: 추가 사용 사유 (기타는 한 줄 메모 꼭)
  let extra = '';
  if (a.extra && a.type === '출고') {
    const rs = txt(a.extra.reason), nt = txt(a.extra.note).slice(0, 80);
    if (EXTRA_REASONS.indexOf(rs) < 0) err('추가 사용 사유를 골라 주세요.');
    if (rs === '기타' && !nt) err('기타를 고르면 이유를 한 줄 적어 주세요.');
    extra = '➕ 추가 사용: ' + rs + (nt ? ' - ' + nt : '');
  }
  const dup = await findReq(a.reqId); if (dup) return dup;
  const S = await coSet(), T = await coTypes(), no = normNo(a.no, S);
  const row: any = await q(db.from('coils').select('*').eq('no', no).maybeSingle());
  if (!row) err(no + ' 번 타래가 없습니다.');
  if (row.status === ST_VOID) err(no + ' 번은 잘못 등록해서 취소한 타래입니다. 쓸 수 없어요. 라벨을 떼어 주세요.');
  if (row.status === ST_WAIT) err(no + ' 번은 아직 등록 대기예요. 등록 화면에서 [✅ 최종 완료]를 누른 뒤에 쓸 수 있어요.');
  if (row.status === ST_BLANK) err(no + ' 번은 라벨만 붙이고 아직 등록 안 한 타래예요. ➕ 등록에서 QR을 찍고 선경·무게를 넣어 주세요.');
  if (isTestNo(no) !== isTestNo(a.target) && a.type === '출고') err(isTestNo(no) ? no + ' 번은 시험용(TEST) 코일입니다. 진짜 작업에는 못 씁니다.' : '시험 작업(TEST-)에는 시험용 코일만 씁니다.');
  const c = await readCoilRow(row, T);
  const before = r2(c.rem), gross = a.mode === 'gross';
  let after: number, tareMsg = '';
  if (gross) {
    if (v < c.tare) err('저울 무게(' + v + 'kg)가 빈 보빈 무게(' + c.tare + 'kg)보다 작습니다. 보빈째 저울에 올렸는지 다시 확인해 주세요.');
    after = r2(v - c.tare);
    if (a.type === '입고' && after < before) err('코일을 추가했는데 무게가 줄었습니다. 저울을 다시 확인하세요. 무게를 바로잡으려면 ‘무게 맞추기’를 쓰세요.');
  } else {
    after = a.type === '출고' ? r2(before - v) : a.type === '입고' ? r2(before + v) : r2(v);
  }
  if (after < 0) err('남은 코일이 ' + before + 'kg인데 ' + v + 'kg를 쓰면 0보다 작아집니다. 타래를 저울에 올려 ‘무게 맞추기’로 바로잡아 주세요.');
  if (a.type === '출고' && after > before) err('지난번보다 무게가 늘었습니다 (' + r2(before + c.tare) + 'kg → ' + v + 'kg, 보빈 포함). 저울을 다시 확인하거나 관리자에게 무게 맞추기를 부탁하세요.');
  const delta = r2(after - before), status = after <= S.emptyKg ? ST_EMPTY : ST_USE;
  await setRem(no, Number(row.rem), after, status, c.tareDef ? { tare: c.tare } : {});
  const id = await logRow({ no, type: a.type, spec: c.spec, kind: c.kind, worker: a.worker || m.name, target: a.target, mode: gross ? '저울 총무게' : '무게 직접', gross: gross ? v : '',
    delta, before, after, by: m.name, memo: [extra, tareMsg, String(a.memo || '').trim(), at ? '늦게 보냄: ' + nowStr() : ''].filter(String).join(' / '), reqId: a.reqId, kw: a.kw, at });
  if (extra) await extraCheck(txt(a.target), EXTRA_MARK + ' (' + (a.worker || m.name) + ', ' + String(at || nowStr()).slice(5, 16) + '): ' + extra.replace('➕ 추가 사용: ', '') + ' · ' + no + ' ' + c.spec + 'mm ' + r2(before - after) + 'kg', m.name);
  if (a.type === '입고') await clearOrder(c.spec, c.kind, c.type);
  if (a.type === '출고' && a.plan && txt(a.target)) await savePlan(txt(a.target), a.plan, m.name);
  const low = await checkLow(c.spec, c.kind, c.type);
  return { id, no, before, after, delta, status, low, tare: c.tare, tareMsg };
}
async function checkLow(spec: string, kind: string, type: string) {
  if (String(kind).toUpperCase() === TEST_KIND) return ''; // v64: 시험용 코일은 부족 확인·메일 없음 (읽는 양도 줄임)
  const all = await stockCalc(String(kind || '') || undefined), x = all.find((s) => specKey(s.spec, s.kind, s.type) === specKey(spec, kind, type));
  if (!x || !x.low) return '';
  const dae = (kg: number) => x.unit ? Math.floor(kg / x.unit + 1e-9) + '대분 · ' : '';
  const msg = spec + 'mm ' + (kind || '') + (x.type && x.type !== TYPE_DEF ? ' ' + x.type : '') + ' 재고 ' + dae(x.total) + x.total + 'kg — 알림 기준 ' + dae(x.safety) + x.safety + 'kg 아래입니다.' + (x.order ? ' (발주완료 ' + x.orderAt + ')' : '');
  if (x.order) return msg;
  const S = await coSet(), k = specKey(spec, kind, type), sent = await getSetting('coil.mailed', {});
  if (S.mail && !(sent[k] && Date.now() - sent[k] < 6 * 3600000)) {
    sent[k] = Date.now(); await putSetting('coil.mailed', sent);
    bg(google('mail', { to: String(S.mail).split(/[,;\s]+/).filter(String).join(','), subject: '[코일 재고 부족] ' + spec + 'mm ' + (kind || '') + (x.type && x.type !== TYPE_DEF ? ' ' + x.type : ''),
      body: msg + '\n\n보유 타래 ' + x.count + '개\n' + x.coils.filter((t: any) => t.status !== ST_EMPTY).map((t: any) => ' ' + t.no + ' : ' + t.rem + 'kg ' + t.loc).join('\n') +
        '\n\n발주했으면 앱 재고 현황에서 ‘발주완료’를 눌러 주세요.\n' + QR_APP_URL }));
  }
  return msg;
}
async function addCoil(token: any, a: any) {
  const m = await me(token, 'co');
  if (!m.admin) err('코일 등록은 관리자만 할 수 있습니다.');
  a = a || {};
  const spec = specTxt(a.spec); if (!spec) err('규격(선경 mm)을 넣어주세요.');
  const S = await coSet(), T = await coTypes(), t = typeOf(T, a.ctype), ctype = t.name;
  const t0 = String(a.tare ?? '').trim() === '' ? NaN : num(a.tare), tare = isFinite(t0) && t0 >= 0 ? r2(t0) : t.tare;
  if (tare == null) err(ctype + '은(는) 빈 보빈 무게를 직접 넣어 주세요 (kg).');
  const v = num(a.value); if (!isFinite(v) || v < 0) err('코일 무게(kg)를 숫자로 넣어주세요.');
  const rem = a.mode === 'gross' ? r2(v - tare) : r2(v);
  if (rem < 0) err('저울 무게가 빈 보빈 무게보다 작습니다. 보빈째 저울에 올렸는지 확인해 주세요.');
  const dup = await findReq(a.reqId); if (dup) return dup;
  if (!txt(a.loc)) err('보관위치(선반)를 골라 주세요.');
  const kind = (txt(a.kind) || (t.spec ? '인롤' : 'AIW')).toUpperCase();
  // v80: 미리 뽑은 라벨(미등록 번호)에 선경·무게를 넣어 바로 사용중으로
  if (a.blankNo) {
    const bno = normNo(a.blankNo, S);
    const row: any = await q(db.from('coils').select('status').eq('no', bno).maybeSingle());
    if (!row) err(bno + ' 번 라벨을 찾지 못했어요. 번호를 다시 확인해 주세요.');
    if (row.status !== ST_BLANK) err(bno + ' 번은 이미 등록된 타래예요. (' + row.status + ')');
    const now = nowStr();
    const up: any[] = await q(db.from('coils').update({ spec, kind, maker: txt(a.maker), tare, ctype, rem, loc: txt(a.loc), status: rem <= S.emptyKg ? ST_EMPTY : ST_USE, reg_at: now, reg_by: m.name, changed_at: now, memo: txt(a.memo) }).eq('no', bno).eq('status', ST_BLANK).select('no'));
    if (!up.length) err(bno + ' 번은 방금 다른 사람이 등록했어요.');
    await logRow({ no: bno, type: '신규등록', spec, kind, worker: m.name, target: '', mode: a.mode === 'gross' ? '저울 총무게' : '라벨 순수무게', gross: a.mode === 'gross' ? v : '', delta: rem, before: 0, after: rem, by: m.name, memo: a.memo, reqId: a.reqId });
    await clearOrder(spec, kind, ctype);
    return { no: bno, rem, tare, pending: false };
  }
  let no = a.no ? normNo(a.no, S) : await nextNo(S);
  for (let i = 0; ; i++) {
    const { error } = await db.from('coils').insert({ no, spec, kind, maker: txt(a.maker), tare, ctype, rem, loc: txt(a.loc), status: a.pending ? ST_WAIT : rem <= S.emptyKg ? ST_EMPTY : ST_USE, reg_at: nowStr(), reg_by: m.name, changed_at: nowStr(), memo: txt(a.memo) });
    if (!error) break;
    if (!/duplicate|unique/i.test(error.message)) err('저장소 오류: ' + error.message);
    if (a.no || i > 5) err(no + ' 번은 벌써 다른 타래가 쓰고 있습니다. 번호 칸을 비워 두면 새 번호를 알아서 붙여 줍니다.');
    no = await nextNo(S);
  }
  await logRow({ no, type: '신규등록', spec, kind, worker: m.name, target: '', mode: a.mode === 'gross' ? '저울 총무게' : '라벨 순수무게', gross: a.mode === 'gross' ? v : '', delta: rem, before: 0, after: rem, by: m.name, memo: a.memo, reqId: a.reqId });
  if (!a.pending) await clearOrder(spec, kind, ctype); // 등록대기는 최종 완료 때 발주 표시를 풂
  return { no, rem, tare, pending: !!a.pending };
}
async function nextNo(S: any) {
  const pre = String(S.prefix || 'C-').toUpperCase();
  const r: any[] = await q(db.from('coils').select('no').ilike('no', pre + '%'));
  let max = 0; r.forEach((x) => { const mm = String(x.no).match(/(\d+)$/); if (mm) max = Math.max(max, Number(mm[1])); });
  return pre + ('000' + (max + 1)).slice(-3);
}
async function editCoil(token: any, no: any, a: any) {
  const m = await me(token, 'co');
  if (!m.admin) err('타래 정보 수정은 관리자만 할 수 있습니다.');
  const S = await coSet(), T = await coTypes(); no = normNo(no, S); a = a || {};
  const row: any = await q(db.from('coils').select('*').eq('no', no).maybeSingle());
  if (!row) err(no + ' 번 타래가 없습니다.');
  const c: any = await readCoilRow(row, T);
  const map: any = { spec: ['규격(mm)', 'spec', 'spec'], kind: ['선종', 'kind', 'kind'], maker: ['제조사', 'maker', 'maker'], tare: ['공타래(kg)', 'tare', 'tare'], ctype: ['코일종류', 'type', 'ctype'], loc: ['보관위치', 'loc', 'loc'], status: ['상태', 'status', 'status'], memo: ['메모', 'memo', 'memo'] };
  const set: any = {}, diff: string[] = [], logs: any[] = [], now = nowStr();
  Object.keys(map).forEach((k) => {
    if (a[k] === undefined) return;
    let nv: any = k === 'tare' ? num(a[k]) : String(a[k]).trim();
    if (k === 'ctype') nv = typeOf(T, nv).name;
    if (k === 'tare' && !isFinite(nv)) return;
    if (k === 'spec') nv = specTxt(nv);
    if (k === 'kind') nv = nv.toUpperCase();
    if (String(nv) === String(c[map[k][1]])) return;
    set[map[k][2]] = k === 'tare' ? nv : txt(nv);
    diff.push(map[k][0] + ': ' + c[map[k][1]] + ' → ' + nv);
    logs.push({ at: now, who: m.name, no, field: map[k][0], before: txt(c[map[k][1]]), after: String(set[map[k][2]]) });
  });
  if (!diff.length) return { ok: true, changed: 0 };
  await q(db.from('coil_edits').insert(logs));
  set.changed_at = now;
  await q(db.from('coils').update(set).eq('no', no));
  await logRow({ no, type: '정보수정', spec: set.spec || c.spec, kind: set.kind || c.kind, worker: m.name, target: '', mode: '', gross: '', delta: 0, before: r2(c.rem), after: r2(c.rem), by: m.name, memo: diff.join(' / ') });
  return { ok: true, changed: diff.length };
}
function monthsBack(k: number) {
  const out: string[] = [], d = today().slice(0, 7); let y = Number(d.slice(0, 4)), mo = Number(d.slice(5, 7));
  for (let i = 0; i < k; i++) { out.push(y + '-' + ('0' + mo).slice(-2)); mo--; if (!mo) { mo = 12; y--; } }
  return out;
}
async function getMonthly(token: any) {
  await me(token, 'co');
  const months = monthsBack(6), want: any = {}; months.forEach((x) => { want[x] = 1; });
  const tot: any = {}; months.forEach((x) => { tot[x] = { used: 0, inn: 0, adj: 0, jobs: 0 }; });
  const agg: any[] = await q(db.rpc('coil_monthly', { p_from: months[months.length - 1] + '-01' }));
  const g: any = {};
  agg.forEach((o) => {
    if (!want[o.month]) return;
    const spec = specTxt(o.spec), k = spec + '|' + o.kind;
    const x = g[k] = g[k] || { spec, kind: o.kind, m: {} };
    const y = x.m[o.month] = x.m[o.month] || { used: 0, inn: 0, adj: 0 };
    y.used = r2(y.used + Number(o.used)); y.inn = r2(y.inn + Number(o.inn)); y.adj = r2(y.adj + Number(o.adj));
    tot[o.month].used = r2(tot[o.month].used + Number(o.used)); tot[o.month].inn = r2(tot[o.month].inn + Number(o.inn)); tot[o.month].adj = r2(tot[o.month].adj + Number(o.adj));
  });
  // 작업 수 = 그 달 출고에 나온 작업번호 수 (규격이 달라도 한 번)
  const jobs: any[] = await q(db.from('coil_moves').select('at,target,id').eq('type', '출고').neq('target', '').gte('at', months[months.length - 1] + '-01').limit(100000));
  const J: any = {}; jobs.forEach((r) => { J[r.at.slice(0, 7) + '|' + r.target] = 1; });
  Object.keys(J).forEach((k) => { const mo = k.slice(0, 7); if (tot[mo]) tot[mo].jobs++; });
  const stock: any = {};
  (await stockCalc()).forEach((s) => { const k = s.spec + '|' + s.kind; stock[k] = r2((stock[k] || 0) + num(s.total)); if (!g[k]) g[k] = { spec: s.spec, kind: s.kind, m: {} }; });
  const rows = Object.keys(g).map((k) => {
    const x = g[k]; x.stock = stock[k] || 0;
    let s3 = 0; for (let i = 1; i <= 3; i++) s3 += ((x.m[months[i]] || {}).used || 0);
    x.avg = r2(s3 / 3); x.cover = x.avg > 0 ? Math.round(x.stock / x.avg * 10) / 10 : null;
    return x;
  }).sort((a, b) => (num(a.spec) - num(b.spec)) || (a.kind < b.kind ? -1 : 1));
  return { months, rows, total: tot };
}
// v60 (6단계): 사무실 상황판 — 한 번에 다 줌 (로그인한 사람 누구나 봄, 바꾸는 기능 없음)
async function board(token: any) {
  const m = await me(token, 'co');
  if (!m.admin) m.admin = await isRoomAdmin(m, 'board'); // v98: 상황판 관리자(운영자방 '방별 관리자')도 ⚙ 관리 보임
  const [stock, mon] = await Promise.all([stockCalc(), getMonthly(token)]);
  const month = today().slice(0, 7);
  // v62: 작업 진행 = 작업번호 기준으로 두 앱을 맞춤. 작업기록에 기록하면 '코일기록 완료', 코일 앱에서 그 작업으로 출고하면 '코일등록 완료'
  // v95 (12-05): ⚙ 관리 '작업 진행에 권선일지 기록' 숨기기(recShow:false)면 → 권선일지 기록은 안 읽고, 최근 3일 코일 등록(코일 사용)만 최신순
  const cfg = Object.assign({}, BOARD_DEF, await getSetting('board.cfg', {})), recShow = cfg.recShow !== false;
  const from = dayStr(Date.now() - (recShow ? 45 : 2) * DAY), J: any = {};
  const jno = (t: any) => String(t || '').trim().split(/\s+/)[0];
  const wr: any[] = recShow ? await q(db.from('work_records').select('*').gte('recorded_at', from).order('seq', { ascending: false }).limit(400)) : [];
  wr.forEach((r) => {
    const no = vget(r, 'ledgerNo').trim(); if (!no || isOld(r)) return;
    const j = J[no] = J[no] || { no, at: '', desc: '', workers: [], rw: [], cw: [], kw: '', rec: '', used: null, specs: {} };
    if (!j.rec || r.recorded_at > j.rec) j.rec = r.recorded_at;
    if (r.recorded_at > j.at) j.at = r.recorded_at;
    if (!j.desc) j.desc = (r.kind === 'motor' ? ['customer', 'target'] : ['maker', 'model']).map((k) => vget(r, k).trim()).filter(String).join(' ');
    if (!j.kw) j.kw = vget(r, 'kw').trim();
    if (r.author && j.workers.indexOf(r.author) < 0) j.workers.push(r.author);
    if (r.author && j.rw.indexOf(r.author) < 0) j.rw.push(r.author);
  });
  // v75: 상황판 'N월 사용량' 옆 추세선 — 최근 30일 날짜별 사용량(kg). 취소된 사용은 뺌, 사용 없는 날은 0, 시험(TEST)은 따로(test)
  // SQL 함수 coil_daily가 있으면 그걸로(빠름), 없으면 진짜 코일만 직접 더함(시험은 null)
  const daily: any = {}, d30 = dayStr(Date.now() - 29 * DAY); for (let i = 29; i >= 0; i--) daily[dayStr(Date.now() - i * DAY)] = { used: 0, test: 0 };
  let dAgg: any[] | null = null; try { dAgg = await q(db.rpc('coil_daily', { p_from: d30 })); } catch (_e) { dAgg = null; }
  if (dAgg) dAgg.forEach((o) => { if (daily[o.d]) { daily[o.d].used = r2(Number(o.used) || 0); daily[o.d].test = r2(Number(o.test) || 0); } });
  else {
    const dRows: any[] = await q(db.from('coil_moves').select('id,at,delta').eq('type', '출고').not('kind', 'ilike', 'test').gte('at', d30).limit(5000));
    const dCan: any = {}; for (let i = 0; i < dRows.length; i += 300) (await q(db.from('coil_moves').select('cancel_of').in('cancel_of', dRows.slice(i, i + 300).map((r) => r.id))) as any[]).forEach((x) => { dCan[x.cancel_of] = 1; });
    Object.keys(daily).forEach((k) => { daily[k].test = null; });
    dRows.forEach((r) => { const dk = String(r.at || '').slice(0, 10), du = -num(r.delta); if (!dCan[r.id] && daily[dk] && isFinite(du)) daily[dk].used = r2(daily[dk].used + du); });
  }
  (await history({ type: '출고', from }, 3000)).forEach((o) => {
    if (o.cancelled) return; const no = jno(o.target); if (!no) return;
    const j = J[no] = J[no] || { no, at: '', desc: String(o.target).trim().split(/\s+/).slice(1).join(' '), workers: [], rw: [], cw: [], kw: '', rec: '', used: null, specs: {} };
    if (o.at > j.at) j.at = o.at;
    if (!j.kw && o.kw) j.kw = o.kw;
    if (o.worker && j.workers.indexOf(o.worker) < 0) j.workers.push(o.worker);
    if (o.worker && j.cw.indexOf(o.worker) < 0) j.cw.push(o.worker);
    const u = -num(o.delta); if (isFinite(u)) { j.used = r2((j.used || 0) + u); j.specs[o.spec] = r2((j.specs[o.spec] || 0) + u); const sk = String(o.kind || '') + '|' + o.spec; j.sk = j.sk || {}; j.sk[sk] = r2((j.sk[sk] || 0) + u); }  // v76: 종류+선경으로도 묶음
    const em = String(o.memo || '').match(/➕ 추가 사용: ([^/]+)/); // v74: 추가 사용은 같은 작업 한 줄 안에 따로 모음
    if (em && isFinite(u)) (j.extra = j.extra || []).push({ reason: em[1].trim(), no: o.no, spec: o.spec, used: r2(u), at: o.at, who: o.worker || o.by });
  });
  const recent = Object.keys(J).map((k) => J[k]).filter((j) => !isTestNo(j.no)).sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, recShow ? 15 : 40).map((j) => ({
    no: j.no, desc: j.desc, at: j.at, worker: j.workers.join(', '), recBy: j.rw.join(', '), coilBy: j.cw.join(', '), kw: j.kw, rec: !!j.rec, coil: j.used !== null, used: j.used,
    specs: Object.keys(j.specs).map((s) => s + ' ' + j.specs[s] + 'kg').join(', '), specList: Object.keys(j.sk || {}).map((k) => ({ kind: k.split('|')[0], spec: k.split('|').slice(1).join('|'), kg: j.sk[k] })).sort((a, b) => b.kg - a.kg), extra: j.extra || [] }));
  // 재고조사 이번 달
  const st = await CO_ADMIN.stocktake(m, {});
  const w = st.items.filter((x: any) => x.g === 'w');
  const stk = { month: st.month, total: w.length, done: w.filter((x: any) => x.done).length, info: st.items.length - w.length,
    diff: st.items.filter((x: any) => x.done === 'w' && Math.abs(num(x.diff)) > 1).map((x: any) => ({ no: x.no, spec: x.spec, loc: x.loc, diff: x.diff })),
    missing: w.filter((x: any) => !x.done).map((x: any) => ({ no: x.no, spec: x.spec, kind: x.kind, loc: x.loc, rem: x.rem, g: x.g })),
    weigh: w.length, check: 0, auto: 0 };
  // v61: 지난 6달 평균(소진 예측 기준을 6달로 고른 경우)
  const m7 = monthsBack(7), past6 = m7.slice(1), u6: any = {};
  (await q(db.rpc('coil_monthly', { p_from: m7[6] + '-01' })) as any[]).forEach((o) => { if (past6.indexOf(o.month) < 0) return; const k = specTxt(o.spec) + '|' + o.kind; u6[k] = (u6[k] || 0) + Number(o.used); });
  mon.rows.forEach((r: any) => { r.avg6 = r2((u6[r.spec + '|' + r.kind] || 0) / 6); r.cover6 = r.avg6 > 0 ? Math.round(r.stock / r.avg6 * 10) / 10 : null; });
  return { at: nowStr(), month, me: { name: m.name, admin: m.admin, owner: m.owner }, inrollTypes: (await coTypes()).filter((t) => t.spec).map((t) => ({ type: t.name, spec: t.spec, unit: t.unit, safety: t.alert })), stock, monthly: mon, daily: Object.keys(daily).map((d) => ({ d, used: daily[d].used, test: daily[d].test })), recent, stk, cfg, types: m.admin ? await coTypes() : [], mail: m.admin ? String((await coSet()).mail || '') : null };
}
async function stockByDay(days: string[], S: any, T: any[], tSpec: any) {
  const C = (await readCoils(T)).filter((c) => String(c.kind).toUpperCase() !== TEST_KIND), info: any = {};
  C.forEach((c) => { const rn = c.kind === '인롤' || tSpec[c.type] ? c.type : ''; info[c.no] = rn ? { key: '인롤|' + rn, kind: '인롤', spec: rn } : { key: c.kind + '|' + c.spec, kind: c.kind, spec: c.spec }; });
  const end = days[days.length - 1] + '~', mv: any[] = [];
  for (let off = 0; ; off += 1000) { const r: any[] = await q(db.from('coil_moves').select('id,at,no,delta,cancel_of').lt('at', end).order('seq').range(off, off + 999)); mv.push(...r); if (r.length < 1000) break; }
  const gone: any = {}; mv.forEach((m) => { if (m.cancel_of) { gone[m.cancel_of] = 1; gone[m.id] = 1; } });
  const rem: any = {}, out: any = {}, emptyKg = Number(S.emptyKg) || 0;
  const live = mv.filter((m) => !gone[m.id] && info[String(m.no).toUpperCase()] && isFinite(num(m.delta))).sort((x, y) => (String(x.at) < String(y.at) ? -1 : String(x.at) > String(y.at) ? 1 : 0));
  let i = 0;
  days.forEach((d) => {
    const de = d + '~';
    while (i < live.length && String(live[i].at) < de) { const n = String(live[i].no).toUpperCase(); rem[n] = (rem[n] || 0) + num(live[i].delta); i++; }
    Object.keys(rem).forEach((n) => { const f = info[n], v = rem[n] > emptyKg ? rem[n] : 0; const o = out[f.key] = out[f.key] || { kind: f.kind, spec: f.spec, d: {} }; o.d[d] = r2((o.d[d] || 0) + v); });
  });
  return Object.keys(out).map((k) => out[k]);
}
// v69: 포스코 등록표 = 한 주(월~일) 날짜별 × 코일 규격별 사용량(kg). 취소된 사용은 뺌. 시험(TEST)은 test=true일 때만(그때는 시험 것만)
async function usageWeek(token: any, a: any) {
  await me(token, 'co'); a = a || {};
  const from = String(a.from || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) err('시작 날짜가 이상합니다.');
  const days: string[] = []; const t0 = Date.parse(from + 'T00:00:00Z');
  for (let i = 0; i < 7; i++) days.push(new Date(t0 + i * DAY).toISOString().slice(0, 10));
  const test = !!a.test, rows: any[] = [];
  for (let off = 0; ; off += 1000) {
    let qy = db.from('coil_moves').select('id,at,no,spec,kind,type,delta').eq('type', '출고').gte('at', days[0]).lt('at', days[6] + '~').order('seq').range(off, off + 999);
    qy = test ? qy.like('no', 'TEST-%') : qy.not('no', 'like', 'TEST-%');
    const r: any[] = await q(qy); rows.push(...r); if (r.length < 1000) break;
  }
  const cancelled: any = {}, ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 300) (await q(db.from('coil_moves').select('cancel_of').in('cancel_of', ids.slice(i, i + 300))) as any[]).forEach((x) => { cancelled[x.cancel_of] = 1; });
  // 이동 기록에는 코일 종류 이름이 없어서, 인롤은 규격(4.5, 3.5×7 등)으로 종류 이름을 찾음
  const T = await coTypes(), tSpec: any = {}, bySpec: any = {}; T.forEach((t: any) => { if (t.spec) { tSpec[t.name] = t.spec; bySpec[specTxt(t.spec)] = t.name; } });
  if (test) TEST_INROLL.forEach((t) => { bySpec[specTxt(t.spec)] = t.type; });
  const used: any = {};
  rows.forEach((r) => {
    if (cancelled[r.id]) return; const u = -num(r.delta); if (!isFinite(u) || !u) return;
    const sp = specTxt(r.spec), nm = bySpec[sp], inr = !!nm || r.kind === '인롤', key = inr ? '인롤|' + (nm || sp) : r.kind + '|' + sp;
    const x = used[key] = used[key] || { kind: inr ? '인롤' : r.kind, spec: inr ? (nm || sp) : sp, d: {} };
    const d = String(r.at).slice(0, 10); x.d[d] = r2((x.d[d] || 0) + u);
  });
  // 안 쓴 규격: 설정의 선종별 규격 + 인롤 종류 + 지금 재고가 있는 규격 중 이번 주에 안 쓴 것
  const all: any = {}, S = await coSet();
  if (!test) {
    Object.keys(S.specsBy || {}).forEach((k) => { if (k === '인롤') return; (S.specsBy[k] || []).forEach((sp: string) => { all[k + '|' + specTxt(sp)] = { kind: k, spec: specTxt(sp) }; }); });
    T.forEach((t: any) => { if (t.spec) all['인롤|' + t.name] = { kind: '인롤', spec: t.name }; });
  }
  const stock: any = {};
  (await stockCalc()).forEach((s: any) => {
    const isT = String(s.kind).toUpperCase() === TEST_KIND; if (isT !== test) return;
    const rn = s.kind === '인롤' || tSpec[s.type] ? s.type : isT ? bySpec[specTxt(s.spec)] : '', key = rn ? '인롤|' + rn : s.kind + '|' + s.spec;
    stock[key] = r2((stock[key] || 0) + num(s.total)); if (!all[key]) all[key] = { kind: rn ? '인롤' : s.kind, spec: rn || s.spec };
  });
  const unused = Object.keys(all).filter((k) => !used[k]).map((k) => ({ kind: all[k].kind, spec: all[k].spec, stock: stock[k] || 0 }));
  // v96 (12-05): 날짜별 재고 = 그날 끝났을 때 남은 양(kg). 타래마다 그날까지의 기록(등록·입고·사용·무게 맞추기·재고조사 보정)을 더함.
  //   취소된 기록과 취소 줄은 둘 다 뺌(처음부터 없던 것처럼) → 등록 취소한 타래는 0. 다 쓴 타래(남은 양 ≤ 소진 기준)는 0 = 지금 재고 계산과 같음.
  //   등록대기·미등록 라벨은 지금 재고처럼 안 셈. 타래의 규격·종류는 지금 값으로 묶음. 오늘 줄 = 지금 재고와 같아야 함.
  const stockDays = test ? [] : await stockByDay(days, S, T, tSpec);
  return { days, used: Object.keys(used).map((k) => Object.assign(used[k], { stock: stock[k] || 0 })), unused, test, stockDays };
}
// v73: 보관 장소 순서 — '3번 선반 B' → [3, B], 작업대는 선반 뒤, 장소 없음은 맨 끝
function locKey(l: any) {
  const t = String(l || '').trim(), m = t.match(/(\d+)\s*번?\s*선반\s*([A-Za-z])?/);
  if (m) return [0, Number(m[1]), (m[2] || '').toUpperCase(), t];
  return [t ? (t.indexOf('작업대') >= 0 ? 1 : 2) : 3, 0, '', t];
}
function locOrder(a: any, b: any) {
  const x = locKey(a), y = locKey(b);
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
// v61: 상황판 관리 (코일 관리자·운영자만). 알림 기준 무게는 코일 앱과 같은 coil_types.alert (adminCall setTypes로 바꿈)
const BOARD_DEF: any = { notice: '', noticeUntil: '', show: { stock: true, monthly: true, recent: true, stk: true, soon: true }, orderTo: '', orderMode: 'month', orderRound: 5, basis: 3, redWeeks: 4, hide: [], showTest: true, recShow: true };
async function boardSet(token: any, a: any) {
  const m = await me(token, 'co'); if (!m.admin && !(await isRoomAdmin(m, 'board'))) err('상황판 관리는 상황판·코일 관리자와 운영자만 할 수 있습니다.');
  a = a || {}; const old = Object.assign({}, BOARD_DEF, await getSetting('board.cfg', {}));
  const sh: any = {}; Object.keys(BOARD_DEF.show).forEach((k) => { sh[k] = !(a.show && a.show[k] === false); });
  const until = String(a.noticeUntil || '').trim();
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) err('공지 끝나는 날은 2026-12-03 처럼 적어 주세요.');
  const cfg = { notice: txt(a.notice).slice(0, 80), noticeUntil: until, show: sh, orderTo: txt(a.orderTo).slice(0, 60),
    orderMode: a.orderMode === 'base' ? 'base' : 'month', orderRound: [1, 5, 10].indexOf(Number(a.orderRound)) >= 0 ? Number(a.orderRound) : 5,
    basis: Number(a.basis) === 6 ? 6 : 3, redWeeks: Math.max(1, Math.min(26, Math.round(num(a.redWeeks) || 4))),
    // v68: 규격별 재고 그래프에서 숨길 규격('선종|규격' 또는 인롤 '인롤|종류이름'), 시험(TEST) 재고 보이기
    hide: (Array.isArray(a.hide) ? a.hide : old.hide || []).map((x: any) => txt(x).slice(0, 60)).filter(String).slice(0, 400),
    showTest: a.showTest === undefined ? old.showTest !== false : a.showTest !== false,
    // v95: 작업 진행에 권선일지 기록 보이기(기본) / 숨기기(최근 3일 코일 등록만)
    recShow: a.recShow === undefined ? old.recShow !== false : a.recShow !== false };
  await putSetting('board.cfg', cfg);
  await stLog(m.name, '상황판 설정', 'board', JSON.stringify(old), JSON.stringify(cfg));
  return cfg;
}
// v6 (4-6): 재고조사 '있는지만 확인' — QR만 찍으면 이번 달 확인됨 (관리자, 휴대폰 보관 후 늦게 올려도 됨)
async function stkSeen(token: any, a: any) {
  const m = await me(token, 'co');
  if (!m.admin) err('재고조사는 관리자만 할 수 있습니다.');
  a = a || {};
  const S = await coSet(), no = normNo(a.no, S);
  const c: any = await q(db.from('coils').select('no').eq('no', no).maybeSingle());
  if (!c) err(no + ' 번 타래를 찾지 못했습니다.');
  const at = usedAt(a.ts) || nowStr(), month = (at.slice(0, 7));
  const { error } = await db.from('stk_checks').insert({ month, no, at, by: m.name, req_id: txt(a.reqId) });
  if (error && !/duplicate|unique/i.test(error.message)) err('저장소 오류: ' + error.message);
  return { no, at, dup: !!error };
}
// v7 (4-7): 팀원은 '수정 요청'만, 관리자가 고침. 고칠 때마다 전 값·후 값·누가·언제를 그 기록(edits)과 coil_edits에 남김 (지우지 않음)
async function openReqs() { const { count } = await db.from('edit_reqs').select('id', { count: 'exact', head: true }).eq('state', ''); return count || 0; }
async function askEdit(token: any, a: any) {
  const m = await me(token, 'co');
  a = a || {};
  const msg = txt(a.msg).slice(0, 500); if (!msg) err('무엇이 틀렸는지 적어 주세요.');
  const o: any = await q(db.from('coil_moves').select('id,no,by,worker').eq('id', String(a.id || '')).maybeSingle());
  if (!o) err('그 기록을 찾지 못했습니다.');
  if (a.reqId) { const d: any[] = await q(db.from('edit_reqs').select('id').eq('req_id', String(a.reqId)).limit(1)); if (d.length) return { id: d[0].id, dup: true }; }
  const r: any[] = await q(db.from('edit_reqs').insert({ at: nowStr(), who: m.name, move_id: o.id, no: o.no, msg, req_id: txt(a.reqId) }).select('id'));
  return { id: r[0].id };
}
const EDIT_F: any = { target: '작업번호', kw: 'kW', worker: '작업자', memo: '메모', used: '쓴 양' };
async function editMove(m: Me, a: any) {
  a = a || {};
  const o: any = await q(db.from('coil_moves').select('*').eq('id', String(a.id || '')).maybeSingle());
  if (!o) err('그 기록을 찾지 못했습니다.');
  const ch: any[] = [], up: any = {};
  for (const k of ['target', 'kw', 'worker', 'memo']) {
    if (a[k] === undefined) continue;
    const v = txt(a[k]), b = txt(o[k] ?? '');
    if (v !== b) { ch.push({ f: EDIT_F[k], b, a: v }); up[k] = v; }
  }
  let shift = 0, later: any[] = [];
  if (a.used !== undefined && String(a.used).trim() !== '') {
    if (o.type !== '출고') err('쓴 양은 쓰기(출고) 기록만 고칠 수 있습니다. 무게가 틀렸으면 저울에 올려 ‘무게 맞추기’를 하세요.');
    const c: any = await q(db.from('coil_moves').select('id').eq('cancel_of', o.id).limit(1)); if (c && c.length) err('취소된 기록은 쓴 양을 고칠 수 없습니다.');
    const u = r2(num(a.used)); if (!isFinite(u) || u < 0) err('쓴 양을 0 이상 숫자로 넣어 주세요.');
    const oldU = r2(-Number(o.delta));
    if (Math.abs(u - oldU) >= 0.005) {
      shift = r2(oldU - u); // 덜 썼으면 남은 양이 늘어남
      later = await q(db.from('coil_moves').select('id,type,before,after,delta').eq('no', o.no).gt('seq', o.seq).order('seq').limit(5000));
      // 그 뒤에 저울로 무게를 맞춘 기록이 있으면 지금 남은 무게는 저울 값이 맞으므로 그대로 둠
      if (!later.some((L) => L.type === '실사조정')) {
        const row: any = await q(db.from('coils').select('*').eq('no', o.no).maybeSingle()); if (!row) err('타래를 찾지 못했습니다.');
        const rem = r2(Number(row.rem) + shift); if (rem < 0) err('이렇게 고치면 남은 무게가 0보다 작아집니다.');
        const S = await coSet();
        await setRem(o.no, Number(row.rem), rem, rem <= S.emptyKg ? ST_EMPTY : ST_USE);
      }
      up.delta = r2(-u); up.after = r2(Number(o.before) - u);
      ch.push({ f: EDIT_F.used, b: oldU + 'kg', a: u + 'kg' });
    }
  }
  if (!ch.length) err('바뀐 것이 없습니다.');
  const e = { at: nowStr(), who: m.name, why: txt(a.why).slice(0, 300), ch, req: a.reqId ? Number(a.reqId) : null };
  up.edits = (Array.isArray(o.edits) ? o.edits : []).concat([e]);
  await q(db.from('coil_moves').update(up).eq('id', o.id));
  // 쓴 양이 바뀌면 그 뒤 같은 타래 기록의 '전→후' 숫자도 같이 옮김 (합계가 맞게)
  if (shift) {
    for (const L of later) {
      if (L.type === '실사조정') { await q(db.from('coil_moves').update({ before: r2(Number(L.before) + shift), delta: r2(Number(L.delta) - shift) }).eq('id', L.id)); break; }
      await q(db.from('coil_moves').update({ before: r2(Number(L.before) + shift), after: r2(Number(L.after) + shift) }).eq('id', L.id));
    }
  }
  await q(db.from('coil_edits').insert(ch.map((c) => ({ at: e.at, who: m.name, no: o.no, field: '기록 ' + o.id + ' ' + c.f, before: c.b, after: c.a }))));
  if (a.reqId) await q(db.from('edit_reqs').update({ state: '고침', done_by: m.name, done_at: e.at }).eq('id', Number(a.reqId)));
  return { ok: true, ch };
}
// v8: 잘못 등록 취소 (관리자, 한 번도 안 쓴 타래만). 등록 기록을 '취소'로 지워진 셈 처리 → 재고·월별 입고·사용량 어디에도 안 잡힘.
// 코일 줄과 기록은 지우지 않고 상태 '등록취소'로 남김 (누가·언제·왜)
async function voidCoil(m: Me, a: any) {
  const S = await coSet(), no = normNo(a.no, S), why = txt(a.why).slice(0, 300);
  if (!why) err('왜 취소하는지 적어 주세요. (예: 두 번 등록함)');
  const row: any = await q(db.from('coils').select('*').eq('no', no).maybeSingle());
  if (!row) err(no + ' 번 타래가 없습니다.');
  if (row.status === ST_VOID) err('이미 등록 취소한 타래입니다.');
  const mv: any[] = await q(db.from('coil_moves').select('id,type,cancel_of').eq('no', no).order('seq').limit(5000));
  const cancelled: any = {}; mv.forEach((x) => { if (x.cancel_of) cancelled[x.cancel_of] = 1; });
  const used = mv.filter((x) => TYPES.indexOf(x.type) >= 0 && !cancelled[x.id]);
  if (used.length) err(no + ' 번은 이미 쓰거나 무게를 맞춘 기록이 ' + used.length + '건 있어서 등록 취소를 할 수 없습니다. (쓴 기록은 남아야 해요)');
  const reg = mv.find((x) => x.type === '신규등록' && !cancelled[x.id]);
  const T = await coTypes(), c = await readCoilRow(row, T), before = r2(c.rem), now = nowStr();
  const upd: any[] = await q(db.from('coils').update({ rem: 0, status: ST_VOID, changed_at: now }).eq('no', no).eq('rem', row.rem).select('no'));
  if (!upd.length) err('방금 다른 사람이 이 타래를 바꿨습니다. 다시 열고 해 주세요.');
  await logRow({ no, type: '취소', spec: c.spec, kind: c.kind, worker: m.name, target: '', mode: '', gross: '', delta: r2(-before), before, after: 0, by: m.name,
    memo: '[등록 취소] ' + why, cancelOf: reg ? reg.id : '' });
  await q(db.from('coil_edits').insert({ at: now, who: m.name, no, field: '등록 취소', before: c.status + ' ' + before + 'kg', after: ST_VOID + ' (' + why + ')' }));
  return { ok: true, no };
}
async function cancelMove(token: any, id: any) {
  const m = await me(token, 'co');
  const o = (await history({ id }, 1))[0];
  if (!o) err('그 기록을 찾지 못했습니다.');
  if (o.cancelled) err('이미 취소된 기록입니다.');
  if (TYPES.indexOf(o.type) < 0) err(o.type + ' 기록은 취소할 수 없습니다. 타래 정보가 틀렸으면 ‘정보 수정’으로 고치세요.');
  if (!m.admin) err('기록 취소는 관리자만 할 수 있습니다. 틀린 곳이 있으면 [🙋 수정 요청]을 눌러 주세요.');
  const S = await coSet(), T = await coTypes();
  const row: any = await q(db.from('coils').select('*').eq('no', o.no).maybeSingle());
  if (!row) err('타래를 찾지 못했습니다.');
  const c = await readCoilRow(row, T);
  const d = num(o.delta), before = r2(c.rem), after = r2(before - d);
  if (after < 0) err('이 기록을 취소하면 남은 무게가 0보다 작아집니다. 타래를 저울에 올려 ‘무게 맞추기’로 바로잡아 주세요.');
  await setRem(o.no, Number(row.rem), after, after <= S.emptyKg ? ST_EMPTY : ST_USE);
  const nid = await logRow({ no: o.no, type: '취소', spec: c.spec, kind: c.kind, worker: o.worker, target: o.target, kw: o.kw, mode: '', gross: '', delta: r2(-d), before, after, by: m.name, memo: '[취소] ' + id + ' (' + o.type + ' ' + o.at + ')', cancelOf: String(id) });
  return { id: nid, after };
}
async function setOrder(token: any, spec: any, kind: any, done: any, memo: any, type: any) {
  const m = await me(token, 'co');
  const k = specKey(spec, kind, type);
  const v = { order_state: done ? '발주완료' : '', order_at: done ? nowStr() : '', order_memo: done ? txt((memo || '') + ' (' + m.name + ')') : '' };
  const ex: any = await q(db.from('coil_specs').select('key').eq('key', k).maybeSingle());
  if (ex) await q(db.from('coil_specs').update(v).eq('key', k));
  else await q(db.from('coil_specs').insert(Object.assign({ key: k, spec: String(spec), kind: String(kind || ''), ctype: type && type !== TYPE_DEF ? String(type) : '' }, v)));
  return { ok: true };
}
async function clearOrder(spec: string, kind: string, type: string) {
  const k = specKey(spec, kind, type);
  const p: any = await q(db.from('coil_specs').select('*').eq('key', k).maybeSingle());
  if (p && p.order_state) await q(db.from('coil_specs').update({ order_state: '', order_memo: (p.order_memo + ' → 입고 ' + nowStr()).trim() }).eq('key', k));
}
async function setSafety(token: any, spec: any, kind: any, kg: any) {
  const m = await me(token, 'co');
  if (!m.admin) err('안전재고는 관리자만 바꿀 수 있습니다.');
  const n = num(kg); if (!isFinite(n) || n < 0) err('kg를 숫자로 넣어주세요.');
  const k = specKey(specTxt(spec), kind, ''); // v81: 규격 모양 맞춤 ('1.0' → '1')
  const ex: any = await q(db.from('coil_specs').select('key').eq('key', k).maybeSingle());
  if (ex) await q(db.from('coil_specs').update({ safety: n }).eq('key', k));
  else await q(db.from('coil_specs').insert({ key: k, spec: specTxt(spec), kind: String(kind || ''), safety: n }));
  return { ok: true };
}
// v81: 관리 화면용 규격별 알림 목록 { common, blank, rows:[{kind,spec,own,off,total,low}] }
async function specAlertList() {
  const S = await coSet(), R = regSpecs(S), P = await readSpecs(), T = await coTypes(), st = await stockCalc(), tot: any = {};
  st.forEach((x) => { if (x.type === TYPE_DEF) tot[specKey(x.spec, x.kind, '')] = x; });
  const rows: any[] = [];
  const add = (k: string, r: any, off: boolean) => { const p = P[k] || {}, x = tot[k] || {}; rows.push({ kind: r.kind, spec: r.spec, own: typeof p.safety === 'number' && isFinite(p.safety) ? p.safety : null, off, total: x.total || 0, low: !!x.low }); };
  Object.keys(R.on).forEach((k) => add(k, R.on[k], false)); Object.keys(R.off).forEach((k) => add(k, R.off[k], true));
  return { common: typeOf(T, TYPE_DEF).alert, blank: S.specBlank === 'none' ? 'none' : 'common', kinds: (S.kinds || []).filter((k: string) => k !== '인롤'), specsBy: S.specsBy, rows };
}
async function labelData(token: any, nos: any) {
  await me(token, 'co');
  const S = await coSet();
  const want = String(nos || '').split(/[,\s]+/).map((x) => normNo(x, S)).filter(String);
  if (!want.length) err('라벨을 뽑을 타래 번호를 넣어 주세요.');
  const C = await readCoils(undefined, undefined, true);
  return { appUrl: QR_APP_URL, rows: want.map((no) => C.find((c) => c.no === no)).filter(Boolean).map((c: any) => ({ no: c.no, spec: c.spec, kind: c.kind, type: c.type, loc: c.loc, maker: c.maker, w: Math.round(c.rem * 10) / 10 })) };
}
async function clientLog(token: any, msg: any) {
  let m: Me; try { m = await me(token, 'co'); } catch (_e) { return false; }
  await q(db.from('diag_log').insert({ at: kst().slice(0, 10) + ' ' + kst().slice(11, 19), who: m.name, msg: String(msg || '').slice(0, 500) }));
  return true;
}
async function coilMailSet(who: string, mail: any) {
  const list = String(mail || '').split(/[,;\s]+/).map((x) => x.trim()).filter(String);
  list.forEach((x) => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)) err(x + ' 은(는) 메일 주소 모양이 아닙니다.'); });
  const s = await getSetting('coil.settings', {}), old = s.mail || '';
  s.mail = list.join(', '); await putSetting('coil.settings', s);
  await q(db.from('coil_edits').insert({ at: nowStr(), who, no: '(설정)', field: '부족 알림 메일', before: txt(old), after: txt(s.mail) }));
  return { mail: s.mail };
}
const CO_ADMIN: any = {
  // v80: 라벨 먼저 — 선반 위치·장수를 골라 차례 번호를 '미등록'으로 받아 둠 (라벨 인쇄용)
  reserveLabels: async (m: Me, a: any) => {
    const S = await coSet(), loc = txt(a && a.loc), cnt = Math.floor(num(a && a.count));
    if (!loc) err('라벨에 찍을 선반 위치를 골라 주세요.');
    if (!(cnt >= 1 && cnt <= 63)) err('라벨 장수는 1~63장으로 넣어 주세요. (A4 한 장 21칸)');
    const dup = await getSetting('coil.reserveReq', {}); if (a.reqId && dup[a.reqId]) return dup[a.reqId];
    const now = nowStr(), nos: string[] = [];
    for (let i = 0; i < cnt; i++) {
      for (let k = 0; ; k++) {
        const no = await nextNo(S);
        const { error } = await db.from('coils').insert({ no, spec: '', kind: '', rem: 0, loc, status: ST_BLANK, reg_at: now, reg_by: m.name, changed_at: now, memo: '' });
        if (!error) { nos.push(no); break; }
        if (!/duplicate|unique/i.test(error.message) || k > 5) err('저장소 오류: ' + error.message);
      }
    }
    await q(db.from('coil_edits').insert({ at: now, who: m.name, no: nos[0] + '~' + nos[nos.length - 1], field: '라벨 먼저 뽑기', before: '', after: loc + ' ' + nos.length + '장' }));
    const out = { nos, loc };
    if (a.reqId) { const k = Object.keys(dup); if (k.length > 30) k.slice(0, k.length - 30).forEach((x) => delete dup[x]); dup[a.reqId] = out; await putSetting('coil.reserveReq', dup); }
    return out;
  },
  blankList: async () => blankRows(),
  // v80: QR 취소 — 안 쓴 미등록 라벨 번호를 버림 (등록취소로 남김, 번호는 다시 안 씀)
  cancelBlanks: async (m: Me, a: any) => {
    const S = await coSet(), nos = (a && a.nos || []).map((x: any) => normNo(x, S)).filter(String), now = nowStr(), out: string[] = [];
    for (const no of nos) {
      const up: any[] = await q(db.from('coils').update({ status: ST_VOID, changed_at: now, memo: 'QR 취소 (라벨만 뽑고 안 씀)' }).eq('no', no).eq('status', ST_BLANK).select('no'));
      if (up.length) out.push(no);
    }
    if (out.length) await q(db.from('coil_edits').insert({ at: now, who: m.name, no: out.join(','), field: 'QR 취소', before: ST_BLANK, after: ST_VOID }));
    return { count: out.length, nos: out };
  },
  // v67: 등록 대기 — 내가 번호만 받아 둔 타래 / 최종 완료(재고에 넣음) / 대기 중 취소(등록취소로 남김)
  waitList: async (m: Me) => {
    const T = await coTypes();
    const r: any[] = await q(db.from('coils').select('*').eq('status', ST_WAIT).eq('reg_by', m.name).order('seq').limit(500));
    const out: any[] = []; for (const c of r) out.push(coilOut(await readCoilRow(c, T))); return out;
  },
  confirmCoils: async (m: Me, a: any) => {
    const S = await coSet(), nos = (a && a.nos || []).map((x: any) => normNo(x, S)).filter(String);
    if (!nos.length) err('최종 완료할 타래가 없습니다.');
    const r: any[] = await q(db.from('coils').select('no,spec,kind,ctype,rem').eq('status', ST_WAIT).in('no', nos));
    const now = nowStr(), done: string[] = [];
    for (const c of r) {
      const up: any[] = await q(db.from('coils').update({ status: Number(c.rem) <= S.emptyKg ? ST_EMPTY : ST_USE, changed_at: now }).eq('no', c.no).eq('status', ST_WAIT).select('no'));
      if (up.length) { done.push(c.no); await clearOrder(specTxt(c.spec), c.kind, c.ctype || TYPE_DEF); }
    }
    if (done.length) await q(db.from('coil_edits').insert({ at: now, who: m.name, no: done.join(','), field: '등록 최종 완료', before: ST_WAIT, after: ST_USE }));
    return { count: done.length, nos: done };
  },
  cancelWait: async (m: Me, a: any) => {
    const S = await coSet(), nos = (a && a.nos || []).map((x: any) => normNo(x, S)).filter(String), out: string[] = [];
    for (const no of nos) {
      const row: any = await q(db.from('coils').select('status').eq('no', no).maybeSingle());
      if (!row || row.status !== ST_WAIT) continue;
      await voidCoil(m, { no, why: txt(a.why) || '등록 대기 중 취소' }); out.push(no);
    }
    return { count: out.length, nos: out };
  },
  // 엑셀로 내려받기: 규격별 합계 + 타래별 목록 (화면에서 엑셀 파일로 만듦)
  stockExport: async (m: Me) => {
    const G = await stockCalc(), C = await readCoils();
    C.sort((a, b) => (a.no < b.no ? -1 : a.no > b.no ? 1 : 0));
    return { at: nowStr(), who: m.name,
      groups: G.map((g) => [g.spec, g.kind, g.type, g.count, g.total, g.safety == null ? '' : g.safety, g.low ? '부족' : '', g.order ? g.order + (g.orderAt ? ' (' + g.orderAt + ')' : '') : '']),
      coils: C.map((x) => [x.no, x.spec, x.kind, x.type, x.maker, x.loc, r2(x.rem), x.tareDef ? '' : x.tare, x.status, x.reg, x.changed, x.memo]) };
  },
  users: async (m: Me) => m.P.filter((u) => !u.off).map((u) => { const R = roles(m.P, u); return { name: u.name, admin: R.coilAdmin, owner: R.owner, wlAdmin: R.wlAdmin, temp: u.temp }; }),
  setCoilAdmins: async (m: Me, a: any) => {
    const want = (a.names || []).map(normName);
    const pick = m.P.filter((u) => !u.off && (roles(m.P, u).owner || want.indexOf(normName(u.name)) >= 0));
    if (!pick.some((u) => u.id === m.id)) err('나 자신은 코일 관리자에서 뺄 수 없습니다. 다른 사람을 관리자로 정한 뒤, 그 사람이 빼 주세요.');
    const old = m.P.filter((u) => roles(m.P, u).coilAdmin).map((u) => u.name).join(', ');
    for (const u of m.P) await q(db.from('people').update({ coil_admin: pick.some((x) => x.id === u.id) }).eq('id', u.id));
    const txtNow = pick.map((u) => u.name).join(', ');
    await q(db.from('coil_edits').insert({ at: nowStr(), who: m.name, no: '(설정)', field: '코일 관리자', before: txt(old), after: txt(txtNow) }));
    return { names: pick.map((u) => u.name) };
  },
  backupInfo: async () => backupInfo(),
  backupNow: async () => backupNow(),
  logoutAll: async (m: Me) => {
    const th = await sha256hex(m.token);
    const r: any[] = await q(db.from('sessions').delete().neq('token_hash', th).select('token_hash'));
    await q(db.from('coil_edits').insert({ at: nowStr(), who: m.name, no: '(로그인)', field: '모든 휴대폰 로그아웃', before: r.length + '대', after: '0대' }));
    return { count: r.length };
  },
  editMove: async (m: Me, a: any) => editMove(m, a),
  voidCoil: async (m: Me, a: any) => voidCoil(m, a),
  editReqs: async () => {
    const open: any[] = await q(db.from('edit_reqs').select('*').eq('state', '').order('id').limit(200));
    const done: any[] = await q(db.from('edit_reqs').select('*').neq('state', '').order('id', { ascending: false }).limit(20));
    const ids = open.concat(done).map((r) => r.move_id), mv: any = {};
    if (ids.length) (await q(db.from('coil_moves').select('*').in('id', ids))).forEach((r: any) => { mv[r.id] = moveOut(r, false); });
    const out = (r: any) => ({ id: r.id, at: r.at, who: r.who, msg: r.msg, state: r.state, doneBy: r.done_by, doneAt: r.done_at, note: r.done_note, move: mv[r.move_id] || null });
    return { open: open.map(out), done: done.map(out) };
  },
  closeReq: async (m: Me, a: any) => {
    const r: any = await q(db.from('edit_reqs').select('*').eq('id', Number(a.id)).maybeSingle()); if (!r) err('요청을 찾지 못했습니다.');
    await q(db.from('edit_reqs').update({ state: '안 고침', done_by: m.name, done_at: nowStr(), done_note: txt(a.note).slice(0, 300) }).eq('id', r.id));
    return { ok: true };
  },
  // v73 (경선 님 11-29): 이번 달 조사 = 이번 달 쓴 타래만 저울에 다시 잼(g:'w'), 안 쓴 타래는 보기만(g:'i'). 분기 전체 조사(full) = 모든 타래를 잼.
  // 순서는 보관 장소 순서(1번 선반 A·B·C → 2번 선반 … → 작업대 → 장소 없음)
  stocktake: async (_m: Me, a: any) => {
    const month = today().slice(0, 7), tag = '재고조사 ' + month, done: any = {}, used: any = {}, full = !!(a && a.full);
    (await history({ type: '실사조정', from: month + '-01' }, 5000)).forEach((o) => {
      if (o.cancelled || o.target !== tag) return;
      if (!done[o.no]) done[o.no] = { at: o.at, diff: 0, by: o.by };
      done[o.no].diff = r2(done[o.no].diff + num(o.delta));
    });
    (await history({ type: '출고', from: month + '-01' }, 5000)).forEach((o) => { if (!o.cancelled) used[o.no] = 1; });
    const items: any[] = [];
    (await readCoils()).forEach((c) => {
      if (!c.no || isTestNo(c.no)) return; // v64: 시험용 코일은 실제로 없으니 재고조사에서 뺌
      const w = done[c.no];
      if (c.status === ST_EMPTY && !w) return;
      const g = full || used[c.no] || w ? 'w' : 'i';
      const x: any = { no: c.no, spec: c.spec, kind: c.kind, type: c.type, loc: c.loc || '', rem: r2(c.rem), tare: c.tare, tareSet: c.tareSet, g };
      if (w) { x.done = 'w'; x.at = w.at; x.diff = w.diff; x.by = w.by; }
      items.push(x);
    });
    items.sort((p, o) => locOrder(p.loc, o.loc) || (p.no < o.no ? -1 : 1));
    return { month, tag, full, items };
  },
  // v3: 코일 종류(일반 환선·인롤…) — 알림 무게, 인롤은 이름·규격·1대당 무게도 고침 (이름을 바꾸면 그 종류 타래도 같이 바뀜)
  setTypes: async (m: Me, a: any) => {
    const cur: any[] = await q(db.from('coil_types').select('*'));
    const now = nowStr(), logs: any[] = [];
    for (const r of (a.rows || [])) {
      const oldName = String(r.old || r.name || '').trim(); let name = String(r.name || '').trim(); if (!name) name = oldName; if (!name) continue;
      const old = cur.find((x) => x.name === oldName) || cur.find((x) => (TYPE_ALIAS[x.name] || x.name) === oldName);
      if (r.alertOnly && !old) continue; // v98: 상황판 관리자는 있는 종류의 알림 무게만
      if (r.tare === undefined && old) r.tare = old.tare === null ? '' : old.tare;
      const blank = String(r.tare ?? '').trim() === '', t = blank ? null : num(r.tare), al = num(r.alert);
      if (!blank && (!isFinite(t as number) || (t as number) < 0 || (t as number) > 30)) err(name + ': 빈 보빈 무게를 0~30kg 숫자로 넣거나 비워 두세요 (비우면 등록 때 직접 씀).');
      const alv = isFinite(al) && al > 0 ? al : null, alTxt = alv === null ? '알림 없음' : String(alv);
      const isDef = name === TYPE_DEF || oldName === TYPE_DEF;
      const spec = isDef ? '' : (r.spec === undefined ? (old ? old.spec || '' : '') : specTxt(r.spec));
      const un = num(r.unit), unit = isDef ? null : (r.unit === undefined ? (old ? old.unit : null) : (isFinite(un) && un > 0 ? un : null));
      if (isDef && name !== TYPE_DEF) err('일반 환선은 이름을 바꿀 수 없습니다.');
      if (name !== oldName && cur.some((x) => x.name === name)) err(name + ' 은(는) 이미 있는 종류 이름입니다.');
      const desc = (o: any) => (o.tare ?? '') + 'kg / ' + (o.alert === null || o.alert === undefined ? '알림 없음' : o.alert) + (o.spec ? ' / 규격 ' + o.spec : '') + (o.unit ? ' / 1대 ' + o.unit + 'kg' : '');
      const nv = { tare: t, alert: alv, spec, unit };
      if (!old) { await q(db.from('coil_types').insert(Object.assign({ name, sort: cur.length + 1 }, nv))); logs.push({ at: now, who: m.name, no: '(코일종류)', field: name, before: '(새로)', after: desc(nv) }); continue; }
      const same = old.name === name && String(old.tare ?? '') === String(t ?? '') && String(old.alert ?? '') === String(alv ?? '') && String(old.spec ?? '') === String(spec) && String(old.unit ?? '') === String(unit ?? '');
      if (same) continue;
      await q(db.from('coil_types').update(Object.assign({ name }, nv)).eq('name', old.name));
      if (old.name !== name) {
        const cs: any[] = await q(db.from('coils').select('no,spec').eq('ctype', old.name));
        await q(db.from('coils').update({ ctype: name, changed_at: now }).eq('ctype', old.name));
        const sp: any[] = await q(db.from('coil_specs').select('*').eq('ctype', old.name));
        for (const x of sp) await q(db.from('coil_specs').update({ ctype: name, key: specKey(x.spec, x.kind, name) }).eq('key', x.key)); // v81: 지우지 않고 열쇠만 바꿈
        cs.forEach((c) => logs.push({ at: now, who: m.name, no: c.no, field: '코일종류', before: old.name, after: name }));
      }
      logs.push({ at: now, who: m.name, no: '(코일종류)', field: name, before: (old.name !== name ? old.name + ' / ' : '') + desc(old), after: desc(nv) });
    }
    if (logs.length) await q(db.from('coil_edits').insert(logs));
    return coTypes();
  },
  // v3: 선종(AIW·인버터·인롤…) 이름과 선종별 규격 목록. 이름을 바꾸면 그 선종 타래도 같이 바뀜 (지난 이력은 그대로)
  setKinds: async (m: Me, a: any) => {
    const s = await getSetting('coil.settings', {}), S = await coSet(), now = nowStr(), logs: any[] = [];
    const rows = (a.rows || []).map((r: any) => ({ old: String(r.old || '').trim(), name: String(r.name || '').trim().toUpperCase(), specs: String(r.specs || '').split(/[,，\s]+/).map((x: string) => specTxt(x)).filter(String) })).filter((r: any) => r.name);
    if (!rows.length) err('선종을 하나 이상 넣어 주세요.');
    const names = rows.map((r: any) => r.name); if (new Set(names).size !== names.length) err('같은 선종 이름이 두 번 있습니다.');
    const specsBy: any = {};
    for (const r of rows) {
      specsBy[r.name] = r.specs.map((x: string) => (/^\d+$/.test(x) ? x + '.0' : x));
      if (r.old && r.old !== r.name) {
        const cs: any[] = await q(db.from('coils').select('no').eq('kind', r.old));
        if (cs.length) await q(db.from('coils').update({ kind: r.name, changed_at: now }).eq('kind', r.old));
        const sp: any[] = await q(db.from('coil_specs').select('*').eq('kind', r.old));
        for (const x of sp) await q(db.from('coil_specs').update({ kind: r.name, key: specKey(x.spec, r.name, x.ctype) }).eq('key', x.key)); // v81: 지우지 않고 열쇠만 바꿈
        logs.push({ at: now, who: m.name, no: '(선종)', field: '이름', before: r.old, after: r.name + ' (타래 ' + cs.length + '개)' });
      }
    }
    const beforeTxt = (S.kinds || []).map((k: string) => k + ':' + ((S.specsBy || {})[k] || []).length).join(', '), afterTxt = names.map((k: string) => k + ':' + specsBy[k].length).join(', ');
    if (beforeTxt !== afterTxt) logs.push({ at: now, who: m.name, no: '(선종)', field: '선종·규격 목록', before: beforeTxt, after: afterTxt });
    // v81: 목록에서 뺀 규격은 지우지 않고 '쉼'으로, 다시 넣으면 쉼에서 뺌
    const off: any = Object.assign({}, S.specsOff || {});
    for (const r of rows) {
      const was = ((S.specsBy || {})[r.old || r.name] || []).map((x: string) => specTxt(x)), now2 = specsBy[r.name].map((x: string) => specTxt(x));
      const o2 = ((off[r.old || r.name] || []) as string[]).concat(was.filter((x: string) => now2.indexOf(x) < 0)).filter((x: string, i: number, a: string[]) => now2.indexOf(x) < 0 && a.indexOf(x) === i);
      if (r.old && r.old !== r.name) delete off[r.old];
      off[r.name] = o2;
    }
    s.kinds = names; s.specsBy = specsBy; s.specsOff = off; await putSetting('coil.settings', s);
    if (logs.length) await q(db.from('coil_edits').insert(logs));
    return { kinds: names, specsBy };
  },
  // v81 (2026-12-03): 일반 환선 규격별 부족 알림 — 규격 추가, 기준 무게(빈칸 = 공통 기준, 0 = 알림 없음), 쉼(비활성)/다시 사용. 지우는 것 없음
  specAlerts: async () => specAlertList(),
  setSpecAlerts: async (m: Me, a: any) => {
    const s = await getSetting('coil.settings', {}), S = await coSet(), now = nowStr(), logs: any[] = [];
    const by: any = JSON.parse(JSON.stringify(S.specsBy || {})), off: any = JSON.parse(JSON.stringify(S.specsOff || {})), P = await readSpecs();
    const kinds = (S.kinds || []).filter((k: string) => k !== '인롤');
    const sortS = (l: string[]) => l.sort((x, y) => (num(x) - num(y)) || (x < y ? -1 : 1));
    const fmt = (sp: string) => (/^\d+$/.test(sp) ? sp + '.0' : sp);
    const has = (l: string[], sp: string) => (l || []).some((x) => specTxt(x) === sp);
    for (const r of (a.rows || [])) {
      const kind = kinds.find((k: string) => k.toUpperCase() === String(r.kind || '').trim().toUpperCase()); if (!kind) err(String(r.kind || '') + ' 은(는) 없는 선종입니다.');
      const spec = specTxt(r.spec); if (!/^\d*\.?\d+$/.test(spec) || !(Number(spec) > 0) || Number(spec) > 20) err(kind + ' ' + (r.spec || '') + ': 규격은 0.45 처럼 숫자(mm)로 넣어 주세요.');
      const key = specKey(spec, kind, ''), label = kind + ' ' + spec + 'mm';
      by[kind] = by[kind] || []; off[kind] = off[kind] || [];
      const wasOn = has(by[kind], spec), wasOff = has(off[kind], spec), wantOff = !!r.off;
      if (!wasOn && !wasOff) logs.push({ at: now, who: m.name, no: '(규격 알림)', field: label, before: '(없음)', after: '새로 등록' });
      if (wantOff && wasOn) { by[kind] = by[kind].filter((x: string) => specTxt(x) !== spec); logs.push({ at: now, who: m.name, no: '(규격 알림)', field: label, before: '사용', after: '쉼' }); }
      if (!wantOff && (wasOff || !wasOn)) { if (wasOff) logs.push({ at: now, who: m.name, no: '(규격 알림)', field: label, before: '쉼', after: '다시 사용' }); }
      if (wantOff) { if (!has(off[kind], spec)) off[kind].push(spec); }
      else { off[kind] = off[kind].filter((x: string) => specTxt(x) !== spec); if (!has(by[kind], spec)) by[kind].push(fmt(spec)); }
      if (r.alert !== undefined) {
        const t = String(r.alert ?? '').trim(), v = t === '' ? null : num(t);
        if (v !== null && (!isFinite(v) || v < 0 || v > 5000)) err(label + ': 기준 무게는 0~5000 kg 숫자로 넣거나 비워 두세요.');
        const old = P[key] && isFinite(P[key].safety) ? P[key].safety : null;
        if (String(old ?? '') !== String(v ?? '')) {
          const ex: any = await q(db.from('coil_specs').select('key').eq('key', key).maybeSingle());
          if (ex) await q(db.from('coil_specs').update({ safety: v }).eq('key', key));
          else await q(db.from('coil_specs').insert({ key, spec, kind, ctype: '', safety: v }));
          const d = (x: any) => (x === null ? '공통 기준' : x === 0 ? '알림 없음' : x + 'kg');
          logs.push({ at: now, who: m.name, no: '(규격 알림)', field: label, before: d(old), after: d(v) });
        }
      }
    }
    Object.keys(by).forEach((k) => sortS(by[k])); Object.keys(off).forEach((k) => { sortS(off[k]); if (!off[k].length) delete off[k]; });
    s.specsBy = by; s.specsOff = off; await putSetting('coil.settings', s);
    if (logs.length) await q(db.from('coil_edits').insert(logs));
    return specAlertList();
  },
  // v4 (4-1): 보관위치(선반) 버튼 목록
  setLocs: async (m: Me, a: any) => {
    const list = String(a.text || '').split(/[,，\n]/).map((x) => x.trim()).filter(String);
    if (!list.length) err('선반을 하나 이상 넣어 주세요.');
    const s = await getSetting('coil.settings', {}), old = (s.locs || []).join(', ');
    s.locs = list; await putSetting('coil.settings', s);
    await q(db.from('coil_edits').insert({ at: nowStr(), who: m.name, no: '(설정)', field: '보관위치 목록', before: txt(old), after: txt(list.join(', ')) }));
    return { locs: list };
  },
  // v3: 부족 알림 메일 받는 사람 (쉼표로 여러 명) — 설정방에서도 같은 칸
  setMail: async (m: Me, a: any) => coilMailSet(m.name, a.mail),
  setBobbins: async (m: Me, a: any) => {
    const list = String(a.text || '').split(/[,，\n]/).map((x) => { const mm = x.trim().match(/^(.*?)[\s:=]*(\d+(?:\.\d+)?)\s*(?:kg)?$/i); return mm && Number(mm[2]) > 0 ? { name: mm[1].trim() || mm[2] + 'kg', kg: Number(mm[2]) } : null; }).filter(Boolean) as any[];
    const t = list.map((b) => b.name + ' ' + b.kg).join(', ');
    const s = await getSetting('coil.settings', {}), old = s.bobbinTxt || '';
    s.bobbinTxt = t; await putSetting('coil.settings', s);
    await q(db.from('coil_edits').insert({ at: nowStr(), who: m.name, no: '(설정)', field: '보빈 종류', before: txt(old), after: txt(t) }));
    return { bobbins: list, text: t };
  },
  tareMissing: async () => [],
  setTares: async () => ({ count: 0, nos: [] }),
  editLog: async () => {
    const r: any[] = await q(db.from('coil_edits').select('*').order('id', { ascending: false }).limit(60));
    return r.map((x) => [x.at, x.who, x.no, x.field, x.before, x.after]);
  },
};
// v9: 사람·권한·백업·로그아웃·알림 메일은 설정방(운영자 메뉴)으로 옮김
// v63: 부족 알림 메일은 코일(상황판) 관리자도 바꿀 수 있음 (경선 님 11-28)
const CO_OWNER_ONLY = ['setCoilAdmins', 'logoutAll', 'backupNow'];
// v98: 상황판 관리자(코일 관리자 아님)는 상황판 ⚙ 관리에 있는 것만 — 부족 알림(인롤 기준 setTypes는 알림 무게만)·메일·QR 라벨 뽑기
const BOARD_OK = ['specAlerts', 'setSpecAlerts', 'setTypes', 'setMail', 'blankList', 'reserveLabels', 'cancelBlanks'];
async function coAdmin(token: any, action: string, args: any) {
  const m = await me(token, 'co');
  if (!m.admin) {
    if (BOARD_OK.indexOf(action) < 0 || !(await isRoomAdmin(m, 'board'))) err('관리자만 쓸 수 있는 기능입니다.');
    if (action === 'setTypes') args = { rows: ((args && args.rows) || []).map((r: any) => ({ old: r.old, name: r.old, alert: r.alert, alertOnly: true })) };
  }
  if (CO_OWNER_ONLY.indexOf(action) >= 0 && !m.owner) err('이 기능은 운영자만, 대문 ⚙ 설정방에서 합니다.');
  const fn = CO_ADMIN[action]; if (!fn) err('앱이 옛날 화면입니다. 새로고침한 뒤 다시 해보세요. (' + action + ')');
  return fn(m, args || {});
}

// ═════════════════ ⚙ 설정방 (st) ═════════════════
const SITES = { worklog: 'https://s2badaro-tech.github.io/gwonseon-home/worklog/', coil: 'https://s2badaro-tech.github.io/gwonseon-home/coil/', home: 'https://s2badaro-tech.github.io/gwonseon-home/' };
// v85 (2026-12-01): 방별 관리자. 작업기록·코일은 예전처럼 people 표 칸(wl_admin·coil_admin), 그 밖의 방은 app_settings 'room.admins' { 방: [person id] }.
// v88: 새 방에 관리자가 필요하면 rooms.json 그 방 줄에 admin(하는 일 한 줄)을 넣으면 운영자방 '방별 관리자' 칸에 저절로 나옴 (ADMIN_ROOMS·ADMIN_NOTE는 rooms.ts). 운영자는 늘 모든 방 관리자.
async function roomAdmins(): Promise<any> { const v = await getSetting('room.admins', {}); return v && typeof v === 'object' ? v : {}; }
function admRooms(P: Person[], u: Person, ra: any) {
  const R = roles(P, u), a: string[] = [];
  for (const k of Object.keys(ADMIN_ROOMS)) {
    if (k === 'worklog' ? u.wl_admin : k === 'coil' ? R.coilAdmin && !R.owner : Array.isArray(ra[k]) && ra[k].indexOf(u.id) >= 0) a.push(k);
  }
  return a;
}
async function isRoomAdmin(m: Me, room: string) {
  if (m.owner) return true;
  if (room === 'worklog') return m.wlAdmin;
  if (room === 'coil') return m.coilAdmin;
  const a = (await roomAdmins())[room]; return Array.isArray(a) && a.indexOf(m.id) >= 0;
}
async function adminRoomList() { const n = await nameSet(); return Object.keys(ADMIN_ROOMS).map((k) => ({ k, name: n[k] || ADMIN_ROOMS[k], note: ADMIN_NOTE[k] || '' })); }
function stView(P: Person[], pz: any = {}, dn: any = {}, ra: any = {}) {
  return P.map((u) => { const R = roles(P, u); return { name: u.name, wl: u.wl_admin, coil: R.coilAdmin, sup: R.owner, adm: admRooms(P, u, ra), off: u.off, pause: !u.off && !!pz[u.id], temp: u.temp, reg: u.reg_at, last: u.last_seen, deny: Array.isArray(dn[u.id]) ? dn[u.id] : [] }; })
    .sort((a, b) => (Number(a.off) - Number(b.off)) || a.name.localeCompare(b.name, 'ko'));
}
async function stGetAll(token: any) {
  const m = await me(token, 'st');
  return { me: { name: m.name, mustChange: m.mustChange, token: m.token, sup: m.owner }, version: 'sb1', sites: SITES, tempPin: TEMP_PIN, users: m.owner ? stView(m.P, await pauses(), await denies(), await roomAdmins()) : [], adminRooms: await adminRoomList(), coilMail: m.owner ? String((await coSet()).mail || '') : '',
    editOwnOnly: (await getSetting('wl.editOwnOnly', false)) === true, backup: m.owner ? await backupInfo() : null, locks: await lockList(), lockRooms: await roomNames(), names: await nameSet(), nameDef: NAME_DEF };
}
// v78 (2026-11-29): 방 잠금 — 업데이트 중인 방은 운영자만 들어감. 화면(auth.js)이 들어갈 때 확인
// v81 (2026-11-30): 아직 내용 없는 자리용 방 '공사중1'~'공사중10' (wip1~wip10) — 잠금도 같이
// v88 (2026-12-05): LOCK_ROOMS·HOME_ROOMS는 rooms.json에서 (rooms.ts). 공사중 자리는 rooms.json '빈자리'
// v81: 사람마다 홈 화면에 보일 방 고르기 (최대 8개). app_settings 'gate.home' { person id: ['coil','worklog',...] }
const HOME_MAX = 8;
// v83 (2026-12-01): 홈 화면 이름·방 이름을 운영자가 직접 정함. app_settings 'gate.names' { title:'…', coil:'…', wip1:'…' } — 비운 칸은 기본 이름
const NAME_DEF: any = Object.assign({ title: '권선 작업실' }, LOCK_ROOMS);
async function nameSet(): Promise<any> { const v = await getSetting('gate.names', {}); const o: any = {}; if (v && typeof v === 'object') for (const k of Object.keys(NAME_DEF)) { const t = String(v[k] ?? '').trim(); if (t) o[k] = t; } return o; }
async function roomNames(): Promise<any> { const c = await nameSet(), o: any = {}; for (const k of Object.keys(LOCK_ROOMS)) o[k] = c[k] || LOCK_ROOMS[k]; return o; }
// v82: 사람마다 못 들어가는 방 (운영자 메뉴 명단에서 고름). app_settings 'gate.deny' { person id: ['coil','wip3',...] } — 기본은 모두 들어감, 운영자는 막지 않음
async function denies(): Promise<any> { const v = await getSetting('gate.deny', {}); return v && typeof v === 'object' ? v : {}; }
async function homeOf(id: number) { const v = await getSetting('gate.home', {}); const a = v && v[id]; return Array.isArray(a) ? a.filter((k: any) => HOME_ROOMS.indexOf(k) >= 0) : null; }
async function homeSet(token: any, list: any) {
  const m = await me(token, 'st');
  const a: string[] = []; for (const k of (Array.isArray(list) ? list : [])) if (HOME_ROOMS.indexOf(String(k)) >= 0 && a.indexOf(String(k)) < 0) a.push(String(k));
  if (!a.length) err('방을 한 개 이상 골라 주세요.');
  if (a.length > HOME_MAX) err('홈 화면에는 ' + HOME_MAX + '개까지 고를 수 있어요.');
  const v = (await getSetting('gate.home', {})) || {}; v[m.id] = a;
  await putSetting('gate.home', v);
  return { home: a };
}
async function lockList() { const v = await getSetting('gate.locks', {}); const o: any = {}; for (const k of Object.keys(LOCK_ROOMS)) o[k] = !!(v && v[k]); return o; }
async function gateLocks(token: any) {
  let sup = false, home: any = null;
  let deny: string[] = [];
  if (token) { try { const m = await me(token, 'st'); sup = !!m.owner; home = await homeOf(m.id); if (!sup) { const d = (await denies())[m.id]; if (Array.isArray(d)) deny = d; } } catch (e) { /* 출입증 없거나 끝남 = 운영자 아님 */ } }
  return { locks: await lockList(), sup, home, rooms: await roomNames(), deny, names: await nameSet() };
}
const ST_ACT: any = {
  setLock: async (m: Me, a: any) => {
    const room = String(a.room || ''); if (!LOCK_ROOMS[room]) err('없는 방입니다: ' + room);
    const v = await lockList(), old = v[room], on = !!a.on; v[room] = on;
    await putSetting('gate.locks', v);
    await stLog(m.name, '방 잠금', LOCK_ROOMS[room], old ? '잠금' : '열림', on ? '잠금' : '열림');
    return { locks: v, msg: on ? '🔒 ' + LOCK_ROOMS[room] + ' 방을 잠갔습니다. 운영자만 들어갑니다.' : '🔓 ' + LOCK_ROOMS[room] + ' 방을 열었습니다.' };
  },
  // v9: 각 방에서 옮겨 온 공통 기능 (운영자 메뉴)
  setEditOwnOnly: async (m: Me, a: any) => {
    const old = (await getSetting('wl.editOwnOnly', false)) === true, on = !!a.on;
    await putSetting('wl.editOwnOnly', on);
    await stLog(m.name, '작업기록 남의 기록 수정', '(작업기록)', old ? '관리자만' : '누구나', on ? '관리자만' : '누구나');
    return { editOwnOnly: on, msg: on ? '이제 남의 작업기록은 관리자만 고칩니다.' : '이제 누구나 작업기록을 고칠 수 있습니다.' };
  },
  backupNow: async (m: Me) => { const r = await backupNow(); await stLog(m.name, '지금 백업', '(전체)', '', r && r.info || ''); return { backup: await backupInfo(), msg: '💾 백업했습니다.' }; },
  logoutAll: async (m: Me) => {
    const th = await sha256hex(m.token);
    const cur: any = await q(db.from('sessions').select('*').eq('token_hash', th).maybeSingle());
    const all: any[] = await q(db.from('sessions').select('token_hash,person_id,created_ms'));
    // 이 휴대폰(지금 로그인할 때 같이 받은 세 방 출입증)만 남김
    const keep = (x: any) => cur && x.person_id === cur.person_id && Math.abs(Number(x.created_ms) - Number(cur.created_ms)) < 120000;
    const del = all.filter((x) => !keep(x)).map((x) => x.token_hash);
    for (let i = 0; i < del.length; i += 200) await q(db.from('sessions').delete().in('token_hash', del.slice(i, i + 200)));
    await stLog(m.name, '모든 휴대폰 로그아웃', '(전체)', del.length + '개', '0개');
    return { msg: '🔒 이 휴대폰만 빼고 ' + del.length + '개 출입증을 로그아웃했습니다.' };
  },
  setCoilMail: async (m: Me, a: any) => { const r = await coilMailSet(m.name, a.mail); return { coilMail: r.mail, msg: r.mail ? '코일 부족 알림 메일: ' + r.mail : '코일 부족 알림 메일을 껐습니다.' }; },
  addUser: async (m: Me, a: any) => {
    const name = String(a.name || '').trim().replace(/^[=+\-@']+/, '');
    if (!name) err('이름을 적어주세요.'); if (name.length > 20) err('이름이 너무 깁니다.');
    const old = findP(m.P, name);
    if (old) err(old.off ? name + " 님은 탈퇴한 사람입니다. 명단 아래 '탈퇴한 사람'에서 '다시 가입'을 눌러주세요." : name + ' 님은 이미 등록되어 있습니다.');
    const salt = uuid();
    await q(db.from('people').insert({ name, salt, pin_hash: await pinHash(salt, tempPin()), temp: true, reg_at: nowStr(), sort: m.P.length + 1 }));
    await stLog(m.name, '사람 등록', name, '', '팀원, 임시 PIN');
    return { msg: name + ' 님을 등록했습니다. 임시 PIN ' + TEMP_PIN + ' (처음 들어갈 때 바꾸게 됩니다)' };
  },
  resetPin: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    if (u.id === m.id) err("내 PIN은 위쪽 '내 PIN 바꾸기'에서 바꿔 주세요.");
    if (u.off) err("탈퇴한 사람입니다. 먼저 '다시 가입'을 눌러주세요.");
    await resetPinRow(u); await stLog(m.name, 'PIN 초기화', u.name, '', '임시 PIN');
    return { msg: u.name + ' 님 PIN을 ' + TEMP_PIN + '로 초기화했습니다. 휴대폰에서 다시 로그인하면 새 PIN을 정하게 됩니다.' };
  },
  // v82: 그 사람이 들어갈 수 있는 방 고르기 (못 들어가는 방 목록으로 저장)
  // v83: 홈 화면 이름·방 이름 바꾸기 (비우면 기본 이름)
  setNames: async (m: Me, a: any) => {
    const old = await nameSet(), v: any = {}, ch: string[] = [];
    for (const k of Object.keys(NAME_DEF)) {
      const t = String((a.names || {})[k] ?? '').replace(/[<>]/g, '').trim();
      if (t.length > 12) err((NAME_DEF[k]) + ' 이름은 12글자까지 쓸 수 있어요.');
      if (t && t !== NAME_DEF[k]) v[k] = t;
      if ((old[k] || NAME_DEF[k]) !== (v[k] || NAME_DEF[k])) ch.push((old[k] || NAME_DEF[k]) + '→' + (v[k] || NAME_DEF[k]));
    }
    await putSetting('gate.names', v);
    if (ch.length) await stLog(m.name, '이름 바꾸기', '홈 화면·방 이름', '', ch.join(', '));
    return { names: v, lockRooms: await roomNames(), msg: ch.length ? '이름을 바꿨습니다. 모든 휴대폰에 같이 보입니다.' : '바뀐 이름이 없습니다.' };
  },
  setRooms: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    const d: string[] = []; for (const k of (Array.isArray(a.deny) ? a.deny : [])) if (LOCK_ROOMS[String(k)] && d.indexOf(String(k)) < 0) d.push(String(k));
    const v = await denies(), old: string[] = Array.isArray(v[u.id]) ? v[u.id] : [];
    if (d.length) v[u.id] = d; else delete v[u.id];
    await putSetting('gate.deny', v);
    const nm = (L: string[]) => L.length ? L.map((k) => LOCK_ROOMS[k] || k).join(', ') : '없음';
    await stLog(m.name, '못 들어가는 방', u.name, nm(old), nm(d));
    return { msg: u.name + ' 님 들어갈 방을 바꿨습니다.' + (d.length ? ' (못 들어감: ' + nm(d) + ')' : ' (모든 방)') };
  },
  setPause: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    if (u.off) err('탈퇴한 사람입니다. 먼저 다시 가입시켜 주세요.');
    const pz = await pauses(), on = !!a.on;
    if (on) {
      if (u.id === m.id) err('나 자신은 중지할 수 없습니다.');
      if (roles(m.P, u).owner && m.P.filter((x) => roles(m.P, x).owner && !x.off && !pz[x.id] && x.id !== u.id).length < 1) err('운영자가 한 명은 있어야 합니다.');
      pz[u.id] = nowStr();
    } else delete pz[u.id];
    await putSetting('people.paused', pz);
    if (on) await q(db.from('sessions').delete().eq('person_id', u.id));
    await stLog(m.name, on ? '사용 중지' : '중지 풀기', u.name, on ? '사용' : '중지', on ? '중지' : '사용');
    return { msg: on ? '⏸ ' + u.name + ' 님 사용을 멈췄습니다. 휴대폰에서 바로 로그아웃되고, 풀면 원래 PIN으로 다시 들어갑니다.' : '▶ ' + u.name + ' 님이 다시 쓸 수 있습니다. PIN은 그대로입니다.' };
  },
  setOff: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    if (a.off) {
      if (u.id === m.id) err('나 자신은 탈퇴시킬 수 없습니다.');
      if (u.owner && m.P.filter((x) => x.owner && !x.off).length <= 1) err('운영자가 한 명은 있어야 합니다.');
      await q(db.from('people').update({ off: true, salt: '', pin_hash: '' }).eq('id', u.id));
      await q(db.from('sessions').delete().eq('person_id', u.id));
      const pz = await pauses(); if (pz[u.id]) { delete pz[u.id]; await putSetting('people.paused', pz); }
      await stLog(m.name, '탈퇴', u.name, '사용', '탈퇴');
      return { msg: '🚪 ' + u.name + ' 님을 탈퇴 처리했습니다. 그동안의 작업기록·코일 기록은 이름 그대로 남아 있습니다.' };
    }
    await q(db.from('people').update({ off: false }).eq('id', u.id));
    await resetPinRow(u); await stLog(m.name, '다시 가입', u.name, '탈퇴', '사용, 임시 PIN');
    return { msg: u.name + ' 님을 다시 가입시켰습니다. 임시 PIN ' + TEMP_PIN };
  },
  setWorklogAdmin: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    if (!a.on && u.wl_admin && m.P.filter((x) => x.wl_admin && !x.off).length <= 1) err('작업기록 관리자가 한 명은 있어야 합니다.');
    await q(db.from('people').update({ wl_admin: !!a.on }).eq('id', u.id));
    await stLog(m.name, '작업기록 관리자', u.name, u.wl_admin ? '관리자' : '팀원', a.on ? '관리자' : '팀원');
    return {};
  },
  setCoilAdmin: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    const cur = m.P.filter((x) => roles(m.P, x).coilAdmin).map((x) => x.name);
    const next = cur.filter((n) => normName(n) !== normName(u.name)); if (a.on) next.push(u.name);
    if (!next.length) err('코일 관리자가 한 명은 있어야 합니다.');
    for (const x of m.P) await q(db.from('people').update({ coil_admin: next.some((n) => normName(n) === normName(x.name)) }).eq('id', x.id));
    await stLog(m.name, '코일 관리자', u.name, cur.join(', '), next.join(', '));
    return { note: '코일 앱에 바로 반영됩니다.' };
  },
  // v85: 방별 관리자 한 번에 저장 { room, names:[...] } — 운영자는 늘 관리자라 목록에서 빠짐
  setRoomAdmins: async (m: Me, a: any) => {
    const room = String(a.room || ''); if (!ADMIN_ROOMS[room]) err('관리자를 둘 수 없는 방입니다: ' + room);
    const want: Person[] = []; for (const n of (Array.isArray(a.names) ? a.names : [])) { const u = findP(m.P, n); if (!u) err('명단에 없는 사람입니다: ' + n); if (!u.off && want.indexOf(u) < 0) want.push(u); }
    const ra = await roomAdmins(), before = m.P.filter((u) => !roles(m.P, u).owner && admRooms(m.P, u, ra).indexOf(room) >= 0).map((u) => u.name);
    if (room === 'worklog') {
      for (const x of m.P) { const on = want.indexOf(x) >= 0 || (x.owner && x.wl_admin); if (!!x.wl_admin !== on) await q(db.from('people').update({ wl_admin: on }).eq('id', x.id)); }
    } else if (room === 'coil') {
      for (const x of m.P) { const on = want.indexOf(x) >= 0; if (!!x.coil_admin !== on) await q(db.from('people').update({ coil_admin: on }).eq('id', x.id)); }
    } else { ra[room] = want.map((u) => u.id); await putSetting('room.admins', ra); }
    const after = want.map((u) => u.name);
    await stLog(m.name, ADMIN_ROOMS[room] + ' 관리자', '', before.join(', '), after.join(', '));
    return { msg: ADMIN_ROOMS[room] + ' 관리자를 저장했습니다.' + (after.length ? '' : ' (지금은 운영자만 관리)') };
  },
  setSuper: async (m: Me, a: any) => {
    const u = findP(m.P, a.name); if (!u) err('명단에 없는 사람입니다: ' + a.name);
    if (!a.on && u.id === m.id) err('나 자신은 운영자에서 뺄 수 없습니다.');
    if (a.on && u.off) err('탈퇴한 사람은 운영자로 정할 수 없습니다.');
    await q(db.from('people').update({ owner: !!a.on }).eq('id', u.id));
    await stLog(m.name, '운영자', u.name, u.owner ? 'Y' : '', a.on ? 'Y' : '');
    return {};
  },
};
async function stAct(token: any, action: string, a: any) {
  const m = await me(token, 'st');
  if (!m.owner) err('이 기능은 운영자만 할 수 있습니다.');
  if (m.mustChange) err('먼저 내 PIN을 바꿔 주세요.');
  const fn = ST_ACT[action]; if (!fn) err('없는 기능입니다: ' + action);
  const out = (await fn(m, a || {})) || {};
  out.users = stView(await people(), await pauses(), await denies(), await roomAdmins());
  return out;
}

// ═════════════════ 백업 · 이전 (구글 도우미와 비밀 열쇠로만) ═════════════════
async function sysCheck(key: any) { const k = await secret('gas_key'); if (!k || String(key) !== k) err('열쇠가 맞지 않습니다.'); }
async function allRows(table: string, order: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const r: any[] = await q(db.from(table).select('*').order(order).range(from, from + 999));
    out.push(...r); if (r.length < 1000) break;
  }
  return out;
}
// 백업용 표 (시트와 같은 제목줄)
async function dump() {
  const W = await wlExport();
  const coils = await allRows('coils', 'seq'), moves = await allRows('coil_moves', 'seq');
  const specs = await allRows('coil_specs', 'key'), types = await allRows('coil_types', 'sort'), cedits = await allRows('coil_edits', 'id');
  const P = await people(), slog = await allRows('settings_log', 'id'), plans = await allRows('job_plans', 'job'), stks = await allRows('stk_checks', 'id'), ereqs = await allRows('edit_reqs', 'id');
  const posts = await allRows('bbs_posts', 'id'), comments = await allRows('bbs_comments', 'id'), bedits = await allRows('bbs_edits', 'id'), sets = await allRows('app_settings', 'key');
  const J = (v: any) => (v === null || v === undefined ? '' : JSON.stringify(v));
  const N = (v: any) => (v === null || v === undefined ? '' : v);
  return [
    { file: W.motor.name, head: W.motor.head, rows: W.motor.rows },
    { file: W.coil.name, head: W.coil.head, rows: W.coil.rows },
    { file: '수정기록', head: W.edits.head, rows: W.edits.rows },
    { file: '사용자', head: ['이름', '작업기록 관리자', '운영자', '코일 관리자', '상태', '임시', '등록일', '마지막접속'], rows: P.map((u) => [u.name, u.wl_admin ? '관리자' : '팀원', u.owner ? 'Y' : '', u.coil_admin ? 'Y' : '', u.off ? '탈퇴' : '', u.temp ? 'Y' : '', u.reg_at, u.last_seen]) },
    { file: '설정방기록', head: ['일시', '누가', '무엇', '대상', '전', '후'], rows: slog.map((x) => [x.at, x.who, x.what, x.target, x.before, x.after]) },
    { file: '코일재고_코일목록', head: ['번호', '규격(mm)', '선종', '제조사', '공타래(kg)', '현재잔량(kg)', '보관위치', '상태', '등록일', '등록자', '최종변경', '메모', '코일종류'], rows: coils.map((c) => [c.no, c.spec, c.kind, c.maker, N(c.tare), N(c.rem), c.loc, c.status, c.reg_at, c.reg_by, c.changed_at, c.memo, c.ctype]) },
    { file: '코일재고_입출고이력', head: ['이력ID', '일시', '번호', '구분', '규격(mm)', '선종', '작업자', '작업대상', '입력방식', '저울총무게(kg)', '변동량(kg)', '변동전(kg)', '변동후(kg)', '기록자', '메모', '요청ID', 'kW', '수정내역'], rows: moves.map((r) => [r.id, r.at, r.no, r.type, r.spec, r.kind, r.worker, r.target, r.mode, N(r.gross), N(r.delta), N(r.before), N(r.after), r.by, r.memo, r.req_id, r.kw, r.edits && r.edits.length ? JSON.stringify(r.edits) : '']) },
    { file: '코일재고_작업별조합', head: ['작업번호', '원래', '실제', '단면적%', '선종', '기록자', '일시'], rows: plans.map((x) => [x.job, x.orig, x.actual, N(x.ratio), x.kind, x.by, x.at]) },
    { file: '코일재고_수정요청', head: ['일시', '요청자', '기록ID', '번호', '내용', '처리', '처리자', '처리일시', '메모'], rows: ereqs.map((x) => [x.at, x.who, x.move_id, x.no, x.msg, x.state, x.done_by, x.done_at, x.done_note]) },
    { file: '코일재고_재고조사확인', head: ['월', '번호', '일시', '확인자'], rows: stks.map((x) => [x.month, x.no, x.at, x.by]) },
    { file: '코일재고_규격기준', head: ['규격(mm)', '선종', '안전재고(kg)', '발주상태', '발주일', '발주메모', '코일종류'], rows: specs.map((s) => [s.spec, s.kind, N(s.safety), s.order_state, s.order_at, s.order_memo, s.ctype]) },
    { file: '코일재고_코일종류', head: ['코일종류', '빈 보빈(kg)', '부족 알림(kg)', '메모'], rows: types.map((t) => [t.name, N(t.tare), t.alert === null ? '알림 없음' : t.alert, t.memo]) },
    { file: '코일재고_수정기록', head: ['일시', '수정자', '번호', '칸', '전', '후'], rows: cedits.map((x) => [x.at, x.who, x.no, x.field, x.before, x.after]) },
    // v100 (2026-12-23 경선 님): 소통라운지와 앱 설정도 백업. 비밀값(app_secrets)은 넣지 않음. backup.last(백업 결과 자체)는 뺌
    { file: '소통라운지_글', head: ['글번호', '일시', '글쓴이', '제목', '내용', '사진', '공지', '고친일시', '고친사람'], rows: posts.map((x) => [x.id, x.at, x.author, x.title, x.body, x.photo, x.pinned ? 'Y' : '', x.edited_at, x.editor]) },
    { file: '소통라운지_댓글', head: ['댓글번호', '글번호', '일시', '글쓴이', '내용', '고친일시', '고친사람'], rows: comments.map((x) => [x.id, x.post_id, x.at, x.author, x.body, x.edited_at, x.editor]) },
    { file: '소통라운지_수정기록', head: ['일시', '누가', '무엇', '글번호', '대상번호', '전', '후'], rows: bedits.map((x) => [x.at, x.who, x.what, x.post_id, x.target_id, J(x.old), J(x.new)]) },
    { file: '앱설정', head: ['설정이름', '값(JSON)', '바뀐때'], rows: sets.filter((x) => x.key !== 'backup.last').map((x) => [x.key, J(x.value), x.updated_at]) },
  ];
}
async function backupInfo() {
  const b = await getSetting('backup.last', {});
  return { last: b.info || '', url: b.url || '', list: b.list || [], count: (b.list || []).length };
}
async function backupNow() {
  const r = await google('backupNow', {}); // 구글 도우미가 dump를 받아 드라이브 '백업' 폴더에 씀
  await putSetting('backup.last', r);
  return { info: r.info, url: r.url };
}
// 시트 → Supabase 한꺼번에 옮기기 (구글 도우미가 시트를 읽어 보냄). 같은 내용을 두 번 보내도 덮어쓰기라 안전
async function importData(part: string, rows: any[], opts: any) {
  opts = opts || {};
  const chunk = async (table: string, list: any[], onConflict: string) => {
    for (let i = 0; i < list.length; i += 500) await q(db.from(table).upsert(list.slice(i, i + 500), { onConflict }));
  };
  if (opts.wipe) { // 처음 옮길 때만: 그 표를 비우고 다시 (시트 원본은 그대로)
    const del: any = { work_records: 'record_id', work_edits: 'id', settings_log: 'id', coils: 'no', coil_moves: 'id', coil_specs: 'key', coil_types: 'name', coil_edits: 'id', diag_log: 'id' };
    if (del[part]) await q(db.from(part).delete().not(del[part], 'is', null));
  }
  if (part === 'people') {
    // name_key는 자동 계산 칸이라 upsert 기준으로 못 씀 → 이름으로 찾아 고치거나 새로 넣음
    const P = await people();
    for (const r of rows) { const u = findP(P, r.name); if (u) await q(db.from('people').update(r).eq('id', u.id)); else await q(db.from('people').insert(r)); }
  }
  else if (part === 'sessions_by_name') {
    const P = await people(), now = Date.now(), list: any[] = [];
    rows.forEach((r: any) => { const u = findP(P, r.name); if (u && r.token_hash) list.push({ token_hash: r.token_hash, person_id: u.id, created_ms: now, last_ms: now }); });
    if (opts.wipe) await q(db.from('sessions').delete().not('token_hash', 'is', null));
    await chunk('sessions', list, 'token_hash');
  }
  else if (part === 'work_records') await chunk('work_records', rows, 'record_id');
  else if (part === 'coils') await chunk('coils', rows, 'no');
  else if (part === 'coil_moves') await chunk('coil_moves', rows, 'id');
  else if (part === 'coil_specs') await chunk('coil_specs', rows, 'key');
  else if (part === 'coil_types') await chunk('coil_types', rows, 'name');
  else if (['work_edits', 'settings_log', 'coil_edits', 'diag_log'].indexOf(part) >= 0) { for (let i = 0; i < rows.length; i += 500) await q(db.from(part).insert(rows.slice(i, i + 500))); }
  else if (part === 'settings') { for (const k of Object.keys(rows as any)) await putSetting(k, (rows as any)[k]); }
  else err('모르는 표: ' + part);
  await q(db.from('migration_log').insert({ what: 'import ' + part, info: { rows: Array.isArray(rows) ? rows.length : Object.keys(rows || {}).length, wipe: !!opts.wipe } }));
  return { part, rows: Array.isArray(rows) ? rows.length : 0 };
}
// 이전 확인: 표마다 줄 수 + 규격별 재고 합계 + 타래마다 이력 합 = 잔량인지
async function verify() {
  const cnt = async (t: string) => { const { count } = await db.from(t).select('*', { count: 'exact', head: true }); return count || 0; };
  const tables = ['people', 'work_records', 'work_edits', 'settings_log', 'coils', 'coil_moves', 'coil_specs', 'coil_types', 'coil_edits', 'diag_log'];
  const counts: any = {}; for (const t of tables) counts[t] = await cnt(t);
  const stock = (await stockCalc()).map((g) => ({ key: specKey(g.spec, g.kind, g.type), total: g.total, count: g.count }));
  const chk: any[] = await q(db.rpc('coil_check'));
  const bad = chk.filter((c) => Math.abs(Number(c.rem) - Number(c.sum_delta)) > 0.011 || (c.last_after !== null && Math.abs(Number(c.rem) - Number(c.last_after)) > 0.011));
  return { counts, stock, coilsChecked: chk.length, mismatch: bad.slice(0, 50), mismatchCount: bad.length };
}

// ═════════════════ 시험 입력 (실사용 부하 시험, 2026-11-30 ~ 12-04) ═════════════════
// 깃허브 예약 작업이 한 시간마다 사람마다 한 번 부름. 진짜 화면이 쓰는 함수(saveRecord·saveMove·addCoil)를 그대로 거침.
// 시험 데이터 표시: 작업번호·기록ID는 'TEST-'로 시작, 코일은 선종 'TEST' 번호 'TEST-9001'부터 (C- 번호를 안 먹음). 사진 없음, 부족 알림 메일 없음.
// 열쇠는 app_secrets 'test_key' (깃허브 Secrets에만). app_settings 'test.feed' = {on, until} 로 언제든 끔.
const TEST_KIND = 'TEST';
function isTestNo(s: any) { return /^TEST-/i.test(String(s || '').trim()); }
const TEST_INROLL = [{ spec: '4.5', type: '인롤 4.5 환선', unit: 30 }, { spec: '3.5×7', type: '인롤 3.5×7 평각선', unit: 50 }];
const TEST_SPECS = ['0.4', '0.5', '0.6', '0.7', '0.75', '0.8', '0.85', '0.9', '1.0', '1.1', '1.2', '1.3'];
function pick<T>(a: T[]): T { return a[Math.floor(Math.random() * a.length)]; }
function rnd(a: number, b: number) { return a + Math.random() * (b - a); }
function wpick(list: [any, number][]) { let t = 0; list.forEach((x) => { t += x[1]; }); let r = Math.random() * t; for (const x of list) { r -= x[1]; if (r <= 0) return x[0]; } return list[0][0]; }
function testMotor(no: string) {
  const kw = pick([0.75, 1.5, 2.2, 3.7, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200]);
  const poles = wpick([['2', 2], ['4', 6], ['6', 2], ['8', 1]]), P = Number(poles);
  const slots = String(P * 3 * pick(P <= 4 ? [2, 3, 4] : [2, 3]));
  const full = Math.round(Number(slots) / P), two = Math.random() < 0.8;
  const wk = kw >= 55 && Math.random() < 0.1 ? '인롤' : wpick([['AIW', 8], ['인버터', 2]]); // 큰 모터 일부는 인롤
  const wire = wk === '인롤' ? pick(TEST_INROLL).spec : pick(['0.7', '0.75', '0.8', '0.85', '0.9', '1.0', '1.1', '1.2', '1.3']);
  const strands = wk === '인롤' ? '' : String(Math.max(1, Math.round(rnd(1, 3) + kw / 25)));
  const conn = wpick([['1Y', 2], ['2Y', 2], ['1Δ', 3], ['2Δ', 2], ['1Y-Δ', 2], ['2Y-Δ', 1]]);
  return { ledgerNo: no, customer: wpick([['포스코', 8], ['현대제철', 1], ['동국제강', 1]]), maker: pick(['현대', '효성', 'LS', 'WEG', 'ABB', '']),
    target: wpick([['고정자', 9], ['회전자', 1]]), kw: String(kw), poles, volt: wpick([['440', 7], ['380', 2], ['220', 1]]), hz: '60', slots,
    windType: two ? '2층 중첩권' : pick(['단층 중첩권', '단층 동심권']), wireKind: wk, wire, strands,
    turns: String(Math.round(rnd(4, 40))), series: '1', pitch: '1-' + (two ? full : full + 1), conn, leads: /Y-Δ/.test(conn) ? '6' : '3',
    coilKg: String(Math.round(Math.max(0.3, kw * rnd(0.25, 0.45)) * 10) / 10), memo: '시험용(TEST)' };
}
function testBrake(no: string) {
  const size = wpick([['단일 코일형', 5], ['다극코일형', 3], ['기타', 1]]);
  const v: any = { ledgerNo: no, maker: pick(['미쓰비시', '오구라', '신코', '']), model: 'TB-' + Math.round(rnd(10, 99)), kw: String(pick([0.4, 0.75, 1.5, 2.2, 3.7, 5.5, 7.5])), size,
    coilVolt: pick(['24', '90', '110', '220']), acdc: pick(['DC', 'DC', 'AC']), hz: '60', turns: String(Math.round(rnd(300, 4000))),
    wire: pick(['0.4', '0.5', '0.6', '0.7']), ohm: String(Math.round(rnd(5, 400) * 10) / 10), coilG: String(Math.round(rnd(150, 3000))), memo: '시험용(TEST)' };
  if (size === '단일 코일형') { v.ringID = String(Math.round(rnd(40, 120))); v.ringOD = String(Number(v.ringID) + Math.round(rnd(20, 60))); v.ringH = String(Math.round(rnd(15, 50))); }
  else if (size === '다극코일형') { v.coilPoles = pick(['2', '4', '6', '8']); v.mpID = String(Math.round(rnd(30, 100))); v.mpOD = String(Number(v.mpID) + Math.round(rnd(30, 80))); v.mpH = String(Math.round(rnd(20, 60))); }
  else v.bobbin = Math.round(rnd(40, 90)) + ', ' + Math.round(rnd(90, 150)) + ', ' + Math.round(rnd(20, 50));
  return v;
}
async function testCheck(key: any) {
  const k = await secret('test_key'); if (!k || String(key) !== k) err('열쇠가 맞지 않습니다.');
  const f = await getSetting('test.feed', {});
  if (f.on !== true) err('시험 입력이 꺼져 있습니다.');
  if (f.until && nowStr() > String(f.until)) err('시험 기간이 끝났습니다 (' + f.until + ').');
}
async function testToken(u: Person) {
  const token = randHex(32), now = Date.now();
  await q(db.from('sessions').insert({ token_hash: await sha256hex(token), person_id: u.id, created_ms: now, last_ms: now }));
  return token;
}
async function testNextNo() {
  const r: any[] = await q(db.from('coils').select('no').ilike('no', 'TEST-%'));
  let max = 9000; r.forEach((x) => { const mm = String(x.no).match(/(\d+)$/); if (mm) max = Math.max(max, Number(mm[1])); });
  return 'TEST-' + (max + 1);
}
async function testStock(spec: string, ctype?: string) {
  const r: any[] = await q(db.from('coils').select('no,rem,status').eq('kind', TEST_KIND).eq('spec', spec).eq('ctype', ctype || TYPE_DEF).neq('status', ST_VOID).gt('rem', 0.2).order('rem').limit(50));
  return r.filter((c) => Number(c.rem) > 0.2);
}
async function testFeed(key: any, who: any, nRec: any, nUse: any, reads: any) {
  await testCheck(key);
  const P = await people(), on = P.filter((x) => !x.off), u = /^\d+$/.test(String(who)) ? on[Number(who) - 1] : findP(P, who); // 숫자 = 명단 순서 (공개 저장소에 이름 안 씀)
  if (!u || u.off) err('명단에 없는 사람: ' + who);
  const adm = P.find((x) => x.owner && !x.off) || u;
  const token = await testToken(u), aTok = adm.id === u.id ? token : await testToken(adm);
  const ms: any = {}, errs: string[] = [], recs: string[] = [], uses: string[] = [], added: string[] = [];
  const time = async (name: string, f: () => Promise<any>) => { const t = Date.now(); try { return await f(); } catch (e) { errs.push(name + ': ' + String((e as any)?.message ?? e).slice(0, 120)); return null; } finally { (ms[name] = ms[name] || []).push(Date.now() - t); } };
  try {
    if (reads !== false && u.id === on[0].id) await time('test.orders', async () => { const r = await testOrders(adm.name, false, 0); added.push(...r.recv); errs.push(...r.notes); });
    // 휴대폰이 앱을 열 때 부르는 것들 (속도 재기) — 한 시간에 한 번만 (데이터 나가는 양 줄이기)
    if (reads !== false) {
    await time('wl.getConfig', () => API.wl.getConfig(token));
    await time('wl.recentRecords', () => API.wl.recentRecords(token, 30));
    await time('co.getInit', () => API.co.getInit(token));
    await time('co.getJobs', () => API.co.getJobs(token));
    }
    const n1 = Math.min(Math.max(parseInt(nRec, 10) || 2, 0), 10), n2 = Math.min(Math.max(parseInt(nUse, 10) || 2, 0), 10);
    const k = kst(), stamp = k.slice(5, 7) + k.slice(8, 10) + k.slice(11, 13);
    const jobs: any[] = [];
    for (let i = 0; i < n1; i++) {
      const motor = Math.random() < 0.6, no = 'TEST-' + (motor ? 'M' : 'B') + stamp + k.slice(14, 16) + '-' + u.id + '-' + (i + 1);
      const values = motor ? testMotor(no) : testBrake(no), rid = 'TEST-R' + Date.now() + Math.floor(Math.random() * 1000);
      const r = await time('wl.saveRecord', () => API.wl.saveRecord({ kind: motor ? 'motor' : 'coil', id: rid, qid: 'TEST-Q' + uuid(), values, ts: Date.now() }, token));
      if (r) { recs.push(no); jobs.push({ no, motor, v: values }); }
    }
    for (let i = 0; i < n2; i++) {
      const j = jobs[i % Math.max(1, jobs.length)]; if (!j) break;
      const inr = TEST_INROLL.find((t) => j.v.wireKind === '인롤' && t.spec === j.v.wire);
      const spec = inr ? inr.spec : specTxt(TEST_SPECS.map(specTxt).indexOf(specTxt(j.v.wire)) >= 0 ? j.v.wire : pick(TEST_SPECS));
      const kg = Math.round((inr ? rnd(15, 60) : j.motor ? rnd(1, 12) : rnd(0.2, 2)) * 10) / 10;
      let L = await testStock(spec, inr ? inr.type : TYPE_DEF);
      if (!L.length) { errs.push('재고 없음(발주 기다림): ' + spec + 'mm TEST'); continue; }
      let done = false;
      for (let tr = 0; tr < 3 && !done; tr++) {
        const c = L[(Number(u.id) + tr) % Math.max(1, Math.min(L.length, 8))]; if (!c) break; // 남은 양 적은 타래 8개 중 사람마다 다른 것 (11-29: 8명이 같은 타래만 골라 충돌만 쌓여서)
        const use = Math.min(kg, Number(c.rem));
        const r = await time('co.saveMove', () => API.co.saveMove(token, { type: '출고', no: c.no, value: use, mode: 'net', target: j.no + ' ' + (j.v.customer || j.v.maker || ''), worker: u.name, kw: j.v.kw, reqId: 'TEST-U' + uuid(), ts: Date.now() }));
        if (r) { uses.push(c.no + ' ' + use + 'kg'); done = true; } else L = await testStock(spec, inr ? inr.type : TYPE_DEF);
      }
    }
  } finally {
    await db.from('sessions').delete().eq('token_hash', await sha256hex(token));
    if (aTok !== token) await db.from('sessions').delete().eq('token_hash', await sha256hex(aTok));
  }
  const sum: any = {}; Object.keys(ms).forEach((k) => { const a = ms[k]; sum[k] = { n: a.length, avg: Math.round(a.reduce((t: number, x: number) => t + x, 0) / a.length), max: Math.max(...a) }; });
  const out = { at: nowStr(), who: u.name, recs, uses, added, ms: sum, errs };
  await db.from('migration_log').insert({ what: 'test feed', info: out });
  return Object.assign({}, out, { who: undefined }); // 깃허브 기록(공개)에 이름이 안 나가게
}

// 지난 기록 한꺼번에 (1회용): from~to 날짜(일요일 빼고)에 모터·전자브레이크 기록과 코일 사용을 시간순으로 만듦. 이미 했으면 거절
async function testBackfill(key: any, from: any, to: any, nMotor: any, nBrake: any) {
  await testCheck(key);
  const { count } = await db.from('work_records').select('*', { count: 'exact', head: true }).eq('ledger_no', 'TEST-M0001');
  if (count) err('이미 넣었습니다.');
  const days: string[] = [];
  for (let t = Date.parse(String(from) + 'T00:00:00Z'); t <= Date.parse(String(to) + 'T00:00:00Z'); t += DAY) { const d = new Date(t); if (d.getUTCDay() !== 0) days.push(d.toISOString().slice(0, 10)); }
  const P = (await people()).filter((u) => !u.off), adm = P.find((x) => x.owner) || P[0];
  const ev: any[] = [];
  const nm = Math.min(parseInt(nMotor, 10) || 0, 3000), nb = Math.min(parseInt(nBrake, 10) || 0, 3000);
  for (let i = 0; i < nm + nb; i++) { const mins = 7 * 60 + Math.floor(Math.random() * 11 * 60); ev.push({ motor: i < nm, at: pick(days) + ' ' + ('0' + Math.floor(mins / 60)).slice(-2) + ':' + ('0' + mins % 60).slice(-2), who: pick(P).name }); }
  ev.sort((a, b) => (a.at < b.at ? -1 : 1));
  const addMin = (at: string, m: number) => { const t = Date.parse(at.replace(' ', 'T') + ':00Z') + m * 60000; const k = new Date(t).toISOString(); return k.slice(0, 10) + ' ' + k.slice(11, 16); };
  let nextN = Number((await testNextNo()).slice(5)), mv = 0, cm = 0, cb = 0;
  const recs: any[] = [], coils: any = {}, pool: any = {}, moves: any[] = [];
  const mid = () => 'TEST-L' + ('00000' + (++mv)).slice(-6);
  ev.forEach((e, i) => {
    const no = 'TEST-' + (e.motor ? 'M' + ('000' + (++cm)).slice(-4) : 'B' + ('000' + (++cb)).slice(-4));
    const v: any = e.motor ? testMotor(no) : testBrake(no);
    recs.push({ record_id: 'TEST-R' + ('00000' + (i + 1)).slice(-5), kind: e.motor ? 'motor' : 'coil', recorded_at: e.at, author: e.who, ledger_no: no, vals: v, photo: '' });
    const spec = specTxt(TEST_SPECS.map(specTxt).indexOf(specTxt(v.wire)) >= 0 ? v.wire : pick(TEST_SPECS));
    const at = addMin(e.at, 5 + Math.floor(Math.random() * 40));
    const L = pool[spec] = pool[spec] || [];
    let tot = L.reduce((t: number, c: any) => t + c.rem, 0);
    while (tot < 80) {
      const c = { no: 'TEST-' + (++nextN), spec, kind: TEST_KIND, maker: '', tare: 1, rem: 25, loc: pick(['1번 선반', '2번 선반', '3번 선반']), status: ST_USE, reg_at: addMin(at, -2), reg_by: adm.name, changed_at: addMin(at, -2), memo: '시험용(TEST)', ctype: TYPE_DEF };
      coils[c.no] = c; L.push(c); tot += 25;
      moves.push({ id: mid(), at: c.reg_at, no: c.no, type: '신규등록', spec, kind: TEST_KIND, worker: adm.name, target: '', mode: '라벨 순수무게', gross: null, delta: 25, before: 0, after: 25, by: adm.name, memo: '시험용(TEST)', req_id: '', kw: '', cancel_of: '' });
    }
    const kg = Math.round((e.motor ? rnd(1, 12) : rnd(0.2, 2)) * 10) / 10;
    const c = L.find((x: any) => x.rem >= kg) || L[L.length - 1];
    const use = r2(Math.min(kg, c.rem)), before = c.rem; c.rem = r2(c.rem - use); c.changed_at = at;
    if (c.rem <= 0.2) { c.status = ST_EMPTY; L.splice(L.indexOf(c), 1); }
    moves.push({ id: mid(), at, no: c.no, type: '출고', spec, kind: TEST_KIND, worker: e.who, target: no + ' ' + (v.customer || v.maker || ''), mode: '무게 직접', gross: null, delta: -use, before, after: c.rem, by: e.who, memo: '', req_id: '', kw: v.kw || '', cancel_of: '' });
  });
  moves.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  const C = Object.keys(coils).map((k) => coils[k]);
  for (let i = 0; i < recs.length; i += 500) await q(db.from('work_records').insert(recs.slice(i, i + 500)));
  for (let i = 0; i < C.length; i += 500) await q(db.from('coils').insert(C.slice(i, i + 500)));
  for (let i = 0; i < moves.length; i += 500) await q(db.from('coil_moves').insert(moves.slice(i, i + 500)));
  const out = { at: nowStr(), days: days.length, records: recs.length, motor: cm, brake: cb, coils: C.length, moves: moves.length, used: r2(moves.filter((m) => m.type === '출고').reduce((t, m) => t - m.delta, 0)), first: recs[0] && recs[0].recorded_at, last: recs.length ? recs[recs.length - 1].recorded_at : '' };
  await db.from('migration_log').insert({ what: 'test backfill', info: out });
  return out;
}

// 시험 자동 발주·입고 (경선 님 11-29): 시험 코일이 모자라면 [발주완료] 표시 → 정한 시간(기본 24시간) 뒤 시험 코일 입고 → 계속 반복. 메일 없음.
// 발주 시점 = 재고가 '하루 쓰는 양 × 1.2' 밑 (또는 알림 기준 50kg 밑). 발주량 = 하루 쓰는 양 × 1.5 (25kg 타래로 올림, 최소 4개).
async function testOrders(admName: string, force: boolean, forceKg: number, only?: string) {
  const f = await getSetting('test.feed', {}), lagH = isFinite(Number(f.orderLagH)) ? Number(f.orderLagH) : 24;
  // 묶음 = 규격 + 코일 종류 (일반 환선은 25kg 타래, 인롤은 1대 무게)
  const G: any = {};
  TEST_SPECS.forEach((sp) => { G[specTxt(sp) + '|' + TYPE_DEF] = { spec: specTxt(sp), ctype: TYPE_DEF, unit: 25, alert: 50, st: 0, u: 0 }; });
  TEST_INROLL.forEach((t) => { G[t.spec + '|' + t.type] = { spec: t.spec, ctype: t.type, unit: t.unit, alert: t.unit * 2, st: 0, u: 0 }; });
  const gk = (spec: string, ct: string) => spec + '|' + (ct || TYPE_DEF);
  const live: any[] = await q(db.from('coils').select('spec,rem,ctype').eq('kind', TEST_KIND).neq('status', ST_VOID).gt('rem', 0.2).limit(20000));
  live.forEach((c) => { const g = G[gk(c.spec, c.ctype)]; if (g) g.st += Number(c.rem); });
  const since = kst(Date.now() - DAY); const sinceS = since.slice(0, 10) + ' ' + since.slice(11, 16);
  const ctOf: any = {}; TEST_INROLL.forEach((t) => { ctOf[t.spec] = t.type; });
  for (let from = 0; ; from += 1000) {
    const r: any[] = await q(db.from('coil_moves').select('spec,delta').eq('kind', TEST_KIND).eq('type', '출고').gte('at', sinceS).range(from, from + 999));
    r.forEach((x) => { const g = G[gk(x.spec, ctOf[x.spec])]; if (g) g.u -= Number(x.delta); }); if (r.length < 1000) break;
  }
  const specs: any[] = await q(db.from('coil_specs').select('*').like('key', '%|' + TEST_KIND + '%'));
  const P: any = {}; specs.forEach((x) => { P[x.key] = x; });
  const recv: string[] = [], notes: string[] = [], now = Date.now(), done: any[] = [];
  const coils: any[] = [], moves: any[] = []; let nextN = Number((await testNextNo()).slice(5));
  for (const k of Object.keys(G)) {
    const g = G[k], o = P[specKey(g.spec, TEST_KIND, g.ctype)];
    if (only === 'inroll' && g.ctype === TYPE_DEF) continue;
    const ordered = o && o.order_state, age = ordered ? (now - Date.parse(String(o.order_at).replace(' ', 'T') + ':00+09:00')) / 3600000 : 0;
    if (force || (ordered && age >= lagH)) {
      const want = force ? (g.ctype === TYPE_DEF ? forceKg : forceKg / 5) : Number((String(o.order_memo).match(/(\d+)kg/) || [])[1]) || 100;
      const n = Math.max(4, Math.ceil(want / g.unit)), at = nowStr();
      for (let i = 0; i < n; i++) {
        const no = 'TEST-' + (++nextN);
        coils.push({ no, spec: g.spec, kind: TEST_KIND, maker: '', tare: g.ctype === TYPE_DEF ? 1 : 0, rem: g.unit, loc: pick(['1번 선반', '2번 선반', '3번 선반']), status: ST_USE, reg_at: at, reg_by: admName, changed_at: at, memo: '시험용(TEST) 자동 입고', ctype: g.ctype });
        moves.push({ id: 'TEST-L' + Date.now().toString(36) + nextN, at, no, type: '신규등록', spec: g.spec, kind: TEST_KIND, worker: admName, target: '', mode: '라벨 순수무게', gross: null, delta: g.unit, before: 0, after: g.unit, by: admName, memo: '시험 자동 입고', req_id: '', kw: '', cancel_of: '' });
      }
      recv.push(g.spec + (g.ctype === TYPE_DEF ? 'mm ' + n + '타래' : ' ' + g.ctype + ' ' + n + '대')); done.push(g); continue;
    }
    if (!ordered && (g.st < g.alert || g.st < g.u * 1.2)) {
      const kg = Math.max(g.unit * 4, Math.ceil(g.u * 1.5 / g.unit) * g.unit);
      await setOrderRow(g.spec, g.ctype, '시험 자동 발주 ' + kg + 'kg (' + admName + ')');
      notes.push('자동 발주 ' + g.spec + ' ' + (g.ctype === TYPE_DEF ? '' : g.ctype + ' ') + kg + 'kg');
    }
  }
  for (let i = 0; i < coils.length; i += 500) await q(db.from('coils').insert(coils.slice(i, i + 500)));
  for (let i = 0; i < moves.length; i += 500) await q(db.from('coil_moves').insert(moves.slice(i, i + 500)));
  for (const g of done) await clearOrder(g.spec, TEST_KIND, g.ctype);
  return { recv, notes };
}
async function setOrderRow(spec: string, ctype: string, memo: string) {
  const k = specKey(spec, TEST_KIND, ctype), v = { order_state: '발주완료', order_at: nowStr(), order_memo: memo };
  const ex: any = await q(db.from('coil_specs').select('key').eq('key', k).maybeSingle());
  if (ex) await q(db.from('coil_specs').update(v).eq('key', k)); else await q(db.from('coil_specs').insert(Object.assign({ key: k, spec, kind: TEST_KIND, ctype: ctype && ctype !== TYPE_DEF ? ctype : '' }, v)));
}
// 시험 데이터 건수 (지우기 전에 보여 줄 것)
async function testCount(key: any) {
  const k = await secret('test_key'); if (!k || String(key) !== k) err('열쇠가 맞지 않습니다.');
  const c = async (t: string, col: string) => { const { count } = await db.from(t).select('*', { count: 'exact', head: true }).ilike(col, 'TEST-%'); return count || 0; };
  return { work_records: await c('work_records', 'record_id'), coils: await c('coils', 'no'), coil_moves: await c('coil_moves', 'no'), job_plans: await c('job_plans', 'job') };
}


// ═════════════════ v84 (2026-12-01): 게시판 (직장 공통) ═════════════════
// 글 목록(공지 고정 먼저, 그다음 최신순)·글쓰기(제목·내용·사진 1장)·댓글·공지 고정.
// 영구 보존: 글·댓글을 지우는 기능은 없음. 고치면 bbs_edits에 고치기 전·후가 남음. 표는 bbs_posts·bbs_comments·bbs_edits (게시판_표만들기 SQL).
// 고치기 = 쓴 사람 또는 운영자. 공지 고정 = 게시판 관리자(v85, 운영자방 '방별 관리자') + 운영자.
const BB_TITLE = 60, BB_BODY = 3000, BB_COMM = 1000, BB_PAGE = 30;
function bbTxt(v: any, max: number, what: string, need = true) {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').trim();
  if (need && !s) err(what + '을(를) 적어 주세요.');
  if (s.length > max) err(what + '은(는) ' + max + '자까지 적을 수 있어요. (지금 ' + s.length + '자)');
  return s;
}
async function bbCanPin(m: Me) { return isRoomAdmin(m, 'bbs'); } // v85: 게시판 관리자(운영자방 '방별 관리자')
async function bbMe(token: any) {
  const m = await me(token, 'st');
  if (!m.owner) { const d = (await denies())[m.id]; if (Array.isArray(d) && d.indexOf('bbs') >= 0) err('🚫 게시판은 들어갈 수 없어요. 필요하면 운영자에게 말해 주세요.'); }
  return m;
}
async function bbPost(id: any) {
  const p: any = await q(db.from('bbs_posts').select('*').eq('id', Number(id) || 0).maybeSingle());
  if (!p) err('없는 글입니다.');
  return p;
}
function bbOut(p: any, m: Me, nc?: number) {
  return { id: p.id, at: p.at, author: p.author, title: p.title, body: p.body, photo: p.photo || '', pinned: !!p.pinned, edited: p.edited_at || '', editor: p.editor || '', comments: nc ?? 0, mine: p.author_id === m.id };
}
async function bbList(token: any, page: any) {
  const m = await bbMe(token), pg = Math.max(0, Number(page) || 0);
  const pins: any[] = pg ? [] : await q(db.from('bbs_posts').select('*').eq('pinned', true).order('id', { ascending: false }));
  const { data, error, count } = await db.from('bbs_posts').select('*', { count: 'exact' }).eq('pinned', false).order('id', { ascending: false }).range(pg * BB_PAGE, pg * BB_PAGE + BB_PAGE - 1);
  if (error) err('저장소 오류: ' + error.message);
  const rows = pins.concat(data || []), ids = rows.map((r) => r.id), nc: any = {};
  if (ids.length) for (const c of (await q(db.from('bbs_comments').select('post_id').in('post_id', ids))) as any[]) nc[c.post_id] = (nc[c.post_id] || 0) + 1;
  return { posts: rows.map((r) => { const o: any = bbOut(r, m, nc[r.id]); o.body = String(r.body || '').slice(0, 80); return o; }), more: (count || 0) > (pg + 1) * BB_PAGE, page: pg, canPin: await bbCanPin(m), me: m.name };
}
async function bbGet(token: any, id: any) {
  const m = await bbMe(token), p = await bbPost(id);
  const cs: any[] = await q(db.from('bbs_comments').select('*').eq('post_id', p.id).order('id'));
  const ed: any[] = await q(db.from('bbs_edits').select('target_id').eq('post_id', p.id));
  return Object.assign(bbOut(p, m, cs.length), { canEdit: p.author_id === m.id || m.owner, canPin: await bbCanPin(m), edits: ed.length,
    list: cs.map((c) => ({ id: c.id, at: c.at, author: c.author, body: c.body, edited: c.edited_at || '', mine: c.author_id === m.id, canEdit: c.author_id === m.id || m.owner })) });
}
async function bbWrite(token: any, a: any) {
  const m = await bbMe(token);
  const title = bbTxt(a && a.title, BB_TITLE, '제목'), body = bbTxt(a && a.body, BB_BODY, '내용');
  let photo = '';
  if (a && a.photo && a.photo.data) photo = await google('uploadPhoto', { name: 'bbs_' + today() + '_' + randHex(4) + '.jpg', type: a.photo.type || 'image/jpeg', data: a.photo.data });
  const pin = !!(a && a.pinned) && await bbCanPin(m);
  const r: any = await q(db.from('bbs_posts').insert({ at: nowStr(), author: m.name, author_id: m.id, title, body, photo, pinned: pin }).select('id').single());
  return { id: r.id, msg: '✅ 글을 올렸어요' };
}
async function bbEdit(token: any, id: any, a: any) {
  const m = await bbMe(token), p = await bbPost(id);
  if (p.author_id !== m.id && !m.owner) err('글은 쓴 사람만 고칠 수 있어요.');
  const title = bbTxt(a && a.title, BB_TITLE, '제목'), body = bbTxt(a && a.body, BB_BODY, '내용');
  if (title === p.title && body === p.body) return { id: p.id, msg: '바뀐 내용이 없어요' };
  const at = nowStr();
  await q(db.from('bbs_edits').insert({ at, who: m.name, what: 'post', post_id: p.id, target_id: p.id, old: { title: p.title, body: p.body }, new: { title, body } }));
  await q(db.from('bbs_posts').update({ title, body, edited_at: at, editor: m.name }).eq('id', p.id));
  return { id: p.id, msg: '✅ 고쳤어요 (고치기 전 내용은 수정기록에 남아요)' };
}
async function bbComment(token: any, a: any) {
  const m = await bbMe(token), p = await bbPost(a && a.postId);
  const body = bbTxt(a && a.body, BB_COMM, '댓글');
  await q(db.from('bbs_comments').insert({ post_id: p.id, at: nowStr(), author: m.name, author_id: m.id, body }));
  return { id: p.id, msg: '✅ 댓글을 달았어요' };
}
async function bbEditComment(token: any, cid: any, body: any) {
  const m = await bbMe(token);
  const c: any = await q(db.from('bbs_comments').select('*').eq('id', Number(cid) || 0).maybeSingle());
  if (!c) err('없는 댓글입니다.');
  if (c.author_id !== m.id && !m.owner) err('댓글은 쓴 사람만 고칠 수 있어요.');
  const b = bbTxt(body, BB_COMM, '댓글');
  if (b === c.body) return { id: c.post_id, msg: '바뀐 내용이 없어요' };
  const at = nowStr();
  await q(db.from('bbs_edits').insert({ at, who: m.name, what: 'comment', post_id: c.post_id, target_id: c.id, old: { body: c.body }, new: { body: b } }));
  await q(db.from('bbs_comments').update({ body: b, edited_at: at, editor: m.name }).eq('id', c.id));
  return { id: c.post_id, msg: '✅ 댓글을 고쳤어요' };
}
async function bbPin(token: any, id: any, on: any) {
  const m = await bbMe(token), p = await bbPost(id);
  if (!(await bbCanPin(m))) err('공지 고정은 게시판 관리자만 할 수 있어요.');
  const v = !!on; if (v === !!p.pinned) return { id: p.id, msg: '그대로예요' };
  await q(db.from('bbs_edits').insert({ at: nowStr(), who: m.name, what: 'pin', post_id: p.id, target_id: p.id, old: { pinned: !!p.pinned }, new: { pinned: v } }));
  await q(db.from('bbs_posts').update({ pinned: v }).eq('id', p.id));
  return { id: p.id, msg: v ? '📌 공지로 고정했어요' : '공지 고정을 풀었어요' };
}
// v85: 게시판 관리 메뉴 (게시판 관리자) — 공지 고정 글 목록, 최근 수정기록 전체, 글쓴이별 글 수
async function bbAdmin(token: any) {
  const m = await bbMe(token); if (!(await bbCanPin(m))) err('게시판 관리자만 볼 수 있어요.');
  const pins: any[] = await q(db.from('bbs_posts').select('id,at,author,title').eq('pinned', true).order('id', { ascending: false }));
  const eds: any[] = await q(db.from('bbs_edits').select('*').order('id', { ascending: false }).limit(50));
  const tt: any = {}; if (eds.length) for (const p of (await q(db.from('bbs_posts').select('id,title').in('id', [...new Set(eds.map((e) => e.post_id))]))) as any[]) tt[p.id] = p.title;
  const all: any[] = await q(db.from('bbs_posts').select('author'));
  const cnt: any = {}; for (const r of all) cnt[r.author] = (cnt[r.author] || 0) + 1;
  return { pins, edits: eds.map((e) => ({ at: e.at, who: e.who, what: e.what, postId: e.post_id, title: tt[e.post_id] || '', old: e.old, new: e.new })), total: all.length,
    byAuthor: Object.keys(cnt).map((k) => ({ name: k, n: cnt[k] })).sort((a, b) => b.n - a.n) };
}
async function bbHistory(token: any, id: any) {
  await bbMe(token); const p = await bbPost(id);
  const rows: any[] = await q(db.from('bbs_edits').select('*').eq('post_id', p.id).order('id', { ascending: false }));
  return rows.map((r) => ({ at: r.at, who: r.who, what: r.what, old: r.old, new: r.new }));
}

// ═════════════════ v87: 사진 보기 (드라이브는 비공개 그대로) ═════════════════
// 화면은 드라이브 주소를 직접 열지 않고, 로그인한 사람이 '기록 번호 + 몇 번째 사진'을 물으면
// 서버가 그 기록에 붙은 사진인지 확인한 뒤 구글 도우미에게 사진을 받아 그대로 내려줌.
function driveFileId(u: any) {
  const s = String(u || ''), m = s.match(/\/d\/([A-Za-z0-9_-]{20,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{20,})/);
  return m ? m[1] : '';
}
async function photoOf(list: any, n: any) {
  const urls = String(list || '').split('\n').map((x) => x.trim()).filter(String);
  const u = urls[Math.max(0, parseInt(n, 10) || 0)];
  if (!u) err('사진이 없습니다.');
  const id = driveFileId(u);
  if (!id) err('사진 주소를 알 수 없습니다.');
  const r: any = await google('getPhoto', { id });
  if (!r || !r.data) err('사진을 못 받았습니다.');
  return { type: String(r.type || 'image/jpeg'), data: String(r.data) };
}
async function wlPhoto(token: any, recId: any, n: any) {
  const m = await me(token, 'wl');
  if (!m.owner) { const d = (await denies())[m.id]; if (Array.isArray(d) && d.indexOf('worklog') >= 0) err('🚫 작업기록은 들어갈 수 없어요.'); }
  const r: any = await q(db.from('work_records').select('photo').eq('record_id', String(recId || '')).maybeSingle());
  if (!r) err('기록이 없습니다.');
  return photoOf(r.photo, n);
}
async function bbPhoto(token: any, postId: any, n: any) {
  await bbMe(token); const p = await bbPost(postId);
  return photoOf(p.photo, n);
}

// ═════════════════ 창구 ═════════════════
const API: any = {
  wl: {
    login: (n: any, p: any) => login('wl', n, p), changePin: (t: any, o: any, n: any) => changePin('wl', t, o, n), logout, adminCall: wlAdmin,
    recordHistory, getConfig, findSame, saveRecord: (rec: any, t: any) => onceReq(rec && rec.qid, () => saveRecord(rec, t)), getGuide, editRequest, recentRecords, listRecords, listRecordsPage, photo: wlPhoto,
    // 구글 도우미가 사진 저장 전에 출입증을 확인할 때
  },
  co: {
    login: (n: any, p: any) => login('co', n, p), logout, changePin: (t: any, o: any, n: any) => changePin('co', t, o, n),
    saveMove: async (t: any, a: any) => { const d = await findReq(a && a.reqId); return d || onceReq(a && a.reqId, () => saveMove(t, a)); },
    addCoil: async (t: any, a: any) => { const d = await findReq(a && a.reqId); return d || onceReq(a && a.reqId, () => addCoil(t, a)); },
    editCoil, cancelMove, setOrder, setSafety, assignNumbers: async () => ({ count: 0, nos: [] }), adminCall: coAdmin,
    getInit: coInit, getJobs: async (t: any) => { await me(t, 'co'); return recentJobs(); }, getStock: async (t: any) => { await me(t, 'co'); return stockCalc(); },
    getCoil, getHistory, getMonthly, labelData, clientLog, stkSeen, askEdit, board, boardSet, usageWeek,
  },
  st: {
    login: async (n: any, p: any) => { const r = await login('st', n, p); return { token: r.token, name: r.name, mustChange: r.mustChange, sup: r.sup }; },
    logout, changePin: (t: any, o: any, n: any) => changePin('st', t, o, n), getAll: stGetAll, act: stAct, locks: gateLocks, homeSet,
  },
  // v84: 게시판 (출입증은 세 방이 같이 쓰는 것). 지우기 기능 없음
  bb: {
    list: bbList, get: bbGet, admin: bbAdmin, edit: bbEdit, editComment: bbEditComment, pin: bbPin, history: bbHistory, photo: bbPhoto,
    write: (t: any, a: any) => onceReq(a && a.reqId, () => bbWrite(t, a)),
    comment: (t: any, a: any) => onceReq(a && a.reqId, () => bbComment(t, a)),
  },
  sys: {
    ping: async () => { const { count } = await db.from('people').select('id', { count: 'exact', head: true }); return { ok: true, at: nowStr(), people: count }; },
    dump: async (k: any) => { await sysCheck(k); return dump(); },
    import: async (k: any, part: string, rows: any[], opts: any) => { await sysCheck(k); return importData(part, rows, opts); },
    verify: async (k: any) => { await sysCheck(k); return verify(); },
    setBackupInfo: async (k: any, info: any) => { await sysCheck(k); await putSetting('backup.last', info); return true; },
    testFeed, testCount, testBackfill,
    testPeek: async (k: any) => { await testCheck(k); const st = await stockCalc(); return st.filter((g) => g.type && g.type !== TYPE_DEF).map((g) => ({ spec: g.spec, kind: g.kind, type: g.type, total: g.total, units: g.units, count: g.count })); },
    testStockUp: async (k: any, kg: any, only: any) => { await testCheck(k); const P = await people(); const a = P.find((x) => x.owner && !x.off) || P[0]; const r = await testOrders(a.name, true, Number(kg) || 100, only); return { recv: r.recv }; },
  },
};

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info' };
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  let out: any;
  try {
    if (req.method !== 'POST') err('POST만 받습니다.');
    const body = JSON.parse(await req.text() || '{}');
    const box = API[String(body.app || '')];
    const f = box && Object.prototype.hasOwnProperty.call(box, body.fn) ? box[body.fn] : null;
    if (!f) err('없는 기능입니다: ' + body.app + '.' + body.fn);
    const v = await f(...(Array.isArray(body.args) ? body.args : []));
    out = { ok: true, v: v === undefined ? null : v };
  } catch (e) {
    out = { ok: false, e: String((e as any)?.message ?? e) };
  }
  return new Response(JSON.stringify(out), { headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS) });
});
