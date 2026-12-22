// 최고관리자 첫 화면: 전체 학교 현황, 학교 관리(대리 진입·관리자 지정·운영 중지), 최근 활동
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { appUrl } from '../firebase.js';
import { LOG_ACTS } from '../data/logs.js';
import { positionName } from '../data/positions.js';
import { listMembers } from '../data/members.js';
import { loadOverview, setSchoolAdmin, setSuspended, thisYm } from '../data/super.js';

const BACKUP_DAYS = 30;
const num = (n) => (n == null ? '–' : Number(n).toLocaleString('ko-KR'));
const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function ago(d) {
  if (!d) return '기록 없음';
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}시간 전`;
  const days = Math.round(h / 24);
  if (days < 31) return `${days}일 전`;
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}

function kpi(iconName, label, value, unit, sub = '') {
  return `
    <div class="card kpi kpi--compact">
      <div class="kpi__head"><span class="kpi__icon">${icon(iconName)}</span>${label}</div>
      <div class="kpi__num">${value}<small>${unit}</small></div>
      ${sub ? `<div class="kpi__sub">${sub}</div>` : ''}
    </div>`;
}

export async function renderSuperHome(page, { session, enterSchool }) {
  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  let data;
  try {
    data = await loadOverview();
  } catch (err) {
    console.error(err);
    page.innerHTML = `<div class="card"><div class="empty"><div class="empty__icon">${icon('alert')}</div>
      <p class="empty__title">전체 현황을 불러오지 못했습니다</p><p class="empty__desc">잠시 후 새로고침해 주세요.</p></div></div>`;
    return;
  }
  const { schools } = data;
  const active = schools.filter((s) => s.status !== 'suspended');
  const sum = (f) => schools.reduce((a, s) => a + (f(s) || 0), 0);
  const month = Number(thisYm().slice(5));
  const backupOld = !data.backupAt || Date.now() - data.backupAt.getTime() > BACKUP_DAYS * 86400_000;

  const alerts = [
    data.pendingApps && `
      <a class="todo-alert" href="#/super/apply">${icon('school')}
        <span><b>학교 버스 개설 신청 ${data.pendingApps}건</b>이 승인을 기다립니다.</span>${icon('arrow')}</a>`,
    schools.some((s) => !s.admins.length) && `
      <div class="todo-alert todo-alert--warn">${icon('shield')}
        <span><b>학교관리자가 없는 학교</b>가 있습니다. 표에서 학교를 눌러 관리자를 지정해 주세요.</span></div>`,
    backupOld && `
      <a class="todo-alert todo-alert--warn" href="#/super/backup">${icon('database')}
        <span>${data.backupAt ? `마지막 전체 백업이 <b>${ago(data.backupAt)}</b>입니다.` : '<b>아직 전체 백업을 한 적이 없습니다.</b>'} 한 달에 한 번 내려받아 주세요.</span>${icon('arrow')}</a>`,
  ].filter(Boolean).join('');

  const row = (s) => {
    const off = s.status === 'suspended';
    const admin = s.admins.map((a) => esc(a.name)).join(', ');
    return `
      <div class="stable__row ${off ? 'is-off' : ''}" role="row" data-sid="${esc(s.id)}" tabindex="0">
        <span class="stable__name" role="cell"><b>${esc(s.name)}</b><small>${esc(s.id)}</small></span>
        <span role="cell" data-label="학교관리자">${admin || '<span class="badge badge--rejected">지정 필요</span>'}</span>
        <span role="cell" data-label="교직원" class="stable__num">${num(s.members)}명</span>
        <span role="cell" data-label="${month}월 운행" class="stable__num">${num(s.month.approved)}건</span>
        <span role="cell" data-label="승인 대기" class="stable__num">${s.pending ? `<span class="badge badge--pending">${num(s.pending)}건</span>` : '0건'}</span>
        <span role="cell" data-label="상태">${off ? '<span class="badge badge--cancelled">운영 중지</span>' : '<span class="badge badge--approved">운영 중</span>'}</span>
        <span role="cell" data-label="마지막 활동" class="stable__ago">${ago(s.lastAt)}</span>
        <span role="cell" class="stable__go">${icon('chevronRight')}</span>
      </div>`;
  };

  page.innerHTML = `
    <div class="super">
      ${alerts ? `<div class="todo-alerts">${alerts}</div>` : ''}
      <div class="stat-row stat-row--4">
        ${kpi('school', '개설 학교', num(schools.length), '곳', `운영 ${active.length}곳${schools.length - active.length ? ` · 중지 ${schools.length - active.length}곳` : ''}`)}
        ${kpi('users', '전체 교직원', num(sum((s) => s.members)), '명', '학교관리자·부관리자 포함')}
        ${kpi('bus', `${month}월 운행`, num(sum((s) => s.month.approved)), '건', `관외 ${num(sum((s) => s.month.outside))}건 · 접수완료 기준`)}
        ${kpi('inbox', '승인 대기', num(sum((s) => s.pending)), '건', '모든 학교의 처리할 신청')}
      </div>

      <section class="card stable">
        <header class="stable__head"><h2>학교별 현황</h2><p>학교를 누르면 들어가서 처리하거나, 관리자 지정·운영 중지를 할 수 있습니다.</p></header>
        ${schools.length ? `
        <div role="table" aria-label="학교별 현황">
          <div class="stable__row stable__row--head" role="row">
            <span role="columnheader">학교</span><span role="columnheader">학교관리자</span><span role="columnheader">교직원</span>
            <span role="columnheader">${month}월 운행</span><span role="columnheader">승인 대기</span><span role="columnheader">상태</span>
            <span role="columnheader">마지막 활동</span><span></span>
          </div>
          ${schools.map(row).join('')}
        </div>` : `
        <div class="empty"><div class="empty__icon">${icon('school')}</div><p class="empty__title">아직 개설된 학교가 없습니다</p>
          <p class="empty__desc">[개설 신청]에서 신청을 승인하거나 학교를 대신 개설하세요.</p></div>`}
      </section>

      <section class="card recent">
        <header class="stable__head"><h2>최근 활동</h2><p>모든 학교의 활동 기록 중 최근 20건</p></header>
        ${data.recent.length ? `<ol class="recent__list">${data.recent.map((l) => {
          const d = l.at?.toDate?.() || new Date();
          return `
          <li class="recent__row">
            <time>${d.getMonth() + 1}/${d.getDate()} ${hm(d)}</time>
            <span class="recent__school">${esc(l.school)}</span>
            <span class="logs__act">${esc(LOG_ACTS[l.act] || l.act)}</span>
            <span class="recent__main">${esc(l.target || '')}${l.detail ? ` <small>${esc(l.detail)}</small>` : ''}</span>
            <span class="logs__who">${esc(l.name)}</span>
          </li>`;
        }).join('')}</ol>` : `<p class="sched__empty">${icon('history')}아직 활동 기록이 없습니다.</p>`}
      </section>
    </div>`;

  const open = (sid) => {
    const s = schools.find((x) => x.id === sid);
    if (s) openSchool(s, { session, enterSchool, refresh: () => renderSuperHome(page, { session, enterSchool }) });
  };
  page.onclick = (e) => {
    const r = e.target.closest('.stable__row[data-sid]');
    if (r) open(r.dataset.sid);
  };
  page.onkeydown = (e) => {
    const r = e.target.closest('.stable__row[data-sid]');
    if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(r.dataset.sid); }
  };
}

// ── 학교 관리 창 ─────────────────────────────────────
async function openSchool(s, { enterSchool, refresh }) {
  const off = s.status === 'suspended';
  const link = s.linkCode ? appUrl(`#/${s.linkCode}`) : '';
  let pick = null;
  await openDialog({
    title: s.name,
    className: 'dlg--school',
    body: `
      <dl class="sinfo">
        <div><dt>학교코드</dt><dd>${esc(s.id)}</dd></div>
        <div><dt>상태</dt><dd>${off ? `<span class="badge badge--cancelled">운영 중지</span>${s.suspendReason ? ` ${esc(s.suspendReason)}` : ''}` : '<span class="badge badge--approved">운영 중</span>'}</dd></div>
        <div><dt>학교관리자</dt><dd>${s.admins.map((a) => `${esc(a.name)} <small>${a.loginId ? `아이디 ${esc(a.loginId)}` : '구글·이메일 로그인'}</small>`).join(', ') || '<span class="badge badge--rejected">지정 필요</span>'}</dd></div>
        <div><dt>교직원</dt><dd>${num(s.members)}명 · 승인 대기 ${num(s.pending)}건</dd></div>
        <div><dt>공유 링크</dt><dd>${link ? `<code>${esc(link)}</code>` : '아직 만들지 않음'}</dd></div>
      </dl>
      <div class="sact">
        <button type="button" class="sact__btn" data-v="enter">${icon('enter')}<span><b>이 학교로 들어가기</b><small>학교관리자 화면으로 신청 처리·직원·버스를 관리합니다</small></span></button>
        <button type="button" class="sact__btn" data-v="admin">${icon('shield')}<span><b>학교관리자 지정</b><small>인계 없이 떠났거나 대신 개설한 학교에 관리자를 정합니다</small></span></button>
        <button type="button" class="sact__btn ${off ? '' : 'sact__btn--warn'}" data-v="suspend">${icon(off ? 'play' : 'pause')}<span><b>${off ? '운영 재개' : '운영 중지'}</b><small>${off ? '다시 이용할 수 있게 합니다' : '자료는 그대로 두고 이용만 멈춥니다'}</small></span></button>
      </div>`,
    actions: [{ label: '닫기', value: null, close: true }],
    onOpen: (d) => {
      d.querySelector('.sact').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        pick = b.dataset.v;
        d.querySelector('.dlg__actions .btn').click(); // 창을 닫고
      });
    },
  });
  // 창이 닫힌 뒤 고른 일을 한다 (창 안에서 또 창을 열지 않으려고)
  if (pick === 'enter') await enterSchool(s.id);
  else if (pick === 'admin') { if (await pickAdmin(s)) refresh(); }
  else if (pick === 'suspend') { if (await toggleSuspend(s)) refresh(); }
}

