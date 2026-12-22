// 로그인한 사람이 누구인지(주무관/교직원/최고관리자), 어느 학교의 어떤 등급인지 불러온다.
import { db } from '../firebase.js';
import { isPreview, isStaffAccount, usesPassword } from '../auth.js';
import {
  doc, getDoc, getDocs, collection, query, where,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

/**
 * @returns {Promise<{
 *   user, isSuper: boolean, profile: object|null, member: object|null, school: object|null,
 *   role: 'admin'|'subadmin'|'member'|null, application: object|null,
 *   state: 'preview'|'verify-email'|'staff-broken'|'removed'|'suspended'|'apply'|'pending'|'ready'
 * }>}
 */
export async function loadSession(user) {
  const s = { user, isSuper: false, profile: null, member: null, school: null, role: null, application: null, state: 'apply' };

  if (isPreview) {
    s.state = 'preview';
    s.role = 'admin';
    s.isSuper = true;
    s.member = { name: user.displayName };
    return s;
  }

  // 이메일로 가입한 주무관은 확인 메일의 링크를 눌러야 다음으로 진행
  if (!isStaffAccount(user) && usesPassword(user) && !user.emailVerified) {
    s.state = 'verify-email';
    return s;
  }

  const [superSnap, profileSnap] = await Promise.all([
    getDoc(doc(db, 'config/superAdmins')).catch(() => null),
    getDoc(doc(db, 'users', user.uid)).catch(() => null),
  ]);
  s.isSuper = !!superSnap?.exists();
  s.profile = profileSnap?.exists() ? profileSnap.data() : null;

  if (s.profile?.schoolId) {
    const sid = s.profile.schoolId;
    const [memberSnap, schoolSnap] = await Promise.all([
      getDoc(doc(db, 'schools', sid, 'members', s.profile.memberId)).catch(() => null),
      getDoc(doc(db, 'schools', sid)).catch(() => null),
    ]);
    const member = memberSnap?.exists() ? memberSnap.data() : null;
    if (member && member.status === 'active' && member.uid === user.uid && schoolSnap?.exists()) {
      s.member = { id: s.profile.memberId, ...member };
      s.school = { id: sid, ...schoolSnap.data() };
      s.role = member.role;
      // 최고관리자가 운영을 멈춘 학교 (결정 C) — 안내 화면만 보인다
      s.state = s.school.status === 'suspended' && !s.isSuper ? 'suspended' : 'ready';
      return s;
    }
    if (member?.leftBy) s.leftBy = member.leftBy; // 예: 'handover' (권한 인계로 학교에서 빠짐)
    s.state = s.isSuper ? 'ready' : 'removed';
    return s;
  }

  if (isStaffAccount(user)) {
    // 계정만 만들어지고 등록이 끝나지 않은 경우(중간에 창을 닫음 등)
    s.state = 'staff-broken';
    return s;
  }

  // 주무관: 개설 신청 상태 확인
  const apps = await getDocs(query(collection(db, 'applications'), where('uid', '==', user.uid))).catch(() => null);
  const app = apps?.docs[0];
  s.application = app ? { id: app.id, ...app.data() } : null;
  if (s.isSuper) s.state = 'ready';
  else if (s.application) s.state = 'pending';
  else s.state = 'apply';
  return s;
}

export function displayName(s) {
  return s.member?.name || s.profile?.name || s.user?.displayName || '이름 없음';
}

export function displaySub(s) {
  if (s.member?.loginId) return `아이디 ${s.member.loginId}`;
  return s.user?.email || '';
}
