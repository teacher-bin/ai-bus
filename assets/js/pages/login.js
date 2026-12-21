// 주무관 로그인 화면 — 구글 또는 이메일 (교직원은 학교 링크로 들어온다)
import { icon, googleLogo } from '../ui/icons.js';
import { SERVICE_TAGLINE } from '../ui/brand.js';
import { signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset } from '../auth.js';
import { toast } from '../ui/toast.js';
import { gate, showError, busy, field } from './gate.js';

const intro = `
  <h1 class="login__title">우리 학교 버스,<br><span class="grad-text">신청부터 운행까지</span><br>한 화면에서</h1>
  <p class="login__lead">
    <strong>${SERVICE_TAGLINE}.</strong><br>
    달력에서 날짜를 고르면 신청이 끝나고,<br>운전주무관의 승인 현황을 모두가 함께 봅니다.
  </p>
  <ol class="login__steps">
    <li><span>1</span>날짜를 눌러 신청</li>
    <li><span>2</span>운전주무관 승인</li>
    <li><span>3</span>모두가 현황 공유</li>
  </ol>`;

const deco = `
  <div class="hero hero--mini" aria-hidden="true">
    ${icon('bus')}
    <div class="hero__tag">다음 운행 <span class="hero__dday">D-2</span></div>
    <h3 class="hero__title">4학년 문화체험</h3>
    <div class="route">
      <div class="route__pt"><b>09:00</b><span>학교 출발</span></div>
      <div class="route__line">${icon('bus')}</div>
      <div class="route__pt route__pt--end"><b>10:10</b><span>진주 도착</span></div>
    </div>
  </div>
  <div class="card login__chip" aria-hidden="true">
    <span class="kpi__icon kpi__icon--pending">${icon('clock')}</span>
    <div><small>승인 대기</small><b>3건</b></div>
  </div>`;

export function renderLogin(root) {
  const card = gate(root, {
    intro,
    deco,
    card: `
      <h2>시작하기</h2>
      <p>학교 운전주무관(학교관리자) 로그인입니다.</p>

      <button type="button" class="btn btn--lg btn--block btn--google" data-action="google">
        ${googleLogo}<span>Google 계정으로 계속하기</span>
      </button>

      <div class="divider"><span>또는 이메일로</span></div>

      <div class="seg" role="tablist" aria-label="이메일 로그인 방식">
        <button type="button" role="tab" class="seg__btn is-on" data-mode="in" aria-selected="true">로그인</button>
        <button type="button" role="tab" class="seg__btn" data-mode="up" aria-selected="false">처음 가입</button>
      </div>

      <form class="form" novalidate>
        <div class="form__up" hidden>${field({ label: '이름', name: 'name', attrs: 'autocomplete="name" maxlength="20"' })}</div>
        ${field({ label: '이메일', name: 'email', type: 'email', attrs: 'autocomplete="email" required' })}
        <div class="form__pw">
          ${field({ label: '비밀번호', name: 'password', type: 'password', attrs: 'autocomplete="current-password" required' })}
          <div class="form__up" hidden>${field({ label: '비밀번호 확인', name: 'password2', type: 'password', attrs: 'autocomplete="new-password"' })}</div>
        </div>
        <p class="field__hint form__up" hidden>비밀번호는 6자 이상</p>
        <button type="submit" class="btn btn--primary btn--lg btn--block"><span>로그인</span></button>
        <button type="button" class="link-btn" data-action="forgot">비밀번호를 잊었어요</button>
      </form>

      <div class="login__hint">
        <div><span class="login__hint-icon">${icon('users')}</span><p><strong>교직원이신가요?</strong><br>따로 가입하지 않아도 됩니다. 학교 운전주무관이 공유한 <b>우리 학교 링크</b>로 들어오세요.</p></div>
      </div>
      <p class="login__foot">로그인하면 이름·이메일 등 꼭 필요한 정보만 사용합니다.</p>`,
  });

  const form = card.querySelector('form');
  let mode = 'in';

  card.querySelectorAll('.seg__btn').forEach((b) =>
    b.addEventListener('click', () => {
      mode = b.dataset.mode;
      card.classList.toggle('is-signup', mode === 'up');
      card.querySelectorAll('.seg__btn').forEach((x) => {
        x.classList.toggle('is-on', x === b);
        x.setAttribute('aria-selected', String(x === b));
      });
      form.querySelectorAll('.form__up').forEach((el) => { el.hidden = mode !== 'up'; });
      form.querySelector('[type="submit"] span').textContent = mode === 'up' ? '가입하고 확인 메일 받기' : '로그인';
      form.querySelector('[data-action="forgot"]').hidden = mode === 'up';
      form.password.autocomplete = mode === 'up' ? 'new-password' : 'current-password';
      showError(form, '');
    }),
  );

  card.querySelector('[data-action="google"]').addEventListener('click', (e) =>
    busy(e.currentTarget, '로그인 창을 여는 중…', () =>
      signInWithGoogle().catch((err) => toast(err.message, { type: 'error', duration: 5000 })),
    ),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const pw = form.password.value;
    if (!email) return showError(form, '이메일을 입력해 주세요.');
    if (mode === 'up') {
      if (!form.name.value.trim()) return showError(form, '이름을 입력해 주세요.');
      if (pw.length < 6) return showError(form, '비밀번호는 6자 이상이어야 합니다.');
      if (pw !== form.password2.value) return showError(form, '비밀번호 확인이 맞지 않습니다.');
    }
    showError(form, '');
    const btn = form.querySelector('[type="submit"]');
    await busy(btn, mode === 'up' ? '가입하는 중…' : '로그인하는 중…', async () => {
      try {
        if (mode === 'up') await signUpWithEmail(email, pw, form.name.value.trim());
        else await signInWithEmail(email, pw);
      } catch (err) {
        showError(form, err.message);
      }
    });
  });

  form.querySelector('[data-action="forgot"]').addEventListener('click', async (e) => {
    const email = form.email.value.trim();
    if (!email) {
      showError(form, '비밀번호를 다시 정할 이메일을 위 칸에 입력한 뒤 눌러 주세요.');
      form.email.focus();
      return;
    }
    await busy(e.currentTarget, '보내는 중…', async () => {
      try {
        await sendPasswordReset(email);
        showError(form, '');
        toast(`${email} 로 비밀번호 재설정 메일을 보냈습니다. 메일이 안 보이면 스팸함을 확인해 주세요.`, { type: 'success', duration: 7000 });
      } catch (err) {
        showError(form, err.message);
      }
    });
  });
}
