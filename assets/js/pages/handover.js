// 학교관리자 권한 인계 화면
//  - 학교관리자: 직원 관리 → [관리자 권한 인계] → 후임자 고르기 (openHandoverRequest)
//  - 접속할 때(checkHandover):
//      후임자 → 인수인계 팝업 [수락]·[거절]·[나중에]
//      기존 관리자 → 요청 중 안내 띠(남은 날, [요청 취소]) / 결과 안내 한 번
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { positionName } from '../data/positions.js';
import {
  HANDOVER_DAYS, handoverOf, requestHandover, cancelHandover, acceptHandover, rejectHandover,
} from '../data/handover.js';

const ROLE_LABEL = { subadmin: '부관리자', member: '교직원' };

// 후임자 고르기 (members: 학교 직원 목록)
export async function openHandoverRequest(session, members) {
  const pick = members.filter((m) => m.id !== session.member.id && ['member', 'subadmin'].includes(m.role));
  if (!pick.length) {
    toast('인계할 직원이 없습니다. 후임자가 먼저 학교 링크로 가입해야 합니다.', { type: 'error', duration: 5000 });
    return false;
  }
  const done = await openDialog({
    title: '관리자 권한 인계',
    className: 'dlg--handover',
    body: `
      <p class="ho__lead">학교관리자 권한을 넘겨받을 직원을 고르세요. 후임자가 접속하면 인수인계 창이 뜨고, <b>수락하는 순간</b> 넘어갑니다.</p>
      <label class="members__search ho__search">${icon('user')}<input class="input" type="search" name="q" placeholder="성명·아이디로 찾기" autocomplete="off"></label>
      <div class="pick ho__pick" role="radiogroup" aria-label="후임자">
        ${pick.map((m) => `
          <label class="pick__item" data-q="${esc(`${m.name} ${m.loginId || ''} ${positionName(m.positionId)}`.toLowerCase())}">
            <input type="radio" name="to" value="${esc(m.id)}">
            <span class="pick__text"><b>${esc(m.name)}</b><small>${esc(positionName(m.positionId))}${m.loginId ? ` · ${esc(m.loginId)}` : ''} · ${ROLE_LABEL[m.role]}</small></span>
          </label>`).join('')}
      </div>
      <label class="check ho__stay"><input type="checkbox" name="stay"><span>인계한 뒤에도 이 학교 <b>일반 교직원</b>으로 남기<small>체크하지 않으면 인계와 함께 학교에서 빠집니다(다른 학교로 옮길 때).</small></span></label>
      <ul class="dlg__list">
        <li>배차 기록·버스·직원 아이디·공유 링크는 그대로 이어집니다.</li>
        <li>${HANDOVER_DAYS}일 안에 수락하지 않으면 요청이 끝납니다. 수락 전에는 취소할 수 있습니다.</li>
      </ul>
      <p class="form__error" role="alert" hidden></p>`,
    actions: [
      { label: '취소', value: null, close: true },
      { label: '인계 요청', value: 'ok', kind: 'btn--primary' },
    ],
    onOpen: (d, form) => {
      form.addEventListener('change', () => { form.querySelector('.form__error').hidden = true; });
      form.q.addEventListener('input', () => {
        const q = form.q.value.trim().toLowerCase();
        form.querySelectorAll('.ho__pick .pick__item').forEach((el) => { el.hidden = !!q && !el.dataset.q.includes(q); });
      });
    },
    onAction: async (_v, form) => {
      const err = form.querySelector('.form__error');
      const id = form.querySelector('input[name="to"]:checked')?.value;
      if (!id) { err.textContent = '후임자를 골라 주세요.'; err.hidden = false; return false; }
      const to = pick.find((m) => m.id === id);
      const stay = form.stay.checked;
      try {
        await requestHandover(session, to, stay);
      } catch (e) {
        console.error(e);
        err.textContent = '요청하지 못했습니다. 잠시 후 다시 시도해 주세요.';
        err.hidden = false;
        return false;
      }
      toast(`${to.name} 님에게 인계를 요청했습니다. 접속하면 수락 창이 뜹니다.`, { type: 'success', duration: 5000 });
      return true;
    },
  });
  if (done) showBanner(document, session);
  return !!done;
}

// 로그인 뒤 셸이 부른다
export function checkHandover(root, session) {
  if (!session?.school || !session.member) return;
  const h = handoverOf(session.school);
  if (h && !h.expired && h.to === session.member.id) {
    openAcceptDialog(session, h);
    return;
  }
  showBanner(root, session);
  showResultOnce(session);
}

