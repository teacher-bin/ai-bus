// 시작점: 로그인 상태와 주소에 따라 알맞은 화면을 그린다.
//  - 로그인 전: 주무관 로그인 화면, 또는 학교 링크(#/코드) 화면
//  - 로그인 후: 확인 메일 / 개설 신청 / 신청 상태 / 서비스 화면(셸)
import { watchAuth, isStaffAccount, logout } from './auth.js';
import { loadSession } from './data/session.js';
import { loadPositions } from './data/positions.js';
import { resolveLink, lastLink } from './data/staff.js';
import { renderLogin } from './pages/login.js';
import { renderSchoolLink } from './pages/school-link.js';
import { renderVerifyEmail, renderApply, renderPending, renderBlocked } from './pages/onboarding.js';
import { renderShell } from './shell.js';
import { transition } from './ui/dom.js';
import { toast } from './ui/toast.js';
import { bindPrivacyLinks } from './pages/privacy.js';

const root = document.getElementById('app');
bindPrivacyLinks(document); // 어느 화면에서든 [개인정보 처리방침] 버튼
let user = null;
let session = null;
let screen = null; // 지금 그려진 화면의 이름 (같은 화면을 다시 그리지 않기 위해)
let wasStaff = false;

function linkCode() {
  // 소문자로 쳐도 알아듣는다 (코드는 대문자로 저장)
  return location.hash.match(/^#\/([2-9a-hjkmnp-z]{6})$/i)?.[1].toUpperCase() || null;
}

function show(name, draw) {
  if (name === screen) return;
  const first = screen === null;
  screen = name;
  root.removeAttribute('aria-busy');
  if (first) draw();
  else transition(draw);
}

async function render() {
  const code = linkCode();
  await loadPositions(); // 직위 목록(최고관리자가 고친 것)을 먼저 받아 둔다. 실패하면 기본 목록

  if (!user) {
    if (code) {
      const link = await resolveLink(code).catch(() => null);
      show(`link:${code}`, () => renderSchoolLink(root, link));
    } else {
      show('login', () => renderLogin(root));
    }
    return;
  }

  if (!session) return;
  switch (session.state) {
    case 'verify-email':
      show('verify', () => renderVerifyEmail(root, session, reload));
      break;
    case 'apply':
      show('apply', () => renderApply(root, session, reload));
      break;
    case 'pending':
      show(`pending:${session.application?.status}`, () => renderPending(root, session, reload));
      break;
    case 'removed':
    case 'suspended':
    case 'staff-broken':
      show('blocked', () => renderBlocked(root, session));
      break;
    default:
      // 로그인한 뒤에는 학교 링크 주소를 서비스 첫 화면으로 바꿔 둔다
      if (code) history.replaceState(null, '', `${location.pathname}${location.search}#/`);
      show('shell', () => renderShell(root, session));
  }
}

async function reload() {
  if (!user) return;
  try {
    session = await loadSession(user);
  } catch {
    toast('정보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.', { type: 'error', duration: 6000 });
    return;
  }
  screen = null;
  render();
}

watchAuth(async (u) => {
  // 로그인 안 된 상태가 그대로면 다시 그리지 않는다.
  // (초기화 코드가 틀려 잠깐 만든 계정을 지운 경우 등 — 입력한 내용과 오류 문구를 지키기 위해)
  if (!u && !user && screen !== null) return;
  // 교직원이 로그아웃하면 자기 학교 링크 화면으로 돌아간다
  if (!u && wasStaff && !linkCode() && lastLink()) {
    history.replaceState(null, '', `${location.pathname}${location.search}#/${lastLink()}`);
  }
  user = u;
  wasStaff = isStaffAccount(u);
  session = null;
  screen = null;
  if (u) {
    try {
      session = await loadSession(u);
    } catch {
      toast('정보를 불러오지 못했습니다. 다시 로그인해 주세요.', { type: 'error', duration: 6000 });
      await logout();
      return;
    }
  }
  render();
});

// 로그인 전에는 주소(#/코드)에 따라 로그인 화면 ↔ 학교 링크 화면을 바꾼다.
// 로그인 후의 화면 이동은 셸(shell.js)이 맡는다.
window.addEventListener('hashchange', () => {
  if (!user) render();
});
