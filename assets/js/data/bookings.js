// 배차 신청·달력 요약·근무상황·공휴일·학사일정
//
// 달력 요약 문서 schools/{학교}/calendar/{YYYY-MM}
//   b:   { 신청ID: { d, s, e, area, seats, n, own, dest, pur, who, uid, total, st } }
//   lv:  { 근무상황ID: { from, to, allDay, s, e, type, plate, driver } }
//   off: { 'DD': [근무상황ID, ...] }   ← 종일 근무상황이 있는 날 (본교차량 신청불가)
// 달력 한 달을 열 때 이 문서 하나만 읽는다(무료 사용량 절약). 신청·근무상황을 쓸 때 같은 일괄 쓰기로 함께 고친다.
import { db } from '../firebase.js';
import {
  doc, getDoc, getDocs, collection, query, where, onSnapshot, writeBatch, serverTimestamp,
  arrayUnion, arrayRemove, deleteField,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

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
export const STATUS_LABEL = { pending: '승인대기', approved: '접수완료', done: '운행완료', rejected: '반려' };
export function statusOf(en, today = todayIso()) {
  if (en.st === 'approved' && (en.d < today || (en.d === today && en.e < nowHm()))) return 'done';
  return en.st;
}

// ── 달력 요약 ──────────────────────────────────────
const calRef = (sid, ym) => doc(db, 'schools', sid, 'calendar', ym);
const EMPTY = () => ({ b: {}, lv: {}, off: {} });
const norm = (data) => ({ b: data?.b || {}, lv: data?.lv || {}, off: data?.off || {} });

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
    dest: data.destination, pur: data.purpose, who: data.applicantName, uid: data.uid, total: data.total, st: data.status,
  };
  const b = writeBatch(db);
  b.set(ref, data);
  b.set(calRef(sid, ymOf(data.date)), { b: { [ref.id]: entry }, last: ref.id, at: serverTimestamp() }, { merge: true });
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
  await b.commit();
}

// ── 공휴일·학사일정 (GitHub Pages 의 정적 파일) ─────────
// 공휴일 파일이 아직 없으면 양력 고정 공휴일만 표시한다.
const FIXED = {
  '01-01': '신정', '03-01': '삼일절', '05-05': '어린이날', '06-06': '현충일',
  '08-15': '광복절', '10-03': '개천절', '10-09': '한글날', '12-25': '성탄절',
};
let holidays = null;
export async function loadHolidays() {
  if (holidays) return holidays;
  const res = await fetch('data/holidays.json', { cache: 'no-cache' }).catch(() => null);
  const file = res?.ok ? await res.json().catch(() => null) : null;
  holidays = file?.holidays ? { map: file.holidays, fixedOnly: false } : { map: null, fixedOnly: true };
  return holidays;
}
export function holidayOf(h, date) {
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
