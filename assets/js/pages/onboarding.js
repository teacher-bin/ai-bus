// 로그인 뒤, 학교에 들어가기 전 화면들
//  - 확인 메일 기다리기 (이메일 가입 주무관)
//  - 학교 버스 개설 신청 / 신청 상태
//  - 등록이 끝나지 않았거나 삭제된 계정 안내
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { logout, resendVerification, refreshUser } from '../auth.js';
import { loadDirectory, openedSchoolIds, applyForSchool, cancelApplication } from '../data/schools.js';
import { positionOptions } from '../data/positions.js';
import { lastLink } from '../data/staff.js';
import { appUrl } from '../firebase.js';
import { consentHtml } from './privacy.js';
import { gate, showError, busy, field } from './gate.js';

const logoutBtn = `<button type="button" class="link-btn" data-action="logout">다른 계정으로 로그인</button>`;

function bindLogout(card) {
  card.querySelector('[data-action="logout"]')?.addEventListener('click', () => logout());
}

function introBlock(title, lead) {
  return `<h1 class="login__title login__title--sm">${title}</h1><p class="login__lead">${lead}</p>`;
}

// ── 확인 메일 ────────────────────────────────────────
export function renderVerifyEmail(root, session, reload) {
  const card = gate(root, {
    intro: introBlock('메일함을<br><span class="grad-text">확인해 주세요</span>', '가입한 주소가 본인 메일인지 확인한 뒤 학교 버스를 개설할 수 있습니다.'),
    card: `
      <div class="state-icon">${icon('mail')}</div>
      <h2>확인 메일을 보냈습니다</h2>
      <p><b>${esc(session.user.email)}</b> 로 보낸 메일의 링크를 누른 뒤, 아래 [확인했어요]를 눌러 주세요.</p>
      <div class="notice-box">${icon('info')}<span>메일이 안 보이면 <b>스팸함</b>을 확인해 주세요. 보내는 주소는 noreply@…firebaseapp.com 입니다.</span></div>
      <div class="stack">
        <button type="button" class="btn btn--primary btn--lg btn--block" data-action="checked"><span>확인했어요</span></button>
        <button type="button" class="btn btn--soft btn--block" data-action="resend"><span>확인 메일 다시 보내기</span></button>
        ${logoutBtn}
      </div>`,
  });
  bindLogout(card);
  card.querySelector('[data-action="checked"]').addEventListener('click', (e) =>
    busy(e.currentTarget, '확인하는 중…', async () => {
      const u = await refreshUser();
      if (u?.emailVerified) reload();
      else toast('아직 확인되지 않았습니다. 메일 속 링크를 누른 뒤 다시 눌러 주세요.', { type: 'error' });
    }),
  );
  card.querySelector('[data-action="resend"]').addEventListener('click', (e) =>
    busy(e.currentTarget, '보내는 중…', async () => {
      try {
        await resendVerification();
        toast('확인 메일을 다시 보냈습니다.', { type: 'success' });
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    }),
  );
}

// ── 개설 신청 ────────────────────────────────────────
export async function renderApply(root, session, reload) {
  const card = gate(root, {
    intro: introBlock(
      '우리 학교 버스<br><span class="grad-text">개설 신청</span>',
      '학교를 고르고 신청하면 최고관리자(하동교육지원청)가 확인 후 열어 드립니다.<br>열리면 <b>공유 링크</b>로 교직원을 초대할 수 있어요.',
    ) + `
      <ol class="login__steps">
        <li><span>1</span>학교 고르기</li>
        <li><span>2</span>최고관리자 승인</li>
        <li><span>3</span>링크로 교직원 초대</li>
      </ol>`,
    card: `
      <h2>개설 신청</h2>
      <p>운전주무관(학교관리자) 정보를 확인해 주세요.</p>
      <form class="form" novalidate>
        <div class="field">
          <span class="field__label" id="school-label">학교</span>
          <div class="school-pick" data-slot="school"><div class="spinner"></div></div>
          <input type="hidden" name="school">
        </div>
        <div class="form__row form__row--even">
          ${field({ label: '이름', name: 'name', value: session.profile?.name || session.user.displayName || '', attrs: 'maxlength="20" autocomplete="name"' })}
          <label class="field">
            <span class="field__label">직위</span>
            <select class="select" name="position">${positionOptions('officer')}</select>
          </label>
        </div>
        ${consentHtml('officer')}
        <label class="check">
          <input type="checkbox" name="consent">
          <span>위와 같이 개인정보를 수집·이용하는 데 동의합니다. (필수)</span>
        </label>
        <button type="submit" class="btn btn--primary btn--lg btn--block"><span>개설 신청</span></button>
        <p class="field__hint">버스·운전자 정보는 개설 뒤 [버스·근무 관리]에서 등록합니다.</p>
      </form>
      <div class="stack">${logoutBtn}</div>`,
  });
  bindLogout(card);

  const form = card.querySelector('form');
  const box = card.querySelector('[data-slot="school"]');
  const [all, opened] = await Promise.all([loadDirectory(), openedSchoolIds().catch(() => new Set())]);
  let query = '';

  // 고르기 전: 검색칸 + 학교 목록 / 고른 뒤: 그 학교 하나만 보여 주고 [다시 고르기]
  const drawList = () => {
    form.school.value = '';
    if (all.length === 0) {
      box.innerHTML = '<p class="school-pick__empty">관내 학교 목록을 아직 불러오지 않았습니다. 최고관리자에게 문의해 주세요.</p>';
      return;
    }
    box.innerHTML = `
      <input class="input" type="search" placeholder="학교 이름으로 찾기" autocomplete="off" aria-labelledby="school-label" value="${esc(query)}">
      <div class="school-list" role="listbox" aria-labelledby="school-label"></div>
      <span class="field__hint">하동 관내 ${all.length}개 학교 중 하나를 눌러 고르세요 · 이미 운영 중인 학교는 고를 수 없습니다.</span>`;
    const input = box.querySelector('input');
    const list = box.querySelector('.school-list');
    const fill = () => {
      const q = query.replace(/\s/g, '');
      const found = all.filter((s) => !q || s.name.includes(q));
      const kinds = [...new Set(found.map((s) => s.kind))];
      list.innerHTML = kinds.map((kind) => `
        <p class="school-list__group">${esc(kind)}</p>
        ${found.filter((s) => s.kind === kind).map((s) => opened.has(s.code)
          ? `<div class="school-opt is-off" aria-disabled="true"><b>${esc(s.name)}</b><span class="badge">운영 중</span></div>`
          : `<button type="button" class="school-opt" role="option" aria-selected="false" data-code="${esc(s.code)}"><b>${esc(s.name)}</b><small>${esc(s.address.replace(/^경상남도\s*/, ''))}</small></button>`).join('')}`).join('')
        || '<p class="school-pick__empty">찾는 학교가 없습니다. 이름을 다시 확인해 주세요.</p>';
      list.querySelectorAll('[data-code]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.code)));
    };
    input.addEventListener('input', () => { query = input.value; fill(); });
    // 검색칸에서 Enter: 결과가 하나면 그 학교를 고르고, 아니면 신청서를 보내지 않는다
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const only = list.querySelectorAll('[data-code]');
      if (only.length === 1) pick(only[0].dataset.code);
    });
    fill();
  };

  const pick = (code) => {
    const s = all.find((x) => x.code === code);
    form.school.value = code;
    showError(form, '');
    box.innerHTML = `
      <div class="school-picked" role="status">
        <span class="school-picked__icon">${icon('check')}</span>
        <div class="school-picked__text">
          <small>선택한 학교</small>
          <b>${esc(s.name)}</b>
          <span>${esc(s.kind)}${s.address ? ` · ${esc(s.address.replace(/^경상남도\s*/, ''))}` : ''}</span>
        </div>
        <button type="button" class="btn btn--soft school-picked__again" data-action="repick"><span>다시 고르기</span></button>
      </div>`;
    box.querySelector('[data-action="repick"]').addEventListener('click', () => {
      query = ''; // 다시 고를 때는 전체 목록부터
      drawList();
      box.querySelector('input')?.focus();
    });
  };

  drawList();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const school = all.find((s) => s.code === form.school.value);
    const name = form.name.value.trim();
    if (!school) return showError(form, '학교 목록에서 학교를 눌러 골라 주세요.');
    if (!name) return showError(form, '이름을 입력해 주세요.');
    if (!form.position.value) return showError(form, '직위를 골라 주세요.');
    if (!form.consent.checked) return showError(form, '개인정보 수집·이용에 동의해 주세요.');
    showError(form, '');
    await busy(form.querySelector('[type="submit"]'), '신청하는 중…', async () => {
      try {
        await applyForSchool(session.user, { school, name, positionId: form.position.value });
        toast('개설 신청을 보냈습니다.', { type: 'success' });
        reload();
      } catch (err) {
        showError(form, err.message);
      }
    });
  });
}

