// 학교 버스 개설 신청함 (최고관리자) — 승인하면 학교가 만들어지고 신청자가 학교관리자가 된다
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { listApplications, approveApplication, rejectApplication, loadDirectory, openedSchoolIds } from '../data/schools.js';
import { openOnBehalf } from '../data/super.js';
import { openDialog } from '../ui/dialog.js';
import { appUrl } from '../firebase.js';
import { positionName } from '../data/positions.js';
import { busy } from './gate.js';

function when(ts) {
  const d = ts?.toDate?.();
  if (!d) return '';
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export async function renderSuperApply(page) {
  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  let apps;
  try {
    apps = await listApplications();
  } catch {
    page.innerHTML = `<div class="card"><div class="empty"><div class="empty__icon">${icon('alert')}</div><p class="empty__title">목록을 불러오지 못했습니다</p><p class="empty__desc">최고관리자 계정인지 확인해 주세요.</p></div></div>`;
    return;
  }
  const pending = apps.filter((a) => a.status === 'pending');
  const rejected = apps.filter((a) => a.status === 'rejected');
  const head = `
    <div class="card apply-bar">
      <span class="kpi__icon">${icon('plus')}</span>
      <p><b>컴퓨터 사용이 어려운 학교</b>는 대신 개설할 수 있습니다. 학교와 공유 링크가 바로 만들어지고,
        주무관이 링크로 아이디를 만들면 [전체 학교]에서 학교관리자로 지정합니다.</p>
      <button type="button" class="btn btn--soft" data-proxy>${icon('school')}<span>대신 개설</span></button>
    </div>`;
  const bindProxy = () => page.querySelector('[data-proxy]').addEventListener('click', () => proxyOpen(page, apps));

  if (apps.length === 0) {
    page.innerHTML = `${head}
      <div class="card"><div class="empty">
        <div class="empty__icon">${icon('school')}</div>
        <p class="empty__title">새 개설 신청이 없습니다</p>
        <p class="empty__desc">주무관이 로그인해 학교 버스 개설을 신청하면 여기에 나타납니다.</p>
      </div></div>`;
    bindProxy();
    return;
  }

  const item = (a) => `
    <li class="card apply" data-id="${esc(a.id)}">
      <div class="apply__main">
        <span class="kpi__icon">${icon('school')}</span>
        <div>
          <h3>${esc(a.schoolName)} <small>${esc(a.schoolId)}</small></h3>
          <p>${esc(a.name)} · ${esc(positionName(a.positionId))} · ${esc(a.email)}</p>
          <p class="apply__when">${when(a.createdAt)} 신청${a.status === 'rejected' ? ` · <span class="badge badge--rejected">반려</span> ${esc(a.reason || '')}` : ''}</p>
        </div>
      </div>
      ${a.status === 'pending' ? `
        <div class="apply__actions">
          <button type="button" class="btn btn--ink" data-action="approve"><span>승인</span></button>
          <button type="button" class="btn btn--soft" data-action="reject"><span>반려</span></button>
        </div>` : ''}
    </li>`;

  page.innerHTML = `${head}
    <section class="apply-list">
      <h2 class="apply-list__title">승인 대기 <span class="badge badge--pending">${pending.length}</span></h2>
      <ul>${pending.map(item).join('') || '<li class="apply-list__none">대기 중인 신청이 없습니다.</li>'}</ul>
      ${rejected.length ? `<h2 class="apply-list__title">반려한 신청</h2><ul>${rejected.map(item).join('')}</ul>` : ''}
    </section>`;

  bindProxy();
  page.querySelectorAll('[data-action]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const a = apps.find((x) => x.id === btn.closest('[data-id]').dataset.id);
      if (btn.dataset.action === 'approve') {
        if (!confirm(`${a.schoolName} 학교 버스를 개설하고 ${a.name} 님을 학교관리자로 지정할까요?`)) return;
        busy(btn, '처리 중…', async () => {
          try {
            await approveApplication(a);
            toast(`${a.schoolName}을(를) 개설했습니다.`, { type: 'success' });
            renderSuperApply(page);
          } catch {
            toast('승인하지 못했습니다. 이미 처리된 신청인지 확인해 주세요.', { type: 'error' });
          }
        });
      } else {
        const reason = prompt(`${a.schoolName} 개설 신청을 반려합니다. 사유를 적어 주세요.`, '');
        if (reason === null) return;
        busy(btn, '처리 중…', async () => {
          try {
            await rejectApplication(a, reason.trim());
            toast('반려했습니다.', { type: 'success' });
            renderSuperApply(page);
          } catch {
            toast('반려하지 못했습니다.', { type: 'error' });
          }
        });
      }
    }));
}

