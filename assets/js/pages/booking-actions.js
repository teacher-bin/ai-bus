// 신청 한 건의 상세 창과 처리 창 — 달력, 접수함, 내 신청이 함께 쓴다.
//  관리자·부관리자: 승인(차량 배정)·반려, 운행 취소, 차량 변경, 요청 반영·거절
//  신청자: 승인대기면 직접 수정·철회, 접수완료면 수정·취소 요청 / 요청 거두기
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { showError } from './gate.js';
import { positionName } from '../data/positions.js';
import { listBuses } from '../data/buses.js';
import { openBookingForm } from './booking-form.js';
import {
  getBooking, getMonth, leavesOn, isBlocked, statusOf, isLive, STATUS_LABEL, REQ_LABEL, EDIT_KEYS, todayIso, ymOf, parseIso,
  approveBooking, rejectBooking, cancelBooking, reassignBooking, applyEditRequest, declineRequest,
  withdrawOwn, requestCancel, withdrawRequest,
} from '../data/bookings.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
export const dayLabel = (s) => { const d = parseIso(s); return `${d.getMonth() + 1}월 ${d.getDate()}일(${DOW[d.getDay()]})`; };
const isManagerOf = (session) => ['admin', 'subadmin'].includes(session.role);
const stOf = (bk) => statusOf({ st: bk.status, d: bk.date, e: bk.end });
const when = (ts) => {
  const d = ts?.toDate?.();
  return d ? `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
};

const FIELD_LABEL = {
  date: '운행일', start: '출발', end: '복귀', area: '구분', seats: '인승', count: '대수', ownBus: '차량',
  destination: '목적지', purpose: '목적', note: '기타', leader: '인솔자', staffCount: '교직원', studentCount: '학생', total: '합계',
};
function show(k, v) {
  if (k === 'date') return dayLabel(v);
  if (k === 'ownBus') return v ? '본교차량' : '외부 임차';
  if (k === 'seats') return `${v}인승`;
  if (k === 'count') return `${v}대`;
  if (['staffCount', 'studentCount', 'total'].includes(k)) return `${v}명`;
  return v === '' ? '(없음)' : String(v);
}

// 수정 요청: 바뀌는 칸만 "전 → 후"
export function diffHtml(bk, data) {
  const rows = EDIT_KEYS.filter((k) => k !== 'total' && data[k] !== bk[k])
    .map((k) => `<li><b>${FIELD_LABEL[k]}</b> <s>${esc(show(k, bk[k]))}</s> ${icon('arrow')} <span>${esc(show(k, data[k]))}</span></li>`);
  return rows.length ? `<ul class="bdiff">${rows.join('')}</ul>` : '<p class="field__hint">바뀌는 내용이 없습니다.</p>';
}

// 할 수 있는 일 (화면 버튼 목록)
export function actionsFor(session, bk) {
  const st = stOf(bk);
  const mine = session.member ? bk.memberId === session.member.id : false;
  const future = bk.date >= todayIso();
  const out = [];
  if (isManagerOf(session)) {
    if (st === 'pending') out.push(['reject', '반려', 'btn--soft'], ['approve', '승인', 'btn--primary']);
    if (st === 'approved' && bk.req?.type === 'edit') out.push(['decline', '요청 거절', 'btn--soft'], ['applyEdit', '수정 반영', 'btn--primary']);
    if (st === 'approved' && bk.req?.type === 'cancel') out.push(['decline', '요청 거절', 'btn--soft'], ['applyCancel', '취소 반영', 'btn--danger']);
    if (st === 'approved' && !bk.req && future) out.push(['cancel', '운행 취소', 'btn--soft'], ['reassign', '차량 변경', 'btn--soft']);
  }
  if (mine && st === 'pending' && future) out.unshift(['withdraw', '철회', 'btn--soft'], ['edit', '수정', 'btn--soft']);
  if (mine && st === 'approved' && future) {
    if (bk.req) out.push(['unrequest', '요청 거두기', 'btn--soft']);
    else out.push(['reqCancel', '취소 요청', 'btn--soft'], ['reqEdit', '수정 요청', 'btn--primary']);
  }
  return out;
}

// 버튼 하나를 실행한다. 끝나면 true
export async function runAction(session, bk, act) {
  switch (act) {
    case 'approve': return approveFlow(session, bk);
    case 'reject': return reasonFlow({
      title: '신청 반려', what: bk, label: '반려 사유', placeholder: '예: 같은 날 다른 운행이 있어 버스가 없습니다',
      ok: '반려', danger: true, required: true,
      run: (t) => rejectBooking(session, bk, t), done: '반려했습니다. 신청자의 내 신청에 사유가 표시됩니다.',
    });
    case 'cancel': return reasonFlow({
      title: '운행 취소', what: bk, label: '취소 사유', placeholder: '예: 버스 정비로 운행할 수 없습니다',
      ok: '운행 취소', danger: true, required: true,
      run: (t) => cancelBooking(session, bk, t), done: '운행을 취소했습니다.',
    });
    case 'reassign': return approveFlow(session, bk, { reassign: true });
    case 'applyEdit': return approveFlow(session, bk, { apply: true });
    case 'applyCancel': {
      const ok = await confirmDialog({
        title: '취소 요청 반영',
        body: `<p>${summaryLine(bk)}</p><p>신청자 사유: <b>${esc(bk.req.reason || '(적지 않음)')}</b></p><p>운행을 취소할까요?</p>`,
        ok: '운행 취소', danger: true,
      });
      if (!ok) return false;
      return attempt(() => cancelBooking(session, bk, `신청자 취소 요청${bk.req.reason ? `: ${bk.req.reason}` : ''}`.slice(0, 200)), '운행을 취소했습니다.');
    }
    case 'decline': return reasonFlow({
      title: `${REQ_LABEL[bk.req.type]} 거절`, what: bk, label: '신청자에게 남길 말', placeholder: '예: 그 시간에는 버스가 다른 운행에 배정돼 있습니다',
      ok: '거절', required: true,
      run: (t) => declineRequest(session, bk, t), done: '요청을 거절했습니다. 원래 신청은 그대로 유지됩니다.',
    });
    case 'edit': return openBookingForm(session, { booking: bk, mode: 'edit' });
    case 'reqEdit': return openBookingForm(session, { booking: bk, mode: 'request' });
    case 'withdraw': {
      const ok = await confirmDialog({ title: '신청 철회', body: `<p>${summaryLine(bk)}</p><p>이 신청을 철회할까요? 달력에서 사라집니다.</p>`, ok: '철회', danger: true });
      return ok && attempt(() => withdrawOwn(session, bk), '신청을 철회했습니다.');
    }
    case 'reqCancel': return reasonFlow({
      title: '취소 요청', what: bk, label: '취소 사유 (선택)', placeholder: '예: 우천으로 행사가 취소되었습니다',
      ok: '요청 보내기', required: false,
      run: (t) => requestCancel(session, bk, t), done: '취소를 요청했습니다. 관리자가 반영하면 운행이 취소됩니다.',
    });
    case 'unrequest': {
      const ok = await confirmDialog({ title: '요청 거두기', body: `<p>보낸 ${REQ_LABEL[bk.req.type]}을 거둘까요? 원래 신청은 그대로 남습니다.</p>`, ok: '거두기' });
      return ok && attempt(() => withdrawRequest(session, bk), '요청을 거뒀습니다.');
    }
    default: return false;
  }
}

async function attempt(fn, done) {
  try {
    await fn();
    toast(done, { type: 'success' });
    return true;
  } catch {
    toast('처리하지 못했습니다. 다른 사람이 먼저 처리했을 수 있으니 새로고침해 확인해 주세요.', { type: 'error', duration: 5000 });
    return false;
  }
}

function summaryLine(bk) {
  return `<b>${dayLabel(bk.date)} ${bk.start}~${bk.end}</b> ${esc(bk.destination)} · ${esc(bk.purpose)} <small>(${esc(bk.applicantName)})</small>`;
}

// 사유·메모 한 줄 받기
async function reasonFlow({ title, what, label, placeholder, ok, danger = false, required, run, done }) {
  let success = false;
  await openDialog({
    title,
    body: `
      <div class="form">
        <p class="bdlg__what">${summaryLine(what)}</p>
        <label class="field"><span class="field__label">${esc(label)}</span>
          <textarea class="input bform__note" name="text" maxlength="200" rows="3" placeholder="${esc(placeholder)}"></textarea></label>
      </div>`,
    actions: [
      { label: '닫기', value: null, close: true },
      { label: ok, value: 'ok', kind: danger ? 'btn--danger' : 'btn--primary' },
    ],
    onOpen: (_d, form) => setTimeout(() => form.elements.text.focus(), 0),
    onAction: async (_v, form) => {
      const text = form.elements.text.value.trim();
      if (required && !text) { showError(form.querySelector('.form'), `${label} 칸을 채워 주세요.`); return false; }
      try {
        await run(text);
      } catch {
        showError(form.querySelector('.form'), '처리하지 못했습니다. 다른 사람이 먼저 처리했을 수 있으니 새로고침해 확인해 주세요.');
        return false;
      }
      toast(done, { type: 'success' });
      success = true;
      return true;
    },
  });
  return success;
}

// 승인(차량 배정) · 차량 변경 · 수정 요청 반영
async function approveFlow(session, bk, { reassign = false, apply = false } = {}) {
  const sid = session.school.id;
  const target = apply ? { ...bk, ...bk.req.data } : bk; // 반영 뒤 모습 기준으로 차량을 고른다
  const [buses, month] = await Promise.all([
    listBuses(sid).catch(() => []),
    getMonth(sid, ymOf(target.date)).catch(() => null),
  ]);
  const active = buses.filter((b) => b.active);
  const others = month ? Object.entries(month.b)
    .filter(([id, en]) => id !== bk.id && en.d === target.date && isLive(en) && target.start < en.e && en.s < target.end)
    .map(([, en]) => en) : [];
  const lv = month ? leavesOn(month, target.date) : [];
  const busyOf = (b) => others.filter((en) => en.st === 'approved' && (en.bus || '').split(', ').includes(b.plate));
  const leaveOf = (b) => lv.filter((l) => l.plate === b.plate && (l.allDay || (target.start < l.e && l.s < target.end)));

  // 처음 고른 차량: 이미 배정된 차량, 아니면 인승이 맞고 비어 있는 차량부터
  let pre = new Set(bk.busIds || []);
  if (!pre.size && target.ownBus) {
    const free = active.filter((b) => !busyOf(b).length && !leaveOf(b).some((l) => l.allDay))
      .sort((a, b) => (Math.abs(a.seats - target.seats) - Math.abs(b.seats - target.seats)));
    pre = new Set(free.slice(0, target.count).map((b) => b.id));
  }

  const notes = [];
  if (others.length) notes.push(`같은 시간대 다른 신청 ${others.length}건: ${others.map((en) => `${en.s}~${en.e} ${en.dest}(${STATUS_LABEL[en.st]})`).join(', ')}`);
  if (target.ownBus && month && isBlocked(month, target.date)) notes.push('이날은 종일 근무상황이 있습니다.');

  const busList = active.length
    ? `<div class="pick">${active.map((b) => {
      const busy = busyOf(b);
      const leave = leaveOf(b);
      const warn = [...busy.map((en) => `${en.s}~${en.e} ${en.dest} 배정됨`), ...leave.map((l) => `${l.type}${l.allDay ? '(종일)' : ` ${l.s}~${l.e}`}`)];
      return `
        <label class="pick__item ${warn.length ? 'is-warn' : ''}">
          <input type="checkbox" name="bus" value="${esc(b.id)}" ${pre.has(b.id) ? 'checked' : ''}>
          <span class="pick__text"><b>${esc(b.plate)}</b><small>${b.seats}인승 · ${esc(b.driverName || '운전자 미입력')}</small>
            ${warn.length ? `<em>${icon('alert')}${esc(warn.join(' · '))}</em>` : ''}</span>
        </label>`;
    }).join('')}</div>`
    : '<p class="notice-box">등록된 버스가 없습니다. 차량 없이 승인하거나 [버스·근무 관리]에서 먼저 버스를 등록해 주세요.</p>';

  const title = apply ? '수정 요청 반영' : reassign ? '배정 차량 바꾸기' : '신청 승인';
  let success = false;
  await openDialog({
    title,
    wide: true,
    body: `
      <div class="form">
        <p class="bdlg__what">${summaryLine(target)}<br><small>${target.ownBus ? '본교차량' : '외부 임차'} · ${target.seats}인승 ${target.count}대 · ${target.total}명</small></p>
        ${apply ? `<div class="field"><span class="field__label">바뀌는 내용</span>${diffHtml(bk, bk.req.data)}${bk.req.reason ? `<p class="field__hint">요청 사유: ${esc(bk.req.reason)}</p>` : ''}</div>` : ''}
        ${notes.length ? `<div class="bform__alerts">${notes.map((n) => `<p class="bform__alert">${icon('info')}<span>${esc(n)}</span></p>`).join('')}</div>` : ''}
        ${target.ownBus
          ? `<div class="field"><span class="field__label">배정 차량 <small>(신청 ${target.count}대)</small></span>${busList}</div>`
          : `<label class="field"><span class="field__label">임차 메모 <small>(선택 · 업체명, 연락처 등)</small></span>
              <input class="input" name="hireMemo" maxlength="60" value="${esc(bk.hireMemo || '')}" placeholder="예: ○○관광 055-000-0000"></label>`}
      </div>`,
    actions: [
      { label: '닫기', value: null, close: true },
      { label: apply ? '반영' : reassign ? '바꾸기' : '승인', value: 'ok', kind: 'btn--primary' },
    ],
    onAction: async (_v, form) => {
      const err = (m) => { showError(form.querySelector('.form'), m); return false; };
      const ids = [...form.querySelectorAll('input[name="bus"]:checked')].map((i) => i.value);
      if (target.ownBus && active.length && !ids.length) return err('배정할 차량을 골라 주세요.');
      if (ids.length > 10) return err('차량은 10대까지 배정할 수 있습니다.');
      const assign = {
        busIds: target.ownBus ? ids : [],
        busText: target.ownBus ? active.filter((b) => ids.includes(b.id)).map((b) => b.plate).join(', ') : '',
        hireMemo: target.ownBus ? '' : (form.elements.hireMemo?.value || ''),
      };
      try {
        if (apply) await applyEditRequest(session, bk, assign);
        else if (reassign) await reassignBooking(session, bk, assign);
        else await approveBooking(session, bk, assign);
      } catch {
        return err('처리하지 못했습니다. 다른 사람이 먼저 처리했을 수 있으니 새로고침해 확인해 주세요.');
      }
      toast(apply ? '수정 요청을 반영했습니다.' : reassign ? '배정 차량을 바꿨습니다.' : `승인했습니다${assign.busText ? ` (${assign.busText})` : ''}.`, { type: 'success' });
      success = true;
      return true;
    },
  });
  return success;
}

// 신청 상세 창 (버튼으로 바로 처리)
export async function openBookingDetail(session, idOrBooking) {
  const bk = typeof idOrBooking === 'string' ? await getBooking(session.school.id, idOrBooking).catch(() => null) : idOrBooking;
  if (!bk) { toast('신청 정보를 불러오지 못했습니다.', { type: 'error' }); return false; }
  const st = stOf(bk);
  const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const acts = actionsFor(session, bk);
  const v = await openDialog({
    title: bk.purpose,
    body: `
      <p class="bdetail__status"><span class="badge badge--${st}">${STATUS_LABEL[st]}</span>${bk.req ? `<span class="badge badge--req">${REQ_LABEL[bk.req.type]}중</span>` : ''}${dayLabel(bk.date)}</p>
      <dl class="bdetail">
        ${row('시간', `${bk.start} ~ ${bk.end}`)}
        ${row('목적지', esc(bk.destination))}
        ${row('구분', `${esc(bk.area)} · ${bk.ownBus ? '본교차량' : '외부 임차'}`)}
        ${row('차량', `${bk.seats}인승 ${bk.count}대${bk.busText ? ` · <b>${esc(bk.busText)}</b>` : ''}${bk.hireMemo ? ` · ${esc(bk.hireMemo)}` : ''}`)}
        ${row('인원', `교직원 ${bk.staffCount} · 학생 ${bk.studentCount} · <b>합계 ${bk.total}명</b>`)}
        ${row('인솔자', esc(bk.leader))}
        ${row('신청자', `${esc(bk.applicantName)} <small>${esc(positionName(bk.positionId))}</small>`)}
        ${bk.note ? row('기타', esc(bk.note)) : ''}
        ${bk.reason && ['rejected', 'cancelled'].includes(bk.status) ? row(bk.status === 'rejected' ? '반려 사유' : '취소 사유', `<b class="bdetail__why">${esc(bk.reason)}</b>`) : ''}
        ${bk.handledAt ? row('처리', when(bk.handledAt)) : ''}
      </dl>
      ${bk.req ? `<div class="breq"><b>${REQ_LABEL[bk.req.type]}</b>${bk.req.reason ? ` — ${esc(bk.req.reason)}` : ''}${bk.req.type === 'edit' ? diffHtml(bk, bk.req.data) : ''}</div>` : ''}
      ${bk.reqNote && !bk.req ? `<p class="breq breq--note"><b>관리자 답변</b> ${esc(bk.reqNote)}</p>` : ''}`,
    actions: [
      { label: '닫기', value: null, close: true },
      ...acts.map(([value, label, kind]) => ({ label, value, kind, close: true })),
    ],
  });
  return v ? runAction(session, bk, v) : false;
}

// 목록용 신청 카드 (접수함·내 신청)
export function bookingCard(session, bk, { who = true, hint = '' } = {}) {
  const st = stOf(bk);
  const d = parseIso(bk.date);
  const acts = actionsFor(session, bk);
  const extra = [];
  if (bk.busText) extra.push(`${icon('bus')}${esc(bk.busText)}`);
  if (bk.hireMemo) extra.push(esc(bk.hireMemo));
  return `
    <article class="bk" data-open="${esc(bk.id)}">
      <div class="datechip"><small>${d.getMonth() + 1}월</small><b>${d.getDate()}</b><small>${DOW[d.getDay()]}</small></div>
      <div class="bk__main">
        <div class="bk__top">
          <span class="badge badge--${st}">${STATUS_LABEL[st]}</span>
          ${bk.req ? `<span class="badge badge--req">${REQ_LABEL[bk.req.type]}</span>` : ''}
          <b class="bk__title">${esc(bk.purpose)}</b>
        </div>
        <p class="bk__meta">${bk.start}~${bk.end} · ${esc(bk.destination)} · ${esc(bk.area)} · ${bk.ownBus ? '본교차량' : '외부 임차'} ${bk.seats}인승 ${bk.count}대 · ${bk.total}명${who ? ` · <b>${esc(bk.applicantName)}</b>` : ''}</p>
        ${extra.length ? `<p class="bk__meta bk__assign">${extra.join(' · ')}</p>` : ''}
        ${bk.req ? `<div class="breq">${bk.req.reason ? `<span>요청 사유: ${esc(bk.req.reason)}</span>` : ''}${bk.req.type === 'edit' ? diffHtml(bk, bk.req.data) : ''}</div>` : ''}
        ${bk.reason && ['rejected', 'cancelled'].includes(bk.status) ? `<p class="bk__why">${bk.status === 'rejected' ? '반려' : '취소'} 사유: ${esc(bk.reason)}</p>` : ''}
        ${bk.reqNote && !bk.req ? `<p class="bk__why bk__why--note">관리자 답변: ${esc(bk.reqNote)}</p>` : ''}
        ${hint ? `<p class="bk__hint">${hint}</p>` : ''}
      </div>
      ${acts.length ? `<div class="bk__acts">${acts.map(([v, label, kind]) => `<button type="button" class="btn btn--sm ${kind}" data-act="${v}" data-id="${esc(bk.id)}"><span>${label}</span></button>`).join('')}</div>` : ''}
    </article>`;
}
