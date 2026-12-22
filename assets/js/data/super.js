// 최고관리자: 전체 학교 현황, 대신 개설, 학교관리자 지정, 운영 중지·재개, 대리 진입, 전체 백업
import { db } from '../firebase.js';
import {
  doc, getDoc, getDocs, collection, collectionGroup, query, where, orderBy, limit, writeBatch,
  serverTimestamp, deleteField, getCountFromServer, setDoc, Timestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { addLogTo } from './logs.js';
import { newLinkCode } from './staff-id.js';

const pad = (n) => String(n).padStart(2, '0');
export const thisYm = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const memberTarget = (m) => `${m.name}${m.loginId ? ` (${m.loginId})` : ''}`;

// ── 전체 학교 현황 ──────────────────────────────────
// 읽기: 학교마다 약 5회(직원 수·승인 대기 수·이번 달 달력·관리자·마지막 기록) + 최근 활동 20건
export async function loadOverview() {
  const ym = thisYm();
  const [schoolsSnap, appsSnap, recentSnap, backupSnap] = await Promise.all([
    getDocs(collection(db, 'schools')),
    getDocs(query(collection(db, 'applications'), where('status', '==', 'pending'))).catch(() => null),
    getDocs(query(collectionGroup(db, 'logs'), orderBy('at', 'desc'), limit(20))).catch(() => null),
    getDoc(doc(db, 'config/backup')).catch(() => null),
  ]);

  const schools = await Promise.all(schoolsSnap.docs.map(async (d) => {
    const sid = d.id;
    const col = (name) => collection(db, 'schools', sid, name);
    const [members, pending, cal, admins, last] = await Promise.all([
      getCountFromServer(query(col('members'), where('status', '==', 'active'))).then((r) => r.data().count).catch(() => null),
      getCountFromServer(query(col('bookings'), where('status', '==', 'pending'))).then((r) => r.data().count).catch(() => null),
      getDoc(doc(db, 'schools', sid, 'calendar', ym)).catch(() => null),
      getDocs(query(col('members'), where('role', '==', 'admin'), where('status', '==', 'active'), limit(3))).catch(() => null),
      getDocs(query(col('logs'), orderBy('at', 'desc'), limit(1))).catch(() => null),
    ]);
    const entries = Object.values(cal?.exists() ? cal.data().b || {} : {});
    return {
      id: sid,
      ...d.data(),
      members,
      pending,
      month: {
        approved: entries.filter((e) => e.st === 'approved').length,
        all: entries.filter((e) => ['approved', 'pending'].includes(e.st)).length,
        outside: entries.filter((e) => e.st === 'approved' && e.area === '관외').length,
      },
      admins: admins ? admins.docs.map((m) => ({ id: m.id, ...m.data() })) : [],
      lastAt: last?.docs[0]?.data().at?.toDate?.() || null,
    };
  }));
  schools.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));

  const names = Object.fromEntries(schools.map((s) => [s.id, s.name]));
  return {
    schools,
    pendingApps: appsSnap?.size ?? 0,
    recent: recentSnap ? recentSnap.docs.map((l) => {
      const sid = l.ref.parent.parent.id;
      return { id: l.id, sid, school: names[sid] || sid, ...l.data() };
    }) : [],
    backupAt: backupSnap?.exists() ? backupSnap.data().lastAt?.toDate?.() || null : null,
  };
}

// ── 대신 개설 (결정 D) ──────────────────────────────
// 학교와 공유 링크를 함께 만든다. 주무관이 링크로 아이디를 만들면 학교관리자로 지정한다.
export async function openOnBehalf(school) {
  for (let i = 0; i < 4; i += 1) {
    const code = newLinkCode();
    const b = writeBatch(db);
    b.set(doc(db, 'schools', school.code), {
      name: school.name, status: 'active', adminUid: null, adminEmail: '', linkCode: code,
      createdAt: serverTimestamp(), createdBy: 'super',
    });
    b.set(doc(db, 'schoolPublic', school.code), { name: school.name, open: true });
    b.set(doc(db, 'links', code), { schoolId: school.code, createdAt: serverTimestamp() });
    addLogTo(b, school.code, 'school.create', school.name, '최고관리자가 대신 개설');
    try {
      await b.commit();
      return code;
    } catch (err) {
      if (err.code !== 'permission-denied' || i === 3) throw err;
      const now = await getDoc(doc(db, 'schools', school.code)).catch(() => null);
      if (now?.exists()) throw new Error('already-open');
      // 링크 코드가 겹친 경우(아주 드묾) 다른 코드로 다시
    }
  }
  throw new Error('링크를 만들지 못했습니다.');
}

// ── 학교관리자 지정 (인계 없이 떠난 경우 등, 결정 5-4 방법 ②) ─────
// 지금 학교관리자는 일반 교직원이 되고, 진행 중인 인계 요청은 지운다.
export async function setSchoolAdmin(sid, m, currentAdmins) {
  const b = writeBatch(db);
  b.update(doc(db, 'schools', sid, 'members', m.id), { role: 'admin' });
  for (const a of currentAdmins) if (a.id !== m.id) b.update(doc(db, 'schools', sid, 'members', a.id), { role: 'member' });
  b.update(doc(db, 'schools', sid), { adminUid: m.uid, adminEmail: '', handover: deleteField() });
  const before = currentAdmins.filter((a) => a.id !== m.id).map((a) => a.name).join(', ');
  addLogTo(b, sid, 'member.admin', memberTarget(m), before ? `${before} → ${m.name} (기존 관리자는 교직원으로)` : `${m.name}`);
  await b.commit();
}