// ── 신청 상태 ────────────────────────────────────────
export function renderPending(root, session, reload) {
  const a = session.application;
  const rejected = a.status === 'rejected';
  const card = gate(root, {
    intro: introBlock(
      rejected ? '개설 신청이<br><span class="grad-text">반려되었습니다</span>' : '개설 신청을<br><span class="grad-text">확인하고 있어요</span>',
      rejected ? '사유를 확인하고 다시 신청해 주세요.' : '최고관리자(하동교육지원청)가 확인하면 바로 이용할 수 있습니다. 이 화면을 새로고침하거나 나중에 다시 로그인해 보세요.',
    ),
    card: `
      <div class="state-icon ${rejected ? 'state-icon--warn' : ''}">${icon(rejected ? 'alert' : 'clock')}</div>
      <h2>${esc(a.schoolName)}</h2>
      <p>${rejected ? '반려됨' : '승인 대기 중'} · 신청자 ${esc(a.name)}</p>
      ${rejected && a.reason ? `<div class="notice-box">${icon('info')}<span>${esc(a.reason)}</span></div>` : ''}
      <div class="stack">
        ${rejected
          ? '<button type="button" class="btn btn--primary btn--lg btn--block" data-action="again"><span>다시 신청하기</span></button>'
          : '<button type="button" class="btn btn--soft btn--lg btn--block" data-action="refresh"><span>승인되었는지 확인</span></button>'}
        <button type="button" class="btn btn--ghost btn--block" data-action="cancel"><span>${rejected ? '신청 기록 지우기' : '신청 취소하고 학교 다시 고르기'}</span></button>
        ${logoutBtn}
      </div>`,
  });
  bindLogout(card);
  card.querySelector('[data-action="refresh"]')?.addEventListener('click', () => reload());
  const cancel = async (btn) =>
    busy(btn, '처리 중…', async () => {
      try {
        await cancelApplication(a.schoolId);
        reload();
      } catch (err) {
        toast('처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
      }
    });
  card.querySelector('[data-action="cancel"]').addEventListener('click', (e) => {
    if (!rejected && !confirm(`${a.schoolName} 개설 신청을 취소할까요?\n취소하면 학교를 다시 골라 새로 신청할 수 있습니다.`)) return;
    cancel(e.currentTarget);
  });
  card.querySelector('[data-action="again"]')?.addEventListener('click', (e) => cancel(e.currentTarget));
}

// ── 이용할 수 없는 계정 ─────────────────────────────
export function renderBlocked(root, session) {
  const removed = session.state === 'removed';
  const handedOver = removed && session.leftBy === 'handover';
  const link = lastLink();
  if (session.state === 'suspended') {
    const reason = session.school?.suspendReason;
    const c = gate(root, {
      intro: introBlock('운영이 잠시<br><span class="grad-text">중지되었습니다</span>',
        `${esc(session.school?.name || '')}의 통학버스 배차 서비스 운영이 잠시 멈춰 있습니다. 신청·직원 자료는 그대로 보관되어 있습니다.`),
      card: `
        <div class="state-icon state-icon--warn">${icon('pause')}</div>
        <h2>운영 중지</h2>
        ${reason ? `<p class="notice-box">${icon('info')}<span>${esc(reason)}</span></p>` : ''}
        <p>운영이 다시 시작되면 같은 아이디로 그대로 이용할 수 있습니다. 궁금한 점은 하동교육지원청 담당자에게 문의해 주세요.</p>
        <div class="stack">${logoutBtn}</div>`,
    });
    bindLogout(c);
    return;
  }
  const card = gate(root, {
    intro: handedOver
      ? introBlock('권한 인계를<br><span class="grad-text">마쳤습니다</span>',
        '학교관리자 권한을 후임자에게 넘기고 이 학교에서 빠졌습니다. 그동안 수고 많으셨습니다.')
      : introBlock('이용할 수 없는<br><span class="grad-text">계정입니다</span>', removed
        ? '학교 관리자가 이 계정을 직원 목록에서 삭제했습니다.'
        : '등록이 끝나지 않은 계정입니다. 학교 링크에서 처음부터 다시 등록해 주세요.'),
    card: handedOver ? `
      <div class="state-icon">${icon('check')}</div>
      <h2>인계 완료</h2>
      <p>새 학교로 옮기셨다면 그 학교의 공유 링크로 가입해 주세요. 그 학교 관리자에게서 다시 인계를 받을 수 있습니다.</p>
      <div class="stack">${logoutBtn}</div>` : `
      <div class="state-icon state-icon--warn">${icon('alert')}</div>
      <h2>${removed ? '삭제된 계정' : '등록이 끝나지 않았어요'}</h2>
      <p>학교 운전주무관에게 문의해 주세요.</p>
      <div class="stack">
        ${link ? `<a class="btn btn--primary btn--lg btn--block" href="${esc(appUrl(`#/${link}`))}" data-action="logout"><span>학교 링크로 돌아가기</span></a>` : ''}
        ${logoutBtn}
      </div>`,
  });
  bindLogout(card);
}
