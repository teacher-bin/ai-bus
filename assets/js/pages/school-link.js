// 학교 링크 화면 (#/코드) — 교직원 로그인 / 처음 등록 / 초기화 코드로 비밀번호 다시 정하기
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { staffLogin, staffSignup, staffReset, rememberLink } from '../data/staff.js';
import { loginIdProblem, passwordProblem, normalizeLoginId } from '../data/staff-id.js';
import { positionOptions } from '../data/positions.js';
import { appUrl } from '../firebase.js';
import { gate, showError, busy, field } from './gate.js';
import { consentHtml } from './privacy.js';

const ID_HINT = '한글·영문·숫자 2~20자 (예: 김하동, kimhd, 김하동2)';
const PW_HINT = '6자 이상, 숫자만도 됩니다 (123456 같은 쉬운 번호는 안 돼요)';

function intro(link) {
  return `
    <p class="login__eyebrow">${icon('school')}<span>우리 학교 통학버스</span></p>
    <h1 class="login__title"><span class="grad-text">${esc(link.name)}</span><br>배차 신청</h1>
    <p class="login__lead">
      처음 한 번만 <b>직위·성명·아이디·비밀번호</b>를 정하면<br>
      가입 승인 없이 바로 버스를 신청할 수 있어요.
    </p>
    <ol class="login__steps">
      <li><span>1</span>처음 한 번 아이디 만들기</li>
      <li><span>2</span>달력에서 신청</li>
      <li><span>3</span>주무관 승인</li>
    </ol>`;
}