// ── 대신 개설 (결정 D) ─────────────────────────────
async function proxyOpen(page, apps) {
  let all;
  let opened;
  try {
    [all, opened] = await Promise.all([loadDirectory(), openedSchoolIds()]);
  } catch {
    toast('학교 목록을 불러오지 못했습니다.', { type: 'error' });
    return;
  }
  const waiting = new Set(apps.filter((a) => a.status === 'pending').map((a) => a.schoolId));
  const list = all.filter((s) => !opened.has(s.code));
  let made = null;
  let picked = null;
  await openDialog({
    title: '학교 버스 대신 개설',
    className: 'dlg--handover',
    body: `
      <p>개설할 학교를 고르세요. 이미 개설된 학교는 목록에 없습니다.</p>
      <label class="members__search ho__search">${icon('school')}<input class="input" type="search" name="q" placeholder="학교 이름으로 찾기" autocomplete="off"></label>
      <div class="pick" role="radiogroup" data-slot="list"></div>
      <p class="form__error" role="alert" hidden></p>`,
    actions: [{ label: '취소', value: null, close: true }, { label: '개설', value: 'ok', kind: 'btn--primary' }],
    onOpen: (_d, form) => {
      const box = form.querySelector('[data-slot="list"]');
      const draw = () => {
        const q = form.q.value.trim();
        const shown = list.filter((s) => !q || s.name.includes(q));
        box.innerHTML = shown.map((s) => `
          <label class="pick__item"><input type="radio" name="to" value="${esc(s.code)}" ${waiting.has(s.code) ? 'disabled' : ''} ${picked === s.code ? 'checked' : ''}>
            <span class="pick__text"><b>${esc(s.name)}</b><small>${esc(s.kind)} · ${esc(s.code)}${waiting.has(s.code) ? ' · 개설 신청이 와 있어요 (신청을 승인하세요)' : ''}</small></span></label>`).join('')
          || '<p class="sched__empty">맞는 학교가 없습니다.</p>';
      };
      draw();
      form.q.addEventListener('input', draw);
      form.addEventListener('change', (e) => {
        if (e.target.name === 'to') picked = e.target.value;
        form.querySelector('.form__error').hidden = true;
      });
    },
    onAction: async (_v, form) => {
      const err = form.querySelector('.form__error');
      const school = list.find((s) => s.code === picked);
      if (!school) { err.textContent = '개설할 학교를 골라 주세요.'; err.hidden = false; return false; }
      try {
        made = { school, code: await openOnBehalf(school) };
      } catch (e) {
        err.textContent = e.message === 'already-open' ? '이미 개설된 학교입니다.' : '개설하지 못했습니다. 잠시 후 다시 시도해 주세요.';
        err.hidden = false;
        return false;
      }
      return true;
    },
  });
  if (!made) return;
  const url = appUrl(`#/${made.code}`);
  await openDialog({
    title: `${made.school.name} 개설 완료`,
    body: `
      <p>학교와 공유 링크를 만들었습니다. 아래 링크를 그 학교 운전주무관에게 보내 주세요.</p>
      <div class="share-link"><code>${esc(url)}</code></div>
      <ol class="dlg__list">
        <li>주무관이 링크에서 <b>[처음이에요]</b>로 아이디를 만듭니다.</li>
        <li>[전체 학교]에서 이 학교를 눌러 <b>학교관리자 지정</b>으로 그 주무관을 고릅니다.</li>
        <li>그다음부터 주무관이 버스 등록과 교직원 안내를 직접 합니다.</li>
      </ol>`,
    actions: [{ label: '닫기', value: null, close: true }, { label: '링크 복사', value: 'copy', kind: 'btn--primary' }],
    onAction: async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast('링크를 복사했습니다.', { type: 'success' });
      } catch {
        toast('복사하지 못했습니다. 링크를 직접 적어 주세요.', { type: 'error' });
      }
      return false;
    },
  });
  renderSuperApply(page);
}
