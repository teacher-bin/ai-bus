// 배차 신청·달력 요약·근무상황·공휴일·학사일정
//
// 달력 요약 문서 schools/{학교}/calendar/{YYYY-MM}
//   b:   { 신청ID: { d, s, e, area, seats, n, own, dest, pur, who, uid, mid, total, st, bus?, rq? } }
//          mid: 신청자 직원 번호 (비밀번호를 초기화해 uid 가 바뀌어도 그대로)
//          bus: 배정 차량 번호, rq: 변경 요청 중('edit'|'cancel')
//   lv:  { 근무상황ID: { from, to, allDay, s, e, type, plate, driver } }
//   off: { 'DD': [근무상황ID, ...] }   ← 종일 근무상황이 있는 날 (본교차량 신청불가)
//   ev:  { 일정ID: { from, to, name, kind } } ← 관리자가 직접 넣은 학사일정 (걸친 달마다 같은 항목)
//   hx:  { 'DD': [이름, ...] }         ← 숨긴 나이스 학사일정
// 달력 한 달을 열 때 이 문서 하나만 읽는다(무료 사용량 절약). 신청·근무상황을 쓸 때 같은 일괄 쓰기로 함께 고친다.
import { db } from '../firebase.js';
import {
  doc, getDoc, getDocs, collection, query, where, orderBy, onSnapshot, writeBatch, serverTimestamp,
  arrayUnion, arrayRemove, deleteField, limit,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { addLog, bookingTarget } from './logs.js';
import { addNotice } from './notices.js';

// ── 날짜 도우미 (모두 내 컴퓨터 시간 = 한국 시간 기준) ──
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const ymOf = (date) => date.slice(0, 7);
export const todayIso = () => iso(new Date());
export function parseIso(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function daysBetween(from, to) {
  const out = [];
  for (let d = parseIso(from); iso(d) <= to; d.setDate(d.getDate() + 1)) out.push(iso(d));
  return out;
}
const nowHm = () => { const n = new Date(); return `${pad(n.getHours())}:${pad(n.getMinutes())}`; };

// 상태: 접수완료이면서 운행일이 지나면 운행완료(자동)
export const STATUS_LABEL = { pending: '승인대기', approved: '접수완료', done: '운행완료', rejected: '반려', cancelled: '취소' };
export const REQ_LABEL = { edit: '수정 요청', cancel: '취소 요청' };
// 달력·건수에 넣는 신청 (반려·취소는 빼고 본인·관리자 목록에서만 보인다)
export const isLive = (en) => en.st !== 'rejected' && en.st !== 'cancelled';
export function statusOf(en, today = todayIso()) {
  if (en.st === 'approved' && (en.d < today || (en.d === today && en.e < nowHm()))) return 'done';
  return en.st;
}

// ── 달력 요약 ──────────────────────────────────────
const calRef = (sid, ym) => doc(db, 'schools', sid, 'calendar', ym);
const EMPTY = () => ({ b: {}, lv: {}, off: {}, ev: {}, hx: {} });
const norm = (data) => ({ b: data?.b || {}, lv: data?.lv || {}, off: data?.off || {}, ev: data?.ev || {}, hx: data?.hx || {} });

export function watchMonth(sid, ym, cb, onError) {
  return onSnapshot(calRef(sid, ym), (snap) => cb(snap.exists() ? norm(snap.data()) : EMPTY()), onError);
}

export async function getMonth(sid, ym) {
  const snap = await getDoc(calRef(sid, ym));
  return snap.exists() ? norm(snap.data()) : EMPTY();
}

// 그날의 근무상황 (종일·시간 단위 모두)
export function leavesOn(month, date) {
  return Object.entries(month.lv)
    .filter(([, l]) => l.from <= date && date <= l.to)
    .map(([id, l]) => ({ id, ...l }));
}
export function isBlocked(month, date) {
  return (month.off[date.slice(8, 10)] || []).length > 0;
}

// ── 배차 신청 ──────────────────────────────────────
// 신청 내용 칸 (수정·수정 요청에 쓴다)
export const EDIT_KEYS = ['date', 'start', 'end', 'area', 'seats', 'count', 'ownBus', 'destination', 'purpose', 'note',
  'leader', 'staffCount', 'studentCount', 'total'];

export function fieldsOf(f) {
  return {
    date: f.date, start: f.start, end: f.end, area: f.area, seats: f.seats, count: f.count, ownBus: f.ownBus,
    destination: f.destination.trim(), purpose: f.purpose.trim(), note: (f.note || '').trim(), leader: f.leader.trim(),
    staffCount: f.staffCount, studentCount: f.studentCount, total: f.staffCount + f.studentCount,
  };
}

// 신청 문서 → 달력 요약 항목
export function entryOf(bk) {
  const en = {
    d: bk.date, s: bk.start, e: bk.end, area: bk.area, seats: bk.seats, n: bk.count, own: bk.ownBus,
    dest: bk.destination, pur: bk.purpose, who: bk.applicantName, uid: bk.uid, total: bk.total, st: bk.status,
  };
  if (bk.memberId) en.mid = bk.memberId;
  if (bk.busText) en.bus = bk.busText;
  if (bk.req) en.rq = bk.req.type;
  return en;
}

// 신청 한 건을 고치고 달력 요약도 같은 일괄 쓰기로 맞춘다.
//  patch: 바꿀 칸(null 이면 비움). 운행일이 다른 달로 바뀌면 옛 달 요약에서 항목을 뺀다.
//  notify: 'managers'(신청자가 고칠 때) 또는 'owner'(관리자가 처리할 때) — 같은 일괄 쓰기로 알림을 남긴다
async function saveBooking(sid, bk, patch, act, detail = '', notify = null) {
  const next = { ...bk, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === null) delete next[k];
  const ref = doc(db, 'schools', sid, 'bookings', bk.id);
  const b = writeBatch(db);
  b.update(ref, { ...patch, updatedAt: serverTimestamp() });
  const ym = ymOf(next.date);
  b.set(calRef(sid, ym), { b: { [bk.id]: entryOf(next) }, last: bk.id, at: serverTimestamp() },
    { mergeFields: [`b.${bk.id}`, 'last', 'at'] });
  if (ymOf(bk.date) !== ym) {
    b.update(calRef(sid, ymOf(bk.date)), { [`b.${bk.id}`]: deleteField(), last: bk.id, at: serverTimestamp() });
  }
  if (act) addLog(b, act, bookingTarget(bk), detail);
  if (notify) addNotice(b, sid, notify === 'owner' ? bk.memberId : 'managers', act, bk.id, bookingTarget(next), detail);
  await b.commit();
}

const handled = (session) => ({ handledBy: session.user.uid, handledAt: serverTimestamp() });

// ── 신청자 ──
// 무엇이 바뀌는지 짧게 (기록용)
function changesOf(bk, data) {
  const L = { date: '운행일', start: '출발', end: '복귀', area: '구분', seats: '인승', count: '대수', ownBus: '차량',
    destination: '목적지', purpose: '목적', leader: '인솔자', staffCount: '교직원', studentCount: '학생' };
  const v = (k, x) => (k === 'ownBus' ? (x ? '본교차량' : '임차') : x);
  return Object.keys(L).filter((k) => data[k] !== undefined && data[k] !== bk[k])
    .map((k) => `${L[k]} ${v(k, bk[k])}→${v(k, data[k])}`).join(', ');
}
export const editOwnPending = (session, bk, f) => saveBooking(session.school.id, bk, fieldsOf(f), 'booking.edit', changesOf(bk, fieldsOf(f)), 'managers');
export const withdrawOwn = (session, bk) => saveBooking(session.school.id, bk, { status: 'cancelled' }, 'booking.withdraw', '', 'managers');
export function requestEdit(session, bk, f, reason = '') {
  return saveBooking(session.school.id, bk, { req: { type: 'edit', data: fieldsOf(f), reason: reason.trim(), at: serverTimestamp() } },
    'booking.reqEdit', [changesOf(bk, fieldsOf(f)), reason.trim() && `사유: ${reason.trim()}`].filter(Boolean).join(' / '), 'managers');
}
export function requestCancel(session, bk, reason = '') {
  return saveBooking(session.school.id, bk, { req: { type: 'cancel', reason: reason.trim(), at: serverTimestamp() } },
    'booking.reqCancel', reason.trim() && `사유: ${reason.trim()}`, 'managers');
}
export const withdrawRequest = (session, bk) => saveBooking(session.school.id, bk, { req: null }, 'booking.reqWithdraw', '', 'managers');

// ── 관리자·부관리자 ──
// assign: { busIds: [], busText: '경남70자1234, …', hireMemo: '' }
const assignPatch = (a = {}) => ({ busIds: a.busIds || [], busText: a.busText || '', hireMemo: (a.hireMemo || '').trim() });
const busNote = (a = {}) => a.busText || (a.hireMemo ? `임차: ${a.hireMemo.trim()}` : '');
export function approveBooking(session, bk, assign) {
  return saveBooking(session.school.id, bk, { status: 'approved', ...assignPatch(assign), ...handled(session) },
    'booking.approve', busNote(assign), 'owner');
}
export function rejectBooking(session, bk, reason) {
  return saveBooking(session.school.id, bk, { status: 'rejected', reason: reason.trim(), ...handled(session) },
    'booking.reject', `사유: ${reason.trim()}`, 'owner');
}
export function cancelBooking(session, bk, reason) {
  return saveBooking(session.school.id, bk, { status: 'cancelled', reason: reason.trim(), req: null, ...handled(session) },
    'booking.cancel', `${bk.req?.type === 'cancel' ? '취소 요청 반영 · ' : ''}사유: ${reason.trim()}`, 'owner');
}
export function reassignBooking(session, bk, assign) {
  return saveBooking(session.school.id, bk, { ...assignPatch(assign), ...handled(session) },
    'booking.reassign', `${bk.busText || '없음'}→${busNote(assign) || '없음'}`, 'owner');
}
export function applyEditRequest(session, bk, assign) {
  return saveBooking(session.school.id, bk, { ...bk.req.data, req: null, ...assignPatch(assign), ...handled(session) },
    'booking.applyEdit', changesOf(bk, bk.req.data), 'owner');
}
export function declineRequest(session, bk, note) {
  return saveBooking(session.school.id, bk, { req: null, reqNote: note.trim(), ...handled(session) },
    'booking.decline', `${bk.req?.type === 'cancel' ? '취소' : '수정'} 요청 · ${note.trim()}`, 'owner');
}

// ── 목록 ──
const bookingsCol = (sid) => collection(db, 'schools', sid, 'bookings');
const withId = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// 내 신청 (실시간) — 직원 번호로 찾는다 (비밀번호를 초기화해도 전에 낸 신청이 보이게)
export function watchMine(sid, memberId, cb, onError) {
  return onSnapshot(query(bookingsCol(sid), where('memberId', '==', memberId)), (s) => cb(withId(s)), onError);
}

// 접수함: 승인대기, 변경 요청 (실시간)
export function watchInbox(sid, cb, onError) {
  const state = { pending: null, req: null };
  const emit = () => { if (state.pending && state.req) cb({ pending: state.pending, req: state.req }); };
  const offs = [
    onSnapshot(query(bookingsCol(sid), where('status', '==', 'pending')), (s) => { state.pending = withId(s); emit(); }, onError),
    onSnapshot(query(bookingsCol(sid), where('req', '!=', null)), (s) => { state.req = withId(s); emit(); }, onError),
  ];
  return () => offs.forEach((off) => off());
}

// 최근 처리한 신청
export async function listHandled(sid, n = 40) {
  return withId(await getDocs(query(bookingsCol(sid), orderBy('handledAt', 'desc'), limit(n))));
}

export async function createBooking(session, f) {
  const sid = session.school.id;
  const ref = doc(collection(db, 'schools', sid, 'bookings'));
  const data = {
    date: f.date,
    start: f.start,
    end: f.end,
    area: f.area,
    seats: f.seats,
    count: f.count,
    ownBus: f.ownBus,
    destination: f.destination.trim(),
    purpose: f.purpose.trim(),
    note: (f.note || '').trim(),
    leader: f.leader.trim(),
    staffCount: f.staffCount,
    studentCount: f.studentCount,
    total: f.staffCount + f.studentCount,
    uid: session.user.uid,
    memberId: session.member.id,
    applicantName: session.member.name,
    positionId: session.member.positionId,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const entry = {
    d: data.date, s: data.start, e: data.end, area: data.area, seats: data.seats, n: data.count, own: data.ownBus,
    dest: data.destination, pur: data.purpose, who: data.applicantName, uid: data.uid, mid: data.memberId, total: data.total, st: data.status,
  };
  const b = writeBatch(db);
  b.set(ref, data);
  b.set(calRef(sid, ymOf(data.date)), { b: { [ref.id]: entry }, last: ref.id, at: serverTimestamp() }, { merge: true });
  addLog(b, 'booking.create', bookingTarget(data), `${data.start}~${data.end} ${data.destination}`);
  addNotice(b, sid, 'managers', 'booking.new', ref.id, bookingTarget(data), `${data.start}~${data.end} ${data.destination}`);
  await b.commit();
  return ref.id;
}

export async function getBooking(sid, id) {
  const snap = await getDoc(doc(db, 'schools', sid, 'bookings', id));
  return snap.exists() ? { id, ...snap.data() } : null;
}

// ── 근무상황 (관리자·부관리자) ───────────────────────
export const LEAVE_TYPES = ['출장', '연가', '병가', '공가', '기타'];

export async function listLeaves(sid) {
  const snap = await getDocs(query(collection(db, 'schools', sid, 'leaves'), where('to', '>=', todayIso())));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.from.localeCompare(b.from));
}

// 근무상황이 걸친 달마다 { ym: ['DD', ...] }
function monthsOf(leave) {
  const out = {};
  for (const day of daysBetween(leave.from, leave.to)) (out[ymOf(day)] ||= []).push(day.slice(8, 10));
  return out;
}

export async function addLeave(sid, f, byUid) {
  const ref = doc(collection(db, 'schools', sid, 'leaves'));
  const leave = {
    busId: f.busId, plate: f.plate || '', driverName: f.driverName || '',
    from: f.from, to: f.to, allDay: f.allDay, start: f.allDay ? '' : f.start, end: f.allDay ? '' : f.end,
    type: f.type, memo: (f.memo || '').trim(), by: byUid, createdAt: serverTimestamp(),
  };
  const summary = {
    from: leave.from, to: leave.to, allDay: leave.allDay, s: leave.start, e: leave.end,
    type: leave.type, plate: leave.plate, driver: leave.driverName,
  };
  const b = writeBatch(db);
  b.set(ref, leave);
  for (const [ym, days] of Object.entries(monthsOf(leave))) {
    const patch = { lv: { [ref.id]: summary }, at: serverTimestamp() };
    // 빈 off 를 merge 하면 기존 신청불가 날짜가 지워지므로, 종일일 때만 넣는다
    if (leave.allDay) patch.off = Object.fromEntries(days.map((dd) => [dd, arrayUnion(ref.id)]));
    b.set(calRef(sid, ym), patch, { merge: true });
  }
  addLog(b, 'leave.add', `${leave.plate || leave.driverName} ${leave.type}`,
    `${leave.from}${leave.to !== leave.from ? `~${leave.to}` : ''}${leave.allDay ? ' 종일' : ` ${leave.start}~${leave.end}`}`);
  await b.commit();
  return ref.id;
}

export async function removeLeave(sid, leave) {
  const b = writeBatch(db);
  b.delete(doc(db, 'schools', sid, 'leaves', leave.id));
  for (const [ym, days] of Object.entries(monthsOf(leave))) {
    const patch = { lv: { [leave.id]: deleteField() }, at: serverTimestamp() };
    if (leave.allDay) patch.off = Object.fromEntries(days.map((dd) => [dd, arrayRemove(leave.id)]));
    b.set(calRef(sid, ym), patch, { merge: true });
  }
  addLog(b, 'leave.remove', `${leave.plate || leave.driverName} ${leave.type}`,
    `${leave.from}${leave.to !== leave.from ? `~${leave.to}` : ''}`);
  await b.commit();
}

// ── 학사일정: 직접 넣기·숨기기 (관리자·부관리자) ─────────
export const EVENT_KINDS = ['행사', '휴업일', '방학', '시험', '기타'];

// 그날의 학사일정: 나이스(숨긴 것 빼고) + 직접 넣은 것
export function scheduleOn(schedule, month, date) {
  const hidden = month?.hx?.[date.slice(8, 10)] || [];
  const auto = (schedule?.[date] || []).filter((x) => !hidden.includes(x.name));
  const manual = Object.entries(month?.ev || {})
    .filter(([, e]) => e.from <= date && date <= e.to)
    .map(([id, e]) => ({ id, name: e.name, kind: e.kind, from: e.from, to: e.to, manual: true }));
  return [...auto, ...manual];
}

const monthsIn = (from, to) => [...new Set(daysBetween(from, to).map(ymOf))];
const evRange = (e) => `${e.from}${e.to !== e.from ? `~${e.to}` : ''}`;

// old 가 있으면 수정 (기간이 줄어 빠진 달에서는 항목을 지운다)
export async function saveEvent(sid, f, old = null) {
  const id = old?.id || doc(collection(db, 'schools', sid, 'events')).id;
  const data = { from: f.from, to: f.to, name: f.name.trim(), kind: f.kind };
  const now = monthsIn(data.from, data.to);
  const b = writeBatch(db);
  for (const ym of now) b.set(calRef(sid, ym), { ev: { [id]: data }, at: serverTimestamp() }, { merge: true });
  for (const ym of old ? monthsIn(old.from, old.to) : []) {
    if (!now.includes(ym)) b.set(calRef(sid, ym), { ev: { [id]: deleteField() }, at: serverTimestamp() }, { merge: true });
  }
  addLog(b, old ? 'event.edit' : 'event.add', data.name, `${data.kind} · ${evRange(data)}`);
  await b.commit();
  return id;
}

export async function removeEvent(sid, e) {
  const b = writeBatch(db);
  for (const ym of monthsIn(e.from, e.to)) b.set(calRef(sid, ym), { ev: { [e.id]: deleteField() }, at: serverTimestamp() }, { merge: true });
  addLog(b, 'event.remove', e.name, `${e.kind} · ${evRange(e)}`);
  await b.commit();
}

// 나이스 학사일정(같은 이름이 이어진 여러 날)을 숨기거나 다시 보이게
export async function hideAutoEvent(sid, dates, name, hide) {
  const byYm = {};
  for (const d of dates) (byYm[ymOf(d)] ||= []).push(d.slice(8, 10));
  const b = writeBatch(db);
  for (const [ym, dds] of Object.entries(byYm)) {
    b.set(calRef(sid, ym), {
      hx: Object.fromEntries(dds.map((dd) => [dd, hide ? arrayUnion(name) : arrayRemove(name)])), at: serverTimestamp(),
    }, { merge: true });
  }
  addLog(b, hide ? 'event.hide' : 'event.unhide', name, dates.length > 1 ? `${dates[0]}~${dates[dates.length - 1]}` : dates[0]);
  await b.commit();
}

// ── 공휴일·학사일정 (GitHub Pages 의 정적 파일) ─────────
// 공휴일 파일이 아직 없으면 양력 고정 공휴일만 표시한다.
const FIXED = {
  '01-01': '신정', '03-01': '삼일절', '05-05': '어린이날', '06-06': '현충일',
  '08-15': '광복절', '10-03': '개천절', '10-09': '한글날', '12-25': '성탄절',
};
// 최고관리자가 넣은 임시공휴일(config/holidays)을 함께 얹는다 (결정 35)
let holidays = null;
export async function loadHolidays() {
  if (holidays) return holidays;
  const [res, extra] = await Promise.all([
    fetch('data/holidays.json', { cache: 'no-cache' }).catch(() => null),
    getDoc(doc(db, 'config/holidays')).then((s) => (s.exists() ? s.data().days || {} : {})).catch(() => ({})),
  ]);
  const file = res?.ok ? await res.json().catch(() => null) : null;
  holidays = file?.holidays ? { map: file.holidays, fixedOnly: false, extra } : { map: null, fixedOnly: true, extra };
  return holidays;
}
export function setExtraHolidays(days) {
  if (holidays) holidays.extra = { ...days };
}
export function holidayOf(h, date) {
  if (h?.extra?.[date]) return h.extra[date];
  if (h?.map) return h.map[date] || '';
  return FIXED[date.slice(5)] || '';
}

const schedules = new Map();
export async function loadSchedule(code) {
  if (schedules.has(code)) return schedules.get(code);
  const res = await fetch(`data/schedules/${code}.json`, { cache: 'no-cache' }).catch(() => null);
  const file = res?.ok ? await res.json().catch(() => null) : null;
  const byDate = {};
  for (const it of file?.items || []) (byDate[it.date] ||= []).push(it);
  schedules.set(code, byDate);
  return byDate;
}