async function pickAdmin(s) {
  let members;
  try {
    members = await listMembers(s.id);
  } catch {
    toast('직원 목록을 불러오지 못했습니다.', { type: 'error' });
    return false;
  }
  const admins = members.filter((m) => m.role === 'admin');
  const cands = members.filter((m) => m.role !== 'admin');
  if (!cands.length) {
    await openDialog({
      title: '학교관리자 지정',
      body: `<p>${esc(s.name)}에 아직 지정할 수 있는 교직원이 없습니다.</p>
        <div class="notice-box">${icon('info')}<span>주무관에게 학교 공유 링크를 보내 아이디를 만들게 한 뒤 다시 지정해 주세요.</span></div>`,
    });
    return false;
  }
  let chosen = null;
  await openDialog({
    title: '학교관리자 지정',
    className: 'dlg--handover',
    body: `
      <p>${esc(s.name)}의 새 학교관리자를 고르세요.${admins.length ? ` 지금 관리자(<b>${admins.map((a) => esc(a.name)).join(', ')}</b>)는 일반 교직원이 됩니다.` : ''}</p>
      <div class="pick" role="radiogroup">
        ${cands.map((m) => `
          <label class="pick__item"><input type="radio" name="to" value="${esc(m.id)}">
            <span class="pick__text"><b>${esc(m.name)}</b><small>${esc(positionName(m.positionId))}${m.loginId ? ` · 아이디 ${esc(m.loginId)}` : ''}${m.role === 'subadmin' ? ' · 부관리자' : ''}</small></span></label>`).join('')}
      </div>
      <p class="form__error" role="alert" hidden></p>`,
    actions: [{ label: '취소', value: null, close: true }, { label: '지정', value: 'ok', kind: 'btn--primary' }],
    onOpen: (_d, form) => form.addEventListener('change', () => { form.querySelector('.form__error').hidden = true; }),
    onAction: async (_v, form) => {
      const id = form.to.value;
      const err = form.querySelector('.form__error');
      if (!id) { err.textContent = '새 학교관리자를 골라 주세요.'; err.hidden = false; return false; }
      const m = cands.find((x) => x.id === id);
      try {
        await setSchoolAdmin(s.id, m, admins);
      } catch (e) {
        console.error(e);
        err.textContent = '지정하지 못했습니다. 잠시 후 다시 시도해 주세요.';
        err.hidden = false;
        return false;
      }
      chosen = m;
      return true;
    },
  });
  if (chosen) toast(`${chosen.name} 님을 ${s.name} 학교관리자로 지정했습니다.`, { type: 'success' });
  return !!chosen;
}

