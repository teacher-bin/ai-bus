// 학교관리자 권한 인계 (결정 30)
//   schools/{학교}.handover     = { to, toName, from, fromName, stay, at }  ← 진행 중인 요청
//   schools/{학교}.handoverLast = { result: 'accepted'|'rejected', from, fromName, to, toName, at } ← 마지막 결과
// 학교관리자가 직원 목록에서 후임자를 고르면 요청이 생기고, 후임자가 접속하면 팝업으로 수락·거절한다.
import { db } from '../firebase.js';
import {
  doc, writeBatch, serverTimestamp, deleteField, Timestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { addLog } from './logs.js';

export const HANDOVER_DAYS = 7;
const DAY = 86400000;
const schoolRef = (sid) => doc(db, 'schools', sid);
const memberRef = (sid, mid) => doc(db, 'schools', sid, 'members', mid);

// 진행 중인 요청 (만료 여부와 남은 날 포함)
export function handoverOf(school) {
  const h = school?.handover;
  if (!h) return null;
  const at = h.at?.toMillis?.() ?? Date.now();
  const left = at + HANDOVER_DAYS * DAY - Date.now();
  return { ...h, expired: left <= 0, daysLeft: Math.max(0, Math.ceil(left / DAY)) };
}

export async function requestHandover(session, to, stay) {
  const sid = session.school.id;
  const me = session.member;
  const h = { to: to.id, toName: to.name, from: me.id, fromName: me.name, stay: !!stay, at: serverTimestamp() };
  const b = writeBatch(db);
  b.update(schoolRef(sid), { handover: h });
  addLog(b, 'handover.request', to.name, stay ? '인계 뒤 일반 교직원으로 남음' : '인계 뒤 학교에서 빠짐');
  await b.commit();
  session.school.handover = { ...h, at: Timestamp.now() };
}

export async function cancelHandover(session) {
  const h = session.school.handover;
  const b = writeBatch(db);
  b.update(schoolRef(session.school.id), { handover: deleteField() });
  addLog(b, 'handover.cancel', h?.toName || '');
  await b.commit();
  delete session.school.handover;
}

const lastOf = (h, result) => ({
  result, from: h.from, fromName: h.fromName, to: h.to, toName: h.toName, at: serverTimestamp(),
});

// 후임자가 수락: 나 → 학교관리자, 기존 관리자 → 일반 교직원 또는 학교에서 빠짐
export async function acceptHandover(session) {
  const sid = session.school.id;
  const h = session.school.handover;
  const b = writeBatch(db);
  b.update(memberRef(sid, session.member.id), { role: 'admin' });
  if (h.stay) {
    b.update(memberRef(sid, h.from), { role: 'member' });
  } else {
    // 아이디는 풀지 않는다: 그 아이디로 들어오면 "인계를 마쳤습니다" 안내를 보여 주려고
    b.update(memberRef(sid, h.from), { status: 'removed', leftBy: 'handover' });
  }
  b.update(schoolRef(sid), {
    adminUid: session.user.uid, adminEmail: '', handover: deleteField(), handoverLast: lastOf(h, 'accepted'),
  });
  addLog(b, 'handover.accept', h.fromName, `${h.fromName} → ${h.toName}${h.stay ? ' (기존 관리자는 교직원으로 남음)' : ''}`);
  await b.commit();
}

export async function rejectHandover(session) {
  const h = session.school.handover;
  const b = writeBatch(db);
  b.update(schoolRef(session.school.id), { handover: deleteField(), handoverLast: lastOf(h, 'rejected') });
  addLog(b, 'handover.reject', h.fromName);
  await b.commit();
  delete session.school.handover;
}
