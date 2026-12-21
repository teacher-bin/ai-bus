// 학교 버스 개설 신청함 (최고관리자) — 승인하면 학교가 만들어지고 신청자가 학교관리자가 된다
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { listApplications, approveApplication, rejectApplication } from '../data/schools.js';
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

  if (apps.length === 0) {
    page.innerHTML = `
      <div class="card"><div class="empty">
        <div class="empty__icon">${icon('school')}</div>
        <p class="empty__title">새 개설 신청이 없습니다</p>
        <p class="empty__desc">주무관이 로그인해 학교 버스 개설을 신청하면 여기에 나타납니다.</p>
      </div></div>`;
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

  page.innerHTML = `
    <section class="apply-list">
      <h2 class="apply-list__title">승인 대기 <span class="badge badge--pending">${pending.length}</span></h2>
      <ul>${pending.map(item).join('') || '<li class="apply-list__none">대기 중인 신청이 없습니다.</li>'}</ul>
      ${rejected.length ? `<h2 class="apply-list__title">반려한 신청</h2><ul>${rejected.map(item).join('')}</ul>` : ''}
    </section>`;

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
