// v88 (2026-12-05): 방 목록은 저장소 맨 위 rooms.json 한 파일에서 읽음 (묶을 때 같이 들어감).
// 새 방은 rooms.json에 한 줄 → 잠금·사람별 막기·이름 바꾸기(LOCK_ROOMS), 홈 화면 방 고르기(HOME_ROOMS), 방별 관리자(ADMIN_ROOMS)에 저절로 나옴.
import R from '../../../rooms.json' with { type: 'json' };
const D: any = R;
const W: any = D['빈자리'] || { count: 0 };
export const ROOM_LIST: any[] = (D.rooms || []).slice();
for (let i = 1; i <= (W.count || 0); i++) ROOM_LIST.push({ key: 'wip' + i, name: (W.name || '공사중') + i, icon: W.icon || '🚧', wip: true, start: i <= (W.start || 0) });
export const LOCK_ROOMS: any = {};
export const ADMIN_ROOMS: any = {};
export const ADMIN_NOTE: any = {};
export const HOME_ROOMS: string[] = [];
for (const r of ROOM_LIST) {
  LOCK_ROOMS[r.key] = r.name;
  if (r.home !== false) HOME_ROOMS.push(r.key);
  if (r.admin) { ADMIN_ROOMS[r.key] = r.name; ADMIN_NOTE[r.key] = String(r.admin); }
}
