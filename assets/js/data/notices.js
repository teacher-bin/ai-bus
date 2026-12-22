// 알림 schools/{학교}/notices/{자동ID}  (8단계, 결정 38)
//   { to: 'managers' | 직원 번호, kind, bid, title, detail, by, byName, at }
//   - 신청·처리와 같은 일괄 쓰기에 함께 넣는다 (작업이 실패하면 알림도 남지 않는다).
//   - 읽음 표시는 직원 문서의 seenAt(마지막으로 알림함을 연 시각) 하나로 정한다.
//   - 화면에는 최근 30일, 최대 30건만 읽는다.
import { db } from '../firebase.js';
import {
  doc, collection, query, where, orderBy, limit, onSnapshot, updateDoc, getCountFromServer,
  serverTimestamp, Timestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { logWho } from './logs.js';

export const NOTICE_DAYS = 30;
const MAX = 30;
const cut = (s, n) => String(s ?? '').slice(0, n);

// 일괄 쓰기 b 에 알림 한 건을 더한다. 내 신청을 내가 처리한 경우처럼 받는 사람이 나면 남기지 않는다.
export function addNotice(b, sid, to, kind, bid, title = '', detail = '') {
  const w = logWho();
  if (!w || !to || to === w.mid) return;
  b.set(doc(collection(db, 'schools', sid, 'notices')), {
    to, kind, bid: bid || '', title: cut(title, 80), detail: cut(detail, 200),
    by: w.uid, byName: w.name, at: serverTimestamp(),
  });
}

const isManager = (session) => ['admin', 'subadmin'].includes(session.role);

// 내 알림 + (관리자면) 관리자 알림, 실시간. cb(목록: 최근 것부터)
export function watchNotices(session, cb, onError) {
  const sid = session.school.id;
  const since = Timestamp.fromMillis(Date.now() - NOTICE_DAYS * 86400_000);
  const targets = [];
  if (session.member?.id) targets.push(session.member.id);
  if (isManager(session)) targets.push('managers');
  if (!targets.length) { cb([]); return () => {}; }
  const got = {};
  const emit = () => {
    if (!targets.every((t) => got[t])) return;
    const all = targets.flatMap((t) => got[t])
      .filter((n) => n.by !== session.user.uid)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, MAX);
    cb(all);
  };
  const offs = targets.map((t) => onSnapshot(
    query(collection(db, 'schools', sid, 'notices'), where('to', '==', t), where('at', '>=', since), orderBy('at', 'desc'), limit(MAX)),
    (s) => {
      got[t] = s.docs.map((d) => {
        const v = d.data({ serverTimestamps: 'estimate' });
        return { id: d.id, ...v, ms: v.at?.toMillis?.() ?? Date.now() };
      });
      emit();
    },
    onError,
  ));
  return () => offs.forEach((off) => off());
}

// 마지막으로 알림함을 연 시각 (밀리초)
const seenKey = (session) => `aibus.seen.${session.school?.id}.${session.member?.id || 'super'}`;
export function seenAt(session) {
  const local = Number(localStorage.getItem(seenKey(session)) || 0);
  const server = session.member?.seenAt?.toMillis?.() || 0;
  return Math.max(local, server);
}

// 알림함을 열었다 → 지금까지 모두 읽음
export async function markSeen(session) {
  const now = Date.now();
  try { localStorage.setItem(seenKey(session), String(now)); } catch { /* 저장 불가 환경 무시 */ }
  if (session.member?.id && !session.as) {
    await updateDoc(doc(db, 'schools', session.school.id, 'members', session.member.id), { seenAt: serverTimestamp() });
    session.member.seenAt = Timestamp.fromMillis(now);
  }
}

// 처리할 일 수 (관리자)
export async function countTodo(sid) {
  const col = collection(db, 'schools', sid, 'bookings');
  const [p, r] = await Promise.all([
    getCountFromServer(query(col, where('status', '==', 'pending'))),
    getCountFromServer(query(col, where('req', '!=', null))),
  ]);
  return { pending: p.data().count, req: r.data().count };
}

// 개설 신청 대기 수 (최고관리자)
export async function countApplications() {
  const s = await getCountFromServer(query(collection(db, 'applications'), where('status', '==', 'pending')));
  return s.data().count;
}
