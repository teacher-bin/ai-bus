// 직원 관리 (학교관리자·부관리자): 직원 현황, 비밀번호 초기화 코드, 삭제, 부관리자 지정·해제
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { positionName } from '../data/positions.js';
import {
  listMembers, permissionsFor, issueResetCode, removeMember, setMemberRole,
} from '../data/members.js';
import { handoverOf } from '../data/handover.js';
import { openHandoverRequest } from './handover.js';
import { setSchoolAdmin } from '../data/super.js';

const ROLE_LABEL = { admin: '학교관리자', subadmin: '부관리자', member: '교직원' };
const ROLE_BADGE = { admin: 'badge--approved', subadmin: 'badge--pending', member: 'badge--done' };

const fmtDate = (ts) => {
  const d = ts?.toDate?.();
  return d ? `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.` : '-';
};
const fmtTime = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export async function renderMembers(page, { session }) {
  const sid = session.school.id;
  let members = [];
  let query = '';

  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  try {
    members = await listMembers(sid);
  } catch {
    page.innerHTML = `<div class="card"><div class="empty"><div class="empty__icon">${icon('alert')}</div>
      <p class="empty__title">직원 목록을 불러오지 못했어요</p><p class="empty__desc">잠시 후 새로고침해 주세요.</p></div></div>`;
    return;
  }

  const count = (role) => members.filter((m) => m.role === role).length;
  page.innerHTML = `
    <div class="members">
      <section class="card members__head">
        <div class="members__stats">
          <span><b>${members.length}</b>명 등록</span>
          <span class="members__dot"></span>
          <span>부관리자 <b>${count('subadmin')}</b>명</span>
          <span class="members__dot"></span>
          <span>교직원 <b>${count('member')}</b>명</span>
        </div>
        <label class="members__search">
          ${icon('user')}
          <input class="input" type="search" name="q" placeholder="성명·아이디·직위로 찾기" autocomplete="off">
        </label>
        ${session.role === 'admin' && !session.as ? '<span data-slot="ho"></span>' : ''}
      </section>
      <section class="card members__list">
        <div class="mtable" role="table" aria-label="직원 목록">
          <div class="mtable__row mtable__row--head" role="row">
            <span role="columnheader">성명</span><span role="columnheader">직위</span><span role="columnheader">아이디</span>
            <span role="columnheader">구분</span><span role="columnheader">등록일</span><span role="columnheader" class="mtable__acts-h">관리</span>
          </div>
          <div data-slot="rows"></div>
        </div>
      </section>
      <p class="members__help">${icon('info')}<span>
        직원이 비밀번호를 잊으면 <b>[초기화 코드]</b>로 6자리 번호를 만들어 알려 주세요. 직원은 학교 링크 화면의
        <b>"비밀번호를 잊었어요"</b>에서 아이디·번호·새 비밀번호를 넣으면 됩니다.
        ${session.role === 'subadmin' ? ' 부관리자는 일반 교직원만 관리할 수 있습니다.' : ''}
        ${session.as ? ' 최고관리자는 <b>학교관리자 지정</b>과 학교관리자의 <b>초기화 코드</b>도 만들 수 있습니다.' : ''}
      </span></p>
    </div>`;

  const rowsEl = page.querySelector('[data-slot="rows"]');

  // 학교관리자: 권한 인계 버튼 (요청이 걸려 있으면 막아 둔다 — 취소는 위쪽 안내 띠에서)
  const hoEl = page.querySelector('[data-slot="ho"]');
  function drawHo() {
    if (!hoEl) return;
    const h = handoverOf(session.school);
    hoEl.innerHTML = h && !h.expired
      ? `<button type="button" class="btn btn--soft" disabled>${icon('clock')}<span>인계 수락 대기</span></button>`
      : `<button type="button" class="btn btn--soft" data-ho>${icon('shield')}<span>관리자 권한 인계</span></button>`;
  }
  drawHo();
  hoEl?.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-ho]')) return;
    if (await openHandoverRequest(session, members)) drawHo();
  });
  const onHo = () => drawHo();
  window.addEventListener('aibus:handover', onHo);
  page.__cleanup = () => window.removeEventListener('aibus:handover', onHo);

  function rowHtml(m) {
    const p = permissionsFor(session, m);
    const self = m.id === session.member?.id;
    const acts = [
      p.reset && `<button type="button" class="btn btn--soft btn--sm" data-act="reset">${icon('key')}<span>초기화 코드</span></button>`,
      p.admin && `<button type="button" class="btn btn--ghost btn--sm" data-act="admin"><span>학교관리자로</span></button>`,
      p.role && (m.role === 'subadmin'
        ? `<button type="button" class="btn btn--ghost btn--sm" data-act="demote"><span>부관리자 해제</span></button>`
        : `<button type="button" class="btn btn--ghost btn--sm" data-act="promote">${icon('shield')}<span>부관리자로</span></button>`),
      p.remove && `<button type="button" class="btn btn--ghost btn--sm mtable__del" data-act="remove" aria-label="${esc(m.name)} 삭제"><span>삭제</span></button>`,
    ].filter(Boolean).join('');
    return `
      <div class="mtable__row" role="row" data-id="${esc(m.id)}">
        <span class="mtable__name" role="cell"><b>${esc(m.name)}</b>${self ? '<span class="badge">나</span>' : ''}</span>
        <span role="cell" data-label="직위">${esc(positionName(m.positionId))}</span>
        <span role="cell" data-label="아이디" class="mtable__id">${m.loginId ? esc(m.loginId) : '<small>구글·이메일 로그인</small>'}</span>
        <span role="cell" data-label="구분"><span class="badge ${ROLE_BADGE[m.role] || ''}">${ROLE_LABEL[m.role] || esc(m.role)}</span></span>
        <span role="cell" data-label="등록일">${fmtDate(m.createdAt)}</span>
        <span role="cell" class="mtable__acts">${acts || '<small class="mtable__none">-</small>'}</span>
      </div>`;
  }

  function draw() {
    const q = query.trim().toLowerCase();
    const shown = q
      ? members.filter((m) => [m.name, m.loginId, positionName(m.positionId)].some((v) => String(v || '').toLowerCase().includes(q)))
      : members;
    rowsEl.innerHTML = shown.length
      ? shown.map(rowHtml).join('')
      : `<p class="mtable__empty">${q ? `"${esc(query.trim())}"에 맞는 직원이 없습니다.` : '아직 등록한 교직원이 없습니다. [공유하기]의 링크를 교직원에게 보내 주세요.'}</p>`;
  }
  draw();

  page.querySelector('input[name="q"]').addEventListener('input', (e) => { query = e.target.value; draw(); });

  rowsEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const m = members.find((x) => x.id === btn.closest('[data-id]').dataset.id);
    if (!m) return;
    const who = `${esc(positionName(m.positionId))} <b>${esc(m.name)}</b>${m.loginId ? ` (아이디 ${esc(m.loginId)})` : ''}`;

    if (btn.dataset.act === 'reset') {
      await openResetDialog(sid, m, session.user.uid, who);
      return;
    }

    if (btn.dataset.act === 'admin') {
      const admins = members.filter((x) => x.role === 'admin');
      const ok = await confirmDialog({
        title: '학교관리자 지정',
        body: `<p>${who}을(를) 이 학교의 학교관리자로 지정할까요?</p>
          <ul class="dlg__list">
            ${admins.length ? `<li>지금 학교관리자(<b>${admins.map((a) => esc(a.name)).join(', ')}</b>)는 일반 교직원이 됩니다.</li>` : ''}
            <li>진행 중인 권한 인계 요청이 있으면 취소됩니다.</li>
            <li>새 관리자는 다음에 접속할 때부터 관리자 메뉴를 봅니다.</li>
          </ul>`,
        ok: '지정',
      });
      if (!ok) return;
      try {
        await setSchoolAdmin(sid, m, admins);
        admins.forEach((a) => { a.role = 'member'; });
        m.role = 'admin';
        toast(`${m.name} 님을 학교관리자로 지정했습니다.`, { type: 'success' });
        renderMembersAgain();
      } catch {
        toast('지정하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
      }
      return;
    }

    if (btn.dataset.act === 'remove') {
      const ok = await confirmDialog({
        title: '직원 삭제',
        body: `<p>${who}을(를) 삭제할까요?</p>
          <ul class="dlg__list">
            <li>이 직원은 더 이상 로그인할 수 없습니다.</li>
            <li>이미 신청한 배차 기록은 그대로 남습니다.</li>
            <li>아이디가 풀려서, 같은 아이디로 다시 가입할 수 있습니다.</li>
          </ul>`,
        ok: '삭제',
        danger: true,
      });
      if (!ok) return;
      try {
        await removeMember(sid, m);
        members = members.filter((x) => x.id !== m.id);
        toast(`${m.name} 님을 삭제했습니다.`, { type: 'success' });
        renderMembersAgain();
      } catch {
        toast('삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
      }
      return;
    }

    const promote = btn.dataset.act === 'promote';
    const ok = await confirmDialog({
      title: promote ? '부관리자 지정' : '부관리자 해제',
      body: promote
        ? `<p>${who}을(를) 부관리자로 지정할까요?</p>
           <ul class="dlg__list"><li>배차 승인·반려, 직원 현황·초기화 코드 발급, 버스 관리를 할 수 있게 됩니다.</li>
           <li>링크·[새 직원 받기]·부관리자 지정은 학교관리자만 할 수 있습니다.</li></ul>`
        : `<p>${who}의 부관리자 권한을 해제할까요? 일반 교직원으로 돌아갑니다.</p>`,
      ok: promote ? '지정' : '해제',
    });
    if (!ok) return;
    try {
      const role = promote ? 'subadmin' : 'member';
      await setMemberRole(sid, m, role);
      m.role = role;
      toast(promote ? `${m.name} 님을 부관리자로 지정했습니다.` : `${m.name} 님의 부관리자 권한을 해제했습니다.`, { type: 'success' });
      renderMembersAgain();
    } catch {
      toast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  });

  // 숫자(등록 인원)까지 맞추려고 머리 부분은 다시 그린다
  function renderMembersAgain() {
    const stats = page.querySelector('.members__stats');
    stats.innerHTML = `
      <span><b>${members.length}</b>명 등록</span><span class="members__dot"></span>
      <span>부관리자 <b>${count('subadmin')}</b>명</span><span class="members__dot"></span>
      <span>교직원 <b>${count('member')}</b>명</span>`;
    draw();
  }
}