async function openAcceptDialog(session, h) {
  const v = await openDialog({
    title: '관리자 권한 인수인계',
    className: 'dlg--handover',
    body: `
      <div class="ho__hero">
        <span class="ho__icon">${icon('shield')}</span>
        <p><b>${esc(h.fromName)}</b> 님이 <b>${esc(session.school.name)}</b> 학교관리자 권한을<br>${esc(session.member.name)} 님에게 넘기려 합니다.</p>
      </div>
      <p class="ho__sub">수락하면 바로 학교관리자가 되어 다음 일을 맡습니다.</p>
      <ul class="dlg__list">
        <li>배차 신청 승인·반려, 변경·취소 요청 처리</li>
        <li>버스·운전자 정보, 근무상황, 학사일정 관리</li>
        <li>직원 관리(부관리자 지정, 비밀번호 초기화 코드), 공유 링크·새 직원 받기</li>
        <li>통계·엑셀 내려받기, 다음 사람에게 다시 인계</li>
      </ul>
      <p class="ho__note">${icon('info')}<span>${h.stay ? `${esc(h.fromName)} 님은 일반 교직원으로 남습니다.` : `${esc(h.fromName)} 님은 학교에서 빠집니다.`} 이 요청은 ${h.daysLeft}일 뒤에 끝납니다.</span></p>
      <p class="form__error" role="alert" hidden></p>`,
    actions: [
      { label: '나중에', value: null, close: true },
      { label: '거절', value: 'no' },
      { label: '수락', value: 'yes', kind: 'btn--primary' },
    ],
    onAction: async (v, form) => {
      const err = form.querySelector('.form__error');
      try {
        if (v === 'yes') await acceptHandover(session);
        else await rejectHandover(session);
      } catch (e) {
        console.error(e);
        err.textContent = '처리하지 못했습니다. 요청이 취소되었거나 만료되었을 수 있습니다. 새로고침해 주세요.';
        err.hidden = false;
        return false;
      }
      return true;
    },
  });
  if (v === 'yes') {
    toast('학교관리자가 되었습니다. 버스·운전자 정보를 확인해 주세요.', { type: 'success', duration: 5000 });
    setTimeout(() => { location.hash = '#/admin/buses'; location.reload(); }, 900);
  } else if (v === 'no') {
    toast('인계 요청을 거절했습니다.');
  }
}

// 기존 관리자: 요청 중·만료 안내 띠
function showBanner(root, session) {
  document.querySelector('.ho-banner')?.remove();
  const h = handoverOf(session.school);
  if (!h || session.role !== 'admin' || h.from !== session.member.id) return;
  const page = root.querySelector('#page');
  if (!page) return;
  const el = document.createElement('div');
  el.className = `setup-banner ho-banner${h.expired ? ' ho-banner--off' : ''}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <span class="setup-banner__icon">${icon('shield')}</span>
    <div>${h.expired
    ? `<b>${esc(h.toName)} 님에게 보낸 권한 인계 요청이 만료되었습니다</b><span>${HANDOVER_DAYS}일 동안 수락하지 않았습니다. 필요하면 직원 관리에서 다시 요청하세요.</span>`
    : `<b>${esc(h.toName)} 님에게 관리자 권한 인계를 요청했습니다</b><span>${esc(h.toName)} 님이 접속해 수락하면 넘어갑니다 · ${h.daysLeft}일 남음</span>`}</div>
    <button type="button" class="btn btn--soft btn--sm" data-ho="cancel"><span>${h.expired ? '요청 지우기' : '요청 취소'}</span></button>`;
  page.before(el);
  el.querySelector('[data-ho="cancel"]').addEventListener('click', async () => {
    if (!h.expired && !(await confirmDialog({ title: '인계 요청 취소', body: `<p>${esc(h.toName)} 님에게 보낸 권한 인계 요청을 취소할까요?</p>`, ok: '요청 취소' }))) return;
    try {
      await cancelHandover(session);
      el.remove();
      toast(h.expired ? '만료된 요청을 지웠습니다.' : '인계 요청을 취소했습니다.');
      window.dispatchEvent(new CustomEvent('aibus:handover'));
    } catch (e) {
      console.error(e);
      toast('취소하지 못했습니다. 이미 수락되었을 수 있습니다. 새로고침해 주세요.', { type: 'error' });
    }
  });
}

// 기존 관리자: 마지막 결과를 한 번 알려 준다 (이 기기에서)
function showResultOnce(session) {
  const l = session.school.handoverLast;
  if (!l || l.from !== session.member.id) return;
  const key = `aibus:ho:${session.school.id}:${l.at?.toMillis?.() ?? ''}`;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch { /* 저장소를 못 쓰면 그냥 보여 준다 */ }
  if (l.result === 'accepted') {
    openDialog({
      title: '권한 인계 완료',
      body: `<p><b>${esc(l.toName)}</b> 님이 수락해 학교관리자 권한이 넘어갔습니다. 지금은 일반 교직원입니다.</p>`,
    });
  } else {
    toast(`${l.toName} 님이 권한 인계 요청을 거절했습니다.`, { duration: 6000 });
  }
}
