// 교직원: 학교 링크 확인, 처음 등록, 아이디 로그인, 초기화 코드로 비밀번호 다시 정하기
import { auth, db } from '../firebase.js';
import { holdAuth, authError } from '../auth.js';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  deleteUser,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  doc, getDoc, collection, writeBatch, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { normalizeLoginId, encodeLoginId, staffEmail, LINK_CODE_RE } from './staff-id.js';
import { positionName } from './positions.js';

const LAST_LINK = 'aibus.lastLink';

export function rememberLink(code) {
  try { localStorage.setItem(LAST_LINK, code); } catch { /* 저장 불가 환경 무시 */ }
}
export function lastLink() {
  try { return localStorage.getItem(LAST_LINK); } catch { return null; }
}

// 링크 코드 → { code, schoolId, name, open } (없는 코드면 null)
export async function resolveLink(code) {
  if (!LINK_CODE_RE.test(code)) return null;
  const link = await getDoc(doc(db, 'links', code)).catch(() => null);
  if (!link?.exists()) return null;
  const schoolId = link.data().schoolId;
  const pub = await getDoc(doc(db, 'schoolPublic', schoolId)).catch(() => null);
  if (!pub?.exists()) return null;
  return { code, schoolId, name: pub.data().name, open: pub.data().open === true, suspended: pub.data().suspended === true };
}

async function loginEntry(schoolId, enc) {
  const snap = await getDoc(doc(db, 'schools', schoolId, 'logins', enc));
  return snap.exists() ? snap.data() : null;
}

function friendly(message) {
  const e = new Error(message);
  e.friendly = message;
  return e;
}

// 처음 등록: 계정 만들기 → 직원·아이디·소속 문서를 한 번에 쓰기 (실패하면 계정 지움)
export async function staffSignup(link, { name, positionId, loginId, password }) {
  const id = normalizeLoginId(loginId);
  const enc = encodeLoginId(id);
  return holdAuth(async () => {
    const entry = await loginEntry(link.schoolId, enc);
    if (entry && entry.memberId) throw friendly('이미 사용 중인 아이디입니다. 다른 아이디를 정해 주세요.');
    const gen = entry ? entry.gen + 1 : 0;

    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, staffEmail(enc, gen, link.code), password);
    } catch (err) {
      if (err.code === 'auth/email-already-in-use') throw friendly('이미 사용 중인 아이디입니다. 다른 아이디를 정해 주세요.');
      throw authError(err);
    }

    const uid = cred.user.uid;
    const memberRef = doc(collection(db, 'schools', link.schoolId, 'members'));
    const b = writeBatch(db);
    b.set(memberRef, {
      name, positionId, loginId: id, loginEnc: enc, role: 'member', uid, status: 'active',
      createdAt: serverTimestamp(), consentAt: serverTimestamp(),
    });
    const loginRef = doc(db, 'schools', link.schoolId, 'logins', enc);
    if (entry) b.update(loginRef, { memberId: memberRef.id, gen });
    else b.set(loginRef, { memberId: memberRef.id, gen });
    b.set(doc(db, 'users', uid), { kind: 'staff', schoolId: link.schoolId, memberId: memberRef.id, createdAt: serverTimestamp() });
    // 관리자에게 "새 직원 등록" 알림
    b.set(doc(collection(db, 'schools', link.schoolId, 'notices')), {
      to: 'managers', kind: 'member.join', bid: '', title: name, detail: `${positionName(positionId)} · 아이디 ${id}`,
      by: uid, byName: name, at: serverTimestamp(),
    });

    try {
      await b.commit();
    } catch (err) {
      await deleteUser(cred.user).catch(() => {});
      const pub = await getDoc(doc(db, 'schoolPublic', link.schoolId)).catch(() => null);
      if (pub?.exists() && pub.data().open !== true) {
        throw friendly('지금은 새 직원 등록이 닫혀 있습니다. 학교 운전주무관에게 문의해 주세요.');
      }
      throw friendly('등록하지 못했습니다. 아이디를 바꾸거나 잠시 후 다시 시도해 주세요.');
    }
    rememberLink(link.code);
    return cred.user;
  });
}

// 아이디 로그인
export async function staffLogin(link, { loginId, password }) {
  const enc = encodeLoginId(normalizeLoginId(loginId));
  const entry = await loginEntry(link.schoolId, enc).catch(() => null);
  if (!entry || !entry.memberId) throw friendly('아이디 또는 비밀번호가 맞지 않습니다.');
  try {
    const cred = await signInWithEmailAndPassword(auth, staffEmail(enc, entry.gen, link.code), password);
    rememberLink(link.code);
    return cred.user;
  } catch (err) {
    if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(err.code)) {
      throw friendly('아이디 또는 비밀번호가 맞지 않습니다.');
    }
    throw authError(err);
  }
}

// 관리자에게 받은 초기화 코드로 새 비밀번호 정하기
export async function staffReset(link, { loginId, resetCode, password }) {
  const enc = encodeLoginId(normalizeLoginId(loginId));
  return holdAuth(async () => {
    const entry = await loginEntry(link.schoolId, enc).catch(() => null);
    if (!entry || !entry.memberId) throw friendly('등록되지 않은 아이디입니다.');
    const gen = entry.gen + 1;

    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, staffEmail(enc, gen, link.code), password);
    } catch (err) {
      if (err.code === 'auth/email-already-in-use') {
        throw friendly('조금 전에 시도한 초기화가 처리 중입니다. 관리자에게 새 초기화 코드를 받아 다시 해 주세요.');
      }
      throw authError(err);
    }

    const uid = cred.user.uid;
    const b = writeBatch(db);
    b.update(doc(db, 'schools', link.schoolId, 'logins', enc), { gen });
    b.update(doc(db, 'schools', link.schoolId, 'members', entry.memberId), { uid, lastReset: resetCode });
    b.set(doc(db, 'users', uid), { kind: 'staff', schoolId: link.schoolId, memberId: entry.memberId, createdAt: serverTimestamp() });
    b.delete(doc(db, 'schools', link.schoolId, 'resets', entry.memberId));
    try {
      await b.commit();
    } catch {
      await deleteUser(cred.user).catch(() => {});
      throw friendly('초기화 코드가 맞지 않거나 시간이 지났습니다. 관리자에게 코드를 다시 받아 주세요.');
    }
    rememberLink(link.code);
    return cred.user;
  });
}