async function openResetDialog(sid, m, byUid, who) {
  let issued = null;
  await openDialog({
    title: '비밀번호 초기화 코드',
    body: `
      <div data-slot="step">
        <p>${who}의 비밀번호 초기화 코드를 만듭니다.</p>
        <ul class="dlg__list">
          <li>코드는 <b>24시간</b> 동안 <b>한 번</b>만 쓸 수 있습니다.</li>
          <li>다시 만들면 이전 코드는 쓸 수 없게 됩니다.</li>
          <li>코드는 이 창을 닫으면 다시 볼 수 없으니, 바로 직원에게 알려 주세요.</li>
        </ul>
      </div>`,
    actions: [
      { label: '닫기', value: null, close: true },
      { label: '코드 만들기', value: 'issue', kind: 'btn--primary' },
    ],
    onAction: async (_v, form) => {
      if (issued) { await copyCode(issued.code); return false; }
      try {
        issued = await issueResetCode(sid, m, byUid);
      } catch {
        toast('코드를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
        return false;
      }
      form.querySelector('[data-slot="step"]').innerHTML = `
        <p>${who}에게 아래 번호를 알려 주세요.</p>
        <div class="reset-code" aria-label="초기화 코드">${issued.code.slice(0, 3)}<span> </span>${issued.code.slice(3)}</div>
        <p class="reset-code__exp">${icon('clock')}<span>${fmtTime(issued.expiresAt)}까지 · 한 번만 사용</span></p>
        <div class="notice-box">${icon('info')}<span>직원은 학교 링크 화면의 <b>"비밀번호를 잊었어요"</b>에서 아이디, 이 번호, 새 비밀번호를 넣으면 됩니다.</span></div>`;
      const btn = form.querySelector('.dlg__actions .btn--primary span');
      // 처리 중 표시가 끝난 뒤 이름을 바꾼다
      setTimeout(() => { btn.textContent = '번호 복사'; }, 0);
      return false; // 창은 열어 둔다
    },
  });
}

async function copyCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    toast('번호를 복사했습니다.', { type: 'success' });
  } catch {
    toast('복사하지 못했습니다. 번호를 직접 적어 주세요.', { type: 'error' });
  }
}