async function toggleSuspend(s) {
  const off = s.status === 'suspended';
  if (off) {
    const ok = await confirmDialog({ title: '운영 재개', body: `<p><b>${esc(s.name)}</b>을(를) 다시 운영할까요? 교직원이 바로 다시 이용할 수 있습니다.</p>`, ok: '재개' });
    if (!ok) return false;
    try {
      await setSuspended(s.id, s.name, false);
      toast(`${s.name} 운영을 재개했습니다.`, { type: 'success' });
      return true;
    } catch {
      toast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
      return false;
    }
  }
  let done = false;
  await openDialog({
    title: '운영 중지',
    body: `
      <p><b>${esc(s.name)}</b>의 운영을 잠시 멈춥니다.</p>
      <ul class="dlg__list">
        <li>이 학교 사람들이 접속하면 "운영이 잠시 중지되었습니다" 안내만 보입니다.</li>
        <li>새 배차 신청과 새 직원 등록이 막힙니다.</li>
        <li>신청·직원·버스 자료는 그대로 남고, [운영 재개]로 바로 되돌릴 수 있습니다.</li>
      </ul>
      <label class="field"><span class="field__label">안내할 사유 (선택)</span><input class="input" name="reason" maxlength="100" placeholder="예: 학교 통폐합 준비"></label>`,
    actions: [{ label: '취소', value: null, close: true }, { label: '운영 중지', value: 'ok', kind: 'btn--danger' }],
    onAction: async (_v, form) => {
      try {
        await setSuspended(s.id, s.name, true, form.reason.value.trim());
      } catch {
        toast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
        return false;
      }
      done = true;
      return true;
    },
  });
  if (done) toast(`${s.name} 운영을 중지했습니다.`, { type: 'success' });
  return done;
}
