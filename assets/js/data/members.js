// 직원 관리 (학교관리자·부관리자): 목록, 비밀번호 초기화 코드, 삭제, 부관리자 지정
import { db } from '../firebase.js';
import {
  doc, getDocs, setDoc, updateDoc, collection, query, where, writeBatch, Timestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { newResetCode } from './staff-id.js';

const ROLE_ORDER = { admin: 0, subadmin: 1, member: 2 };

export async function listMembers(sid) {
  const snap = await getDocs(query(collection(db, 'schools', sid, 'members'), where('status', '==', 'active')));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) || String(a.name).localeCompare(String(b.name), 'ko'));
}

// 이 사람(나)이 그 직원에게 할 수 있는 일 — 보안 규칙과 같은 기준
export function permissionsFor(session, m) {
  const isAdmin = session.role === 'admin';
  const isManager = isAdmin || session.role === 'subadmin';
  const self = m.id === session.member?.id;
  const canManage = !self && ((isAdmin && ['member', 'subadmin'].includes(m.role)) || (isManager && m.role === 'member'));
  return {
    reset: canManage && !!m.loginEnc, // 아이디로 들어오는 직원만 (주무관은 구글·이메일 로그인)
    remove: canManage,
    role: !self && isAdmin && ['member', 'subadmin'].includes(m.role),
  };
}

// 초기화 코드: 6자리, 24시간, 한 번만. 다시 발급하면 이전 코드는 못 쓰게 된다.
export async function issueResetCode(sid, memberId, byUid) {
  const code = newResetCode();
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 3600 * 1000);
  await setDoc(doc(db, 'schools', sid, 'resets', memberId), { code, expiresAt, by: byUid });
  return { code, expiresAt: expiresAt.toDate() };
}

// 삭제: 직원을 'removed' 로 바꾸고, 그 아이디는 다른 사람이 다시 쓸 수 있게 풀어 둔다
export async function removeMember(sid, m) {
  const b = writeBatch(db);
  b.update(doc(db, 'schools', sid, 'members', m.id), { status: 'removed' });
  if (m.loginEnc) b.update(doc(db, 'schools', sid, 'logins', m.loginEnc), { memberId: null });
  b.delete(doc(db, 'schools', sid, 'resets', m.id));
  await b.commit();
}

export async function setMemberRole(sid, memberId, role) {
  await updateDoc(doc(db, 'schools', sid, 'members', memberId), { role });
}
