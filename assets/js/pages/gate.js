// 로그인 전·학교 소속 전 화면의 공통 틀: 왼쪽 소개 + 오른쪽 카드 (로그인 화면과 같은 배치)
import { brandHtml, SERVICE_NAME, SERVICE_EN, SYSTEM_NAME } from '../ui/brand.js';
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { contactHtml } from './privacy.js';

export function gate(root, { intro, card, deco = '' }) {
  document.title = `${SERVICE_NAME}(${SERVICE_EN}) | ${SYSTEM_NAME}`;
  root.className = '';
  root.innerHTML = `
    <div class="login">
      <div class="login__stage">
        <section class="login__intro" aria-label="안내">
          ${brandHtml({ variant: 'login' })}
          ${intro}
        </section>
        <section class="login__panel">
          ${deco}
          <div class="card login__card">${card}</div>
          <p class="login__legal"><button type="button" class="link-btn" data-privacy>개인정보 처리방침</button></p>
          <p class="login__contact">${contactHtml()}</p>
        </section>
      </div>
    </div>`;
  return root.querySelector('.login__card');
}

// 폼 안의 오류 문구 표시
export function showError(form, message) {
  let box = form.querySelector('.form__error');
  if (!box) {
    box = document.createElement('p');
    box.className = 'form__error';
    box.setAttribute('role', 'alert');
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.before(box);
    else form.append(box);
  }
  box.innerHTML = message ? `${icon('alert')}<span>${esc(message)}</span>` : '';
  box.hidden = !message;
}

// 버튼을 잠그고 작업이 끝나면 되돌린다
export async function busy(button, label, task) {
  const span = button.querySelector('span') || button;
  const original = span.textContent;
  button.disabled = true;
  span.textContent = label;
  try {
    return await task();
  } finally {
    button.disabled = false;
    span.textContent = original;
  }
}

export function field({ label, name, type = 'text', value = '', hint = '', attrs = '' }) {
  return `
    <label class="field">
      <span class="field__label">${label}</span>
      <input class="input" name="${name}" type="${type}" value="${esc(value)}" ${attrs}>
      ${hint ? `<span class="field__hint">${hint}</span>` : ''}
    </label>`;
}