// ── 운영 중지·재개 (결정 C) ─────────────────────────
export async function setSuspended(sid, name, suspended, reason = '') {
  const b = writeBatch(db);
  b.update(doc(db, 'schools', sid), suspended
    ? { status: 'suspended', suspendReason: reason, suspendedAt: serverTimestamp() }
    : { status: 'active', suspendReason: deleteField(), suspendedAt: deleteField() });
  b.update(doc(db, 'schoolPublic', sid), { suspended });
  addLogTo(b, sid, suspended ? 'school.suspend' : 'school.resume', name, reason);
  await b.commit();
}

export async function getSchool(sid) {
  const snap = await getDoc(doc(db, 'schools', sid));
  return snap.exists() ? { id: sid, ...snap.data() } : null;
}

// ── 대리 진입: 최고관리자를 그 학교의 관리자처럼 보이게 한 세션 ─────
export function asSession(base, school) {
  return { ...base, school, role: 'admin', member: null, as: true, base };
}

// ── 전체 백업 (결정 B: JSON, 원본 그대로) ─────────────
const SUBS = ['members', 'buses', 'bookings', 'calendar', 'leaves', 'logins', 'logs'];

// Firestore 값 → JSON (시각은 {"__time": "ISO"} 로 남겨 복구할 때 되돌린다)
function plain(v) {
  if (v instanceof Timestamp) return { __time: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}
const dump = (snap) => Object.fromEntries(snap.docs.map((d) => [d.id, plain(d.data())]));

export async function exportAll(onStep = () => {}) {
  const out = { service: '아이·벗(AI·BUS)', exportedAt: new Date().toISOString(), config: {}, collections: {}, schools: {} };
  let count = 0;
  for (const id of ['positions', 'holidays', 'directory']) {
    const s = await getDoc(doc(db, 'config', id)).catch(() => null);
    if (s?.exists()) { out.config[id] = plain(s.data()); count += 1; }
  }
  for (const name of ['users', 'applications', 'links', 'schoolPublic']) {
    onStep(name);
    const snap = await getDocs(collection(db, name));
    out.collections[name] = dump(snap);
    count += snap.size;
  }
  const schools = await getDocs(collection(db, 'schools'));
  for (const s of schools.docs) {
    onStep(s.data().name || s.id);
    const entry = { doc: plain(s.data()) };
    count += 1;
    for (const sub of SUBS) {
      const snap = await getDocs(collection(db, 'schools', s.id, sub));
      entry[sub] = dump(snap);
      count += snap.size;
    }
    out.schools[s.id] = entry;
  }
  out.count = count;
  return out;
}

export async function markBackup(count) {
  await setDoc(doc(db, 'config/backup'), { lastAt: serverTimestamp(), count });
}

// ── 임시공휴일 (config/holidays, 결정 35) ─────────────
export async function loadExtraHolidays() {
  const snap = await getDoc(doc(db, 'config/holidays'));
  return snap.exists() ? snap.data().days || {} : {};
}
export async function saveExtraHolidays(days) {
  await setDoc(doc(db, 'config/holidays'), { days, at: serverTimestamp() });
}

// ── 오래된 자료 정리 (보유 기간: 운행한 학년도가 끝난 뒤 3년, 9단계 결정 40) ──
// 학년도 Y = Y년 3월 ~ Y+1년 2월. 지금 학년도가 Y 이면 (Y-3)년 3월 1일 전의 자료를 지운다.
export function retentionCutoff(now = new Date()) {
  const sy = now.getMonth() >= 2 ? now.getFullYear() : now.getFullYear() - 1;
  const y = sy - 3;
  return { date: `${y}-03-01`, ym: `${y}-03`, ts: Timestamp.fromDate(new Date(y, 2, 1)), lastYear: y - 1 };
}

// 학교마다 지울 문서 목록을 모은다 (읽기만)
export async function findOldData(onStep = () => {}) {
  const c = retentionCutoff();
  const schools = await getDocs(collection(db, 'schools'));
  const refs = [];
  const count = { bookings: 0, calendar: 0, logs: 0, notices: 0, leaves: 0, members: 0 };
  for (const s of schools.docs) {
    onStep(s.data().name || s.id);
    const col = (n) => collection(db, 'schools', s.id, n);
    const [bk, cal, lg, nt, lv, mb] = await Promise.all([
      getDocs(query(col('bookings'), where('date', '<', c.date))),
      getDocs(col('calendar')),
      getDocs(query(col('logs'), where('at', '<', c.ts))),
      getDocs(query(col('notices'), where('at', '<', c.ts))),
      getDocs(query(col('leaves'), where('to', '<', c.date))),
      getDocs(query(col('members'), where('status', '==', 'removed'))),
    ]);
    const add = (key, docs) => { docs.forEach((d) => refs.push(d.ref)); count[key] += docs.length; };
    add('bookings', bk.docs);
    add('calendar', cal.docs.filter((d) => d.id < c.ym));
    add('logs', lg.docs);
    add('notices', nt.docs);
    add('leaves', lv.docs);
    add('members', mb.docs.filter((d) => d.data().removedAt && d.data().removedAt.toMillis() < c.ts.toMillis()));
  }
  return { cutoff: c, refs, count, total: refs.length };
}

// 모은 문서를 지운다 (되돌릴 수 없음). 한 번에 400건씩
export async function deleteOldData(refs, onStep = () => {}) {
  for (let i = 0; i < refs.length; i += 400) {
    const b = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => b.delete(r));
    await b.commit();
    onStep(Math.min(i + 400, refs.length), refs.length);
  }
}
