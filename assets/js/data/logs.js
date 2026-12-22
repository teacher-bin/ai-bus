// 학교 활동 기록 schools/{학교}/logs/{자동ID}
//   { at, uid, name, act, target, detail }
//   - 기록은 실제 작업과 같은 일괄 쓰기(writeBatch)에 함께 넣는다. 작업이 실패하면 기록도 남지 않는다.
//   - 보안 규칙: 추가만 가능(고치기·지우기 불가), 내 이름·내 계정으로만 쓸 수 있고, 관리자·부관리자만 읽는다.
import { db } from '../firebase.js';
import {
  doc, getDocs, collection, query, orderBy, limit, startAfter, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

// 기록 종류 → 화면에 보이는 이름
export const LOG_ACTS = {
  'booking.create': '배차 신청',
  'booking.edit': '신청 수정',
  'booking.withdraw': '신청 철회',
  'booking.reqEdit': '수정 요청',
  'booking.reqCancel': '취소 요청',
  'booking.reqWithdraw': '요청 거두기',
  'booking.approve': '승인',
  'booking.reject': '반려',
  'booking.cancel': '운행 취소',
  'booking.reassign': '차량 변경',
  'booking.applyEdit': '수정 반영',
  'booking.decline': '요청 거절',
  'member.remove': '직원 삭제',
  'member.promote': '부관리자 지정',
  'member.demote': '부관리자 해제',
  'member.reset': '초기화 코드 발급',
  'member.admin': '학교관리자 지정',
  'school.create': '대신 개설',
  'school.suspend': '운영 중지',
  'school.resume': '운영 재개',
  'school.open': '새 직원 받기',
  'school.info': '학교 정보 수정',
  'bus.add': '버스 등록',
  'bus.edit': '버스 정보 수정',
  'leave.add': '근무상황 등록',
  'leave.remove': '근무상황 삭제',
  'event.add': '학사일정 추가',
  'event.edit': '학사일정 수정',
  'event.remove': '학사일정 삭제',
  'event.hide': '학사일정 숨김',
  'event.unhide': '학사일정 다시 표시',
  'handover.request': '권한 인계 요청',
  'handover.cancel': '권한 인계 취소',
  'handover.accept': '권한 인계 수락',
  'handover.reject': '권한 인계 거절',
};

// 걸러 보기 묶음
export const LOG_GROUPS = [
  { key: 'all', label: '전체', match: () => true },
  { key: 'apply', label: '신청', match: (a) => /^booking\.(create|edit|withdraw|req)/.test(a) },
  { key: 'handle', label: '처리', match: (a) => /^booking\.(approve|reject|cancel|reassign|applyEdit|decline)$/.test(a) },
  { key: 'member', label: '직원·권한', match: (a) => /^(member|school|handover)\./.test(a) },
  { key: 'bus', label: '버스·일정', match: (a) => /^(bus|leave|event)\./.test(a) },
];

// 지금 로그인한 사람 (셸이 화면을 그릴 때 정해 둔다)
let who = null;
export function setLogSession(session) {
  who = session?.user && (session.school || session.isSuper)
    ? { sid: session.school?.id || null, uid: session.user.uid, mid: session.member?.id || null, name: session.member?.name || '최고관리자' }
    : null;
}

const cut = (s, n) => String(s ?? '').slice(0, n);

// 알림(notices.js)도 같은 사람 정보를 쓴다
export const logWho = () => who;

// 일괄 쓰기 b 에 기록 한 건을 더한다
export function addLog(b, act, target = '', detail = '') {
  if (who?.sid) addLogTo(b, who.sid, act, target, detail);
}

// 학교를 정해서 남긴다 (최고관리자가 학교 밖에서 처리할 때)
export function addLogTo(b, sid, act, target = '', detail = '') {
  if (!who) return;
  b.set(doc(collection(db, 'schools', sid, 'logs')), {
    at: serverTimestamp(), uid: who.uid, name: who.name, act, target: cut(target, 80), detail: cut(detail, 300),
  });
}

// 신청 한 건을 가리키는 짧은 이름
export const bookingTarget = (bk) => `${bk.date?.slice(5).replace('-', '/')} ${bk.purpose || ''}`.trim();

// 최근 기록부터 n건. 다음 쪽은 앞 결과의 cursor 를 넘긴다.
export async function listLogs(sid, cursor = null, n = 50) {
  const parts = [collection(db, 'schools', sid, 'logs'), orderBy('at', 'desc')];
  if (cursor) parts.push(startAfter(cursor));
  parts.push(limit(n));
  const snap = await getDocs(query(...parts));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cursor: snap.docs.length === n ? snap.docs[snap.docs.length - 1] : null,
  };
}
