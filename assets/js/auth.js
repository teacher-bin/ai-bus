// 로그인
//  - 주무관: 구글 계정 또는 이메일·비밀번호 (이메일은 확인 메일 필수)
//  - 교직원: 학교 링크 + 아이디·비밀번호 (data/staff.js)
import { auth, googleProvider, appUrl } from './firebase.js';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';

// 내 PC(localhost)에서 ?preview 를 붙여 열면 로그인 없이 화면 뼈대를 미리 볼 수 있다.
// 실제 배포 주소에서는 동작하지 않는다.
export const isPreview =
  location.hostname === 'localhost' && new URLSearchParams(location.search).has('preview');

const previewUser = {
  uid: 'preview',
  displayName: '미리보기 사용자',
  email: 'preview@localhost',
  photoURL: null,
};

// 등록·초기화처럼 "계정 만들기 → 데이터 쓰기"가 이어지는 동안에는
// 로그인 상태 변화를 잠시 붙잡아 두어, 반쯤 만들어진 상태로 화면이 바뀌지 않게 한다.
let hold = null;
export function holdAuth(task) {
  hold = Promise.resolve().then(task);
  const done = hold.finally(() => { hold = null; });
  done.catch(() => {});
  return hold;
}

export function watchAuth(callback) {
  if (isPreview) {
    callback(previewUser);
    return () => {};
  }
  getRedirectResult(auth).catch(() => {});
  return onAuthStateChanged(auth, async () => {
    while (hold) await hold.catch(() => {});
    callback(auth.currentUser);
  });
}

export function isStaffAccount(user) {
  return /\.aibus\.invalid$/i.test(user?.email || '');
}

export function usesPassword(user) {
  return user?.providerData?.some((p) => p.providerId === 'password');
}

const messages = {
  'auth/unauthorized-domain': '이 주소는 로그인 허용 목록에 없습니다. Firebase 콘솔의 "승인된 도메인"을 확인해 주세요.',
  'auth/network-request-failed': '인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
  'auth/too-many-requests': '시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.',
  'auth/operation-not-allowed': '이 로그인 방식이 꺼져 있습니다. 최고관리자에게 문의해 주세요.',
  'auth/invalid-email': '이메일 주소 형식이 올바르지 않습니다.',
  'auth/email-already-in-use': '이미 가입된 이메일입니다. [로그인]에서 들어와 주세요.',
  'auth/weak-password': '비밀번호는 6자 이상이어야 합니다.',
  'auth/invalid-credential': '이메일 또는 비밀번호가 맞지 않습니다.',
  'auth/wrong-password': '이메일 또는 비밀번호가 맞지 않습니다.',
  'auth/user-not-found': '이메일 또는 비밀번호가 맞지 않습니다.',
  'auth/user-disabled': '사용이 중지된 계정입니다. 최고관리자에게 문의해 주세요.',
  'auth/missing-password': '비밀번호를 입력해 주세요.',
};

export function authError(err, fallback = '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.') {
  const e = new Error(messages[err?.code] || err?.friendly || fallback);
  e.code = err?.code;
  return e;
}

export async function signInWithGoogle() {
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
      return null;
    }
    if (err.code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw authError(err, '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

// ── 주무관 이메일 로그인 ─────────────────────────────
const verifySettings = () => ({ url: appUrl(), handleCodeInApp: false });

export async function signUpWithEmail(email, password, name) {
  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (name) await updateProfile(cred.user, { displayName: name.trim() });
    await sendEmailVerification(cred.user, verifySettings()).catch(() => {});
    return cred.user;
  } catch (err) {
    throw authError(err);
  }
}

export async function signInWithEmail(email, password) {
  try {
    return (await signInWithEmailAndPassword(auth, email.trim(), password)).user;
  } catch (err) {
    throw authError(err);
  }
}

export async function resendVerification() {
  try {
    await sendEmailVerification(auth.currentUser, verifySettings());
  } catch (err) {
    throw authError(err);
  }
}

export async function sendPasswordReset(email) {
  try {
    await sendPasswordResetEmail(auth, email.trim(), verifySettings());
  } catch (err) {
    // 가입되지 않은 주소인지 알려 주지 않는다(주소 확인 방지)
    if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') return;
    throw authError(err);
  }
}

// 확인 메일의 링크를 누른 뒤 [확인했어요]를 누르면 최신 상태를 다시 받아 온다
export async function refreshUser() {
  await auth.currentUser?.reload();
  await auth.currentUser?.getIdToken(true);
  return auth.currentUser;
}

export async function logout() {
  if (isPreview) {
    location.href = location.pathname;
    return;
  }
  await signOut(auth);
}