export function renderSchoolLink(root, link, initialMode = 'login') {
  if (!link) {
    gate(root, {
      intro: `<h1 class="login__title login__title--sm">링크를<br><span class="grad-text">확인해 주세요</span></h1>
              <p class="login__lead">주소가 잘못되었거나 없는 학교 링크입니다.</p>`,
      card: `
        <div class="state-icon state-icon--warn">${icon('link')}</div>
        <h2>없는 학교 링크입니다</h2>
        <p>학교 운전주무관이 공유한 링크를 다시 눌러 주세요. 주소 끝의 영문·숫자 6글자가 정확해야 합니다.</p>
        <div class="stack"><a class="btn btn--soft btn--block" href="${esc(appUrl('#/'))}"><span>처음 화면으로</span></a></div>`,
    });
    return;
  }
  rememberLink(link.code);

  const card = gate(root, { intro: intro(link), card: '' });

  const draw = (mode) => {
    const tabs = `
      <div class="seg" role="tablist" aria-label="들어가는 방법">
        <button type="button" role="tab" class="seg__btn ${mode === 'login' ? 'is-on' : ''}" data-mode="login" aria-selected="${mode === 'login'}">로그인</button>
        <button type="button" role="tab" class="seg__btn ${mode === 'signup' ? 'is-on' : ''}" data-mode="signup" aria-selected="${mode === 'signup'}">처음이에요</button>
      </div>`;

    if (mode === 'login') {
      card.innerHTML = `
        <h2>${esc(link.name)}</h2>
        <p>아이디와 비밀번호로 들어오세요.</p>
        ${tabs}
        <form class="form" novalidate>
          ${field({ label: '아이디', name: 'loginId', attrs: 'autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" required' })}
          ${field({ label: '비밀번호', name: 'password', type: 'password', attrs: 'autocomplete="current-password" required' })}
          <button type="submit" class="btn btn--primary btn--lg btn--block"><span>로그인</span></button>
          <button type="button" class="link-btn" data-mode="reset">비밀번호를 잊었어요</button>
        </form>`;
    } else if (mode === 'signup') {
      card.innerHTML = link.open && !link.suspended
        ? `
        <h2>처음 오셨나요?</h2>
        <p>한 번만 정하면 다음부터는 아이디로 바로 들어옵니다.</p>
        ${tabs}
        <form class="form" novalidate>
          <div class="form__row">
            <label class="field">
              <span class="field__label">직위</span>
              <select class="select" name="position" required>${positionOptions()}</select>
            </label>
            ${field({ label: '성명', name: 'name', attrs: 'autocomplete="name" maxlength="20" required' })}
          </div>
          ${field({ label: '아이디', name: 'loginId', hint: ID_HINT, attrs: 'autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" required' })}
          <div class="form__row form__row--even">
            ${field({ label: '비밀번호', name: 'password', type: 'password', attrs: 'autocomplete="new-password" required' })}
            ${field({ label: '비밀번호 확인', name: 'password2', type: 'password', attrs: 'autocomplete="new-password" required' })}
          </div>
          <p class="field__hint">${PW_HINT}</p>
          ${consentHtml('staff')}
          <label class="check">
            <input type="checkbox" name="consent">
            <span>위와 같이 개인정보를 수집·이용하는 데 동의합니다. (필수)</span>
          </label>
          <button type="submit" class="btn btn--primary btn--lg btn--block"><span>아이디 만들고 시작하기</span></button>
        </form>`
        : `
        <h2>처음 오셨나요?</h2>
        ${tabs}
        <div class="notice-box notice-box--warn">${icon('alert')}<span>${link.suspended
          ? '이 학교는 지금 <b>운영이 잠시 중지</b>되어 새 직원을 받지 않습니다.'
          : '지금은 <b>새 직원 등록이 닫혀 있습니다.</b> 학교 운전주무관에게 등록을 열어 달라고 요청해 주세요.'}</span></div>`;
    } else {
      card.innerHTML = `
        <h2>비밀번호 다시 정하기</h2>
        <p>운전주무관(또는 부관리자)에게 <b>초기화 코드 6자리</b>를 받아 입력하세요.</p>
        <form class="form" novalidate>
          ${field({ label: '아이디', name: 'loginId', attrs: 'autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="20" required' })}
          ${field({ label: '초기화 코드', name: 'code', attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="예: 482913" required', hint: '받은 뒤 24시간 안에, 한 번만 쓸 수 있어요' })}
          ${field({ label: '새 비밀번호', name: 'password', type: 'password', hint: PW_HINT, attrs: 'autocomplete="new-password" required' })}
          ${field({ label: '새 비밀번호 확인', name: 'password2', type: 'password', attrs: 'autocomplete="new-password" required' })}
          <button type="submit" class="btn btn--primary btn--lg btn--block"><span>새 비밀번호로 로그인</span></button>
          <button type="button" class="link-btn" data-mode="login">로그인으로 돌아가기</button>
        </form>`;
    }

    card.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => draw(b.dataset.mode)));
    const form = card.querySelector('form');
    if (!form) return;
    form.querySelector('input')?.focus({ preventScroll: true });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(mode, form);
    });
  };

  const submit = async (mode, form) => {
    const btn = form.querySelector('[type="submit"]');
    const loginId = normalizeLoginId(form.loginId.value);

    if (mode === 'login') {
      if (!loginId || !form.password.value) return showError(form, '아이디와 비밀번호를 입력해 주세요.');
      showError(form, '');
      return busy(btn, '로그인하는 중…', () =>
        staffLogin(link, { loginId, password: form.password.value }).catch((err) => showError(form, err.message)));
    }

    const pw = form.password.value;
    const idProblem = loginIdProblem(loginId);
    if (mode === 'signup') {
      if (!form.position.value) return showError(form, '직위를 골라 주세요.');
      if (!form.name.value.trim()) return showError(form, '성명을 입력해 주세요.');
    }
    if (idProblem) return showError(form, idProblem);
    if (mode === 'reset' && !/^\d{6}$/.test(form.code.value.replace(/\s/g, ''))) {
      return showError(form, '초기화 코드 6자리 숫자를 입력해 주세요.');
    }
    const pwProblem = passwordProblem(pw, loginId);
    if (pwProblem) return showError(form, pwProblem);
    if (pw !== form.password2.value) return showError(form, '비밀번호 확인이 맞지 않습니다.');
    if (mode === 'signup' && !form.consent.checked) return showError(form, '개인정보 수집·이용에 동의해 주세요.');
    showError(form, '');

    if (mode === 'signup') {
      return busy(btn, '만드는 중…', async () => {
        try {
          await staffSignup(link, { name: form.name.value.trim(), positionId: form.position.value, loginId, password: pw });
          toast(`환영합니다! 다음부터는 아이디 "${loginId}"로 들어오세요.`, { type: 'success', duration: 6000 });
        } catch (err) {
          showError(form, err.message);
        }
      });
    }
    return busy(btn, '바꾸는 중…', async () => {
      try {
        await staffReset(link, { loginId, resetCode: form.code.value.replace(/\s/g, ''), password: pw });
        toast('새 비밀번호로 바꿨습니다.', { type: 'success' });
      } catch (err) {
        showError(form, err.message);
      }
    });
  };

  draw(initialMode);
}
