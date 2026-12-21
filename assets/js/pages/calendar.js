// 배차 캘린더 (실제 자료) — 다음 운행, 승인 대기, 이번 달 배차, 버스 가동률 + 월 달력 + 처리할 신청/내 신청
// 달력은 calendar/{YYYY-MM} 요약 문서를 실시간으로 구독한다. 누가 신청하면 새로고침 없이 바로 보인다.
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog } from '../ui/dialog.js';
import { positionName } from '../data/positions.js';
import { openBookingForm } from './booking-form.js';
import {
  watchMonth, getMonth, getBooking, loadHolidays, holidayOf, loadSchedule, leavesOn, isBlocked,
  statusOf, STATUS_LABEL, iso, todayIso, parseIso, addMonths, ymOf,
} from '../data/bookings.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const md = (s) => { const d = parseIso(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`; };
const live = (en) => statusOf(en) !== 'rejected';

export async function renderCalendar(page, { session }) {
  const sid = session.school.id;
  const isManager = ['admin', 'subadmin'].includes(session.role);
  const today = todayIso();
  const thisYm = ymOf(today);
  const nextYm = addMonths(thisYm, 1);
  let viewYm = thisYm;

  const months = new Map(); // ym → 요약 문서
  const subs = new Map();   // ym → 구독 해제 함수
  let holidays = null;
  let schedule = {};

  page.classList.add('page--fill');
  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';

  // 다른 화면으로 가면 구독을 끊는다 (shell 이 page.__cleanup 을 부른다)
  page.__cleanup = () => { subs.forEach((off) => off()); subs.clear(); };

  [holidays, schedule] = await Promise.all([loadHolidays(), loadSchedule(sid)]);

  let drawn = false;
  let pending = 0;
  function watch(ym) {
    if (subs.has(ym)) return;
    pending += 1;
    let first = true;
    subs.set(ym, watchMonth(sid, ym, (data) => {
      months.set(ym, data);
      if (first) { first = false; pending -= 1; }
      if (pending === 0) draw();
    }, () => {
      if (first) { first = false; pending -= 1; }
      months.set(ym, { b: {}, lv: {}, off: {} });
      if (pending === 0) draw();
    }));
  }
  // 보이는 달 + 이번 달·다음 달(다음 운행, 승인 대기 계산용)만 구독한다
  function syncWatches() {
    const need = new Set([thisYm, nextYm, viewYm]);
    for (const [ym, off] of subs) if (!need.has(ym)) { off(); subs.delete(ym); months.delete(ym); }
    need.forEach(watch);
  }

  // 지난 5개월 배차 수 (막대그래프) — 한 번만 읽는다
  const history = [];
  Promise.all([5, 4, 3, 2, 1].map((n) => getMonth(sid, addMonths(thisYm, -n)).catch(() => null)))
    .then((list) => { list.forEach((m) => history.push(m ? Object.values(m.b).filter(live).length : 0)); if (drawn) draw(); });

  syncWatches();

  function entries(ymList) {
    return ymList.flatMap((ym) => Object.entries(months.get(ym)?.b || {}).map(([id, en]) => ({ id, ...en })));
  }

  function draw() {
    drawn = true;
    const upcoming = entries([thisYm, nextYm]).filter((e) => e.d >= today && live(e))
      .sort((a, b) => (a.d + a.s).localeCompare(b.d + b.s));
    const next = upcoming.find((e) => e.d > today || e.e >= new Date().toTimeString().slice(0, 5));
    const waiting = upcoming.filter((e) => e.st === 'pending');
    const monthLive = entries([thisYm]).filter(live);
    const bars = [...history, monthLive.length];
    const prev = history[history.length - 1] ?? 0;
    const rate = usage(monthLive);
    const listItems = isManager ? waiting : upcoming.filter((e) => e.uid === session.user.uid);

    page.innerHTML = `
      <section class="bento">
        ${heroHtml(next)}
        <article class="card lift kpi">
          <div class="kpi__head"><span class="kpi__icon kpi__icon--pending">${icon('clock')}</span>승인 대기
            ${isManager ? `<a class="kpi__go" href="#/admin/inbox">처리 ${icon('arrow')}</a>` : ''}</div>
          <div class="kpi__num"><span>${waiting.length}</span><small>건</small></div>
          <div class="kpi__note">${waiting.length ? (isManager ? '접수함에서 승인·반려해 주세요' : '관리자가 확인하고 있어요') : '기다리는 신청이 없어요'}</div>
        </article>
        <article class="card lift kpi">
          <div class="kpi__head"><span class="kpi__icon">${icon('route')}</span>이번 달 배차</div>
          <div class="kpi__num"><span>${monthLive.length}</span><small>건</small></div>
          <div class="kpi__note">${monthLive.length - prev > 0 ? `지난달보다 <b>+${monthLive.length - prev}건</b>` : monthLive.length === prev ? '지난달과 같아요' : `지난달보다 ${prev - monthLive.length}건 적어요`}</div>
          <div class="bars" aria-hidden="true">${bars.map((v, i) => `<i style="height:${Math.max(8, (v / Math.max(...bars, 1)) * 100)}%;animation-delay:${i * 70}ms"></i>`).join('')}</div>
        </article>
        <article class="card lift kpi">
          <div class="kpi__head"><span class="kpi__icon">${icon('gauge')}</span>버스 가동률</div>
          <div class="kpi__num"><span>${rate.pct}</span><small>%</small></div>
          <div class="kpi__note">${rate.days ? `평일 ${rate.days}일 중 ${rate.used}일 배차` : '이번 달 평일이 없어요'}</div>
          <svg class="donut" viewBox="0 0 100 100" aria-hidden="true">
            <defs><linearGradient id="donut-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c026d3"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs>
            <circle class="donut__bg" cx="50" cy="50" r="40"/>
            <circle class="donut__fg" cx="50" cy="50" r="40" style="stroke-dashoffset:${251.3 * (1 - rate.pct / 100)}"/>
          </svg>
        </article>
      </section>
      <section class="dash-lower">
        ${calendarHtml()}
        ${listHtml(listItems)}
      </section>
      <button type="button" class="btn btn--primary fab" data-act="new">${icon('plus')}배차 신청</button>`;
  }

  // 이번 달 평일(공휴일·학사일정 휴업일 제외) 중 본교차량 배차가 있는 날의 비율
  function usage(list) {
    const [y, m] = thisYm.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    let days = 0;
    for (let i = 1; i <= last; i += 1) {
      const d = new Date(y, m - 1, i);
      const s = iso(d);
      const off = (schedule[s] || []).some((x) => x.kind === '휴업일');
      if (d.getDay() > 0 && d.getDay() < 6 && !holidayOf(holidays, s) && !off) days += 1;
    }
    const used = new Set(list.filter((e) => e.own).map((e) => e.d)).size;
    return { days, used, pct: days ? Math.min(100, Math.round((used / days) * 100)) : 0 };
  }

  function heroHtml(next) {
    if (!next) {
      return `
        <article class="hero hero--empty">
          ${icon('bus')}
          <div class="hero__main">
            <div class="hero__tag">다음 운행</div>
            <h3 class="hero__title">예정된 운행이 없어요</h3>
            <p class="hero__lead">달력에서 날짜를 눌러 배차를 신청해 보세요.</p>
          </div>
          <button type="button" class="hero__cta" data-act="new">${icon('plus')}배차 신청</button>
        </article>`;
    }
    const dday = Math.round((parseIso(next.d) - parseIso(today)) / 86400000);
    const st = statusOf(next);
    return `
      <article class="hero" data-booking="${esc(next.id)}" role="button" tabindex="0">
        ${icon('bus')}
        <div class="hero__main">
          <div class="hero__tag">다음 운행 <span class="hero__dday">${dday === 0 ? '오늘' : `D-${dday}`}</span>${md(next.d)}</div>
          <h3 class="hero__title">${esc(next.pur)}</h3>
          <div class="hero__chips">
            <span>${STATUS_LABEL[st]}</span><span>${esc(next.area)}</span>
            <span>${next.seats}인승 ${next.n}대${next.own ? '' : ' · 임차'}</span><span>${next.total}명</span>
          </div>
        </div>
        <div class="route">
          <div class="route__pt"><b>${next.s}</b><span>${esc(session.school.origin || session.school.name)}</span></div>
          <div class="route__line" aria-hidden="true">${icon('bus')}</div>
          <div class="route__pt route__pt--end"><b>${next.e}</b><span>${esc(next.dest)}</span></div>
        </div>
      </article>`;
  }

  function calendarHtml() {
    const [y, m] = viewYm.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const days = new Date(y, m, 0).getDate();
    const weeks = Math.ceil((first.getDay() + days) / 7);
    const start = new Date(y, m - 1, 1 - first.getDay());
    const month = months.get(viewYm) || { b: {}, lv: {}, off: {} };
    const byDay = {};
    for (const [id, en] of Object.entries(month.b)) if (live(en)) (byDay[en.d] ||= []).push({ id, ...en });

    const cells = Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const s = iso(d);
      const out = d.getMonth() !== m - 1;
      const hol = holidayOf(holidays, s);
      const sch = out ? [] : (schedule[s] || []).filter((x) => !(hol && x.kind === '공휴일'));
      const lv = out ? [] : leavesOn(month, s);
      const blocked = !out && isBlocked(month, s);
      const cls = ['cal__cell'];
      if (d.getDay() === 0 || hol) cls.push('is-red');
      if (d.getDay() === 6) cls.push('is-sat');
      if (out) cls.push('is-out');
      if (s === today) cls.push('is-today');
      if (blocked) cls.push('is-blocked');
      if (!out && s >= today && !hol) cls.push('is-open');

      let inner = `<span class="cal__num">${d.getDate()}</span>`;
      if (hol) inner += `<span class="cal__hol" title="${esc(hol)}">${esc(hol.replace(/^대체공휴일\(.*\)$/, '대체공휴일'))}</span>`;
      if (sch.length) inner += `<span class="cal__sch" title="${esc(sch.map((x) => x.name).join(', '))}">${esc(sch.map((x) => x.name).join(' · '))}</span>`;
      if (blocked) inner += `<span class="cal__block">신청불가 · ${esc([...new Set(lv.filter((l) => l.allDay).map((l) => l.type))].join('·'))}</span>`;
      for (const l of lv.filter((x) => !x.allDay)) inner += `<span class="cal__lv">${esc(l.type)} ${l.s}~${l.e}</span>`;
      inner += (out ? [] : (byDay[s] || []).sort((a, b) => a.s.localeCompare(b.s)))
        .map((e) => `<button type="button" class="ev ev--${statusOf(e)}" data-booking="${esc(e.id)}" title="${e.s}~${e.e} ${esc(e.dest)} · ${STATUS_LABEL[statusOf(e)]}"><time>${e.s}</time>${esc(e.pur)}</button>`)
        .join('');
      return `<div class="${cls.join(' ')}" role="gridcell" data-date="${s}" aria-label="${d.getMonth() + 1}월 ${d.getDate()}일">${inner}</div>`;
    }).join('');

    return `
      <article class="card cal">
        <div class="cal__head">
          <h3>${y}년 ${m}월</h3>
          <div class="cal__nav">
            <button type="button" class="cal__arrow" data-month="-1" aria-label="이전 달">${icon('chevronLeft')}</button>
            <button type="button" class="cal__arrow" data-month="1" aria-label="다음 달">${icon('chevronRight')}</button>
            ${viewYm !== thisYm ? '<button type="button" class="btn btn--soft btn--sm" data-month="0">오늘</button>' : ''}
          </div>
          <div class="cal__legend">
            <span><i class="lg lg--pending"></i>승인대기</span>
            <span><i class="lg lg--approved"></i>접수완료</span>
            <span><i class="lg lg--done"></i>운행완료</span>
            <span><i class="lg lg--blocked"></i>신청불가</span>
          </div>
        </div>
        <div class="cal__dow">${DOW.map((w) => `<div>${w}</div>`).join('')}</div>
        <div class="cal__grid" role="grid" style="--weeks:${weeks}">${cells}</div>
        ${holidays?.fixedOnly ? '<p class="cal__foot">공휴일 자료를 아직 받지 않아 양력 공휴일만 표시합니다.</p>' : ''}
      </article>`;
  }

  function listHtml(items) {
    const title = isManager ? '처리할 신청' : '내 신청';
    const body = items.length
      ? items.slice(0, 6).map((t) => {
        const d = parseIso(t.d);
        return `
          <button type="button" class="todo__item" data-booking="${esc(t.id)}">
            <div class="datechip"><small>${d.getMonth() + 1}월</small><b>${d.getDate()}</b></div>
            <div class="todo__text"><b>${esc(t.pur)}</b><span>${t.s} · ${esc(t.dest)} · ${esc(t.area)} · ${t.total}명${isManager ? ` · ${esc(t.who)}` : ''}</span></div>
            <span class="badge badge--${statusOf(t)}">${STATUS_LABEL[statusOf(t)]}</span>
          </button>`;
      }).join('')
      : `<div class="todo__empty">${icon('check')}<p>${isManager ? '처리할 신청이 없어요' : '다가오는 신청이 없어요'}</p></div>`;
    return `
      <article class="card todo">
        <div class="todo__head">
          <h3>${title}</h3>
          ${items.length ? `<span class="todo__count">${items.length}</span>` : ''}
          <a href="${isManager ? '#/admin/inbox' : '#/my'}">${isManager ? '접수함' : '전체 보기'} ${icon('arrow')}</a>
        </div>
        ${body}
      </article>`;
  }

  // ── 누르기 ──
  page.onclick = (e) => {
    const nav = e.target.closest('[data-month]');
    if (nav) {
      const n = Number(nav.dataset.month);
      viewYm = n === 0 ? thisYm : addMonths(viewYm, n);
      syncWatches();
      if (months.has(viewYm)) draw();
      return;
    }
    if (e.target.closest('[data-act="new"]')) { openBookingForm(session, {}); return; }
    const bk = e.target.closest('[data-booking]');
    if (bk) { showDetail(bk.dataset.booking); return; }
    const cell = e.target.closest('.cal__cell[data-date]');
    if (cell && !cell.classList.contains('is-out')) {
      const date = cell.dataset.date;
      if (date < today) { toast('지난 날짜는 신청할 수 없습니다.'); return; }
      const hol = holidayOf(holidays, date);
      if (hol) { toast(`공휴일(${hol})은 신청할 수 없습니다.`); return; }
      openBookingForm(session, { date });
    }
  };
  page.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.matches('.hero[data-booking]')) showDetail(e.target.dataset.booking);
  };

  async function showDetail(id) {
    const en = entries([...months.keys()]).find((x) => x.id === id);
    const bk = await getBooking(sid, id).catch(() => null);
    if (!bk && !en) { toast('신청 정보를 불러오지 못했습니다.', { type: 'error' }); return; }
    const st = statusOf(en || { st: bk.status, d: bk.date, e: bk.end });
    const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    await openDialog({
      title: bk ? bk.purpose : en.pur,
      body: `
        <p class="bdetail__status"><span class="badge badge--${st}">${STATUS_LABEL[st]}</span>${md(bk?.date || en.d)}</p>
        <dl class="bdetail">
          ${row('시간', `${bk?.start || en.s} ~ ${bk?.end || en.e}`)}
          ${row('목적지', esc(bk?.destination || en.dest))}
          ${row('구분', `${esc(bk?.area || en.area)} · ${(bk?.ownBus ?? en.own) ? '본교차량' : '외부 임차'}`)}
          ${row('차량', `${bk?.seats || en.seats}인승 ${bk?.count || en.n}대`)}
          ${bk ? row('인원', `교직원 ${bk.staffCount} · 학생 ${bk.studentCount} · <b>합계 ${bk.total}명</b>`) : row('인원', `${en.total}명`)}
          ${bk ? row('인솔자', esc(bk.leader)) : ''}
          ${row('신청자', `${esc(bk?.applicantName || en.who)}${bk ? ` <small>${esc(positionName(bk.positionId))}</small>` : ''}`)}
          ${bk?.note ? row('기타', esc(bk.note)) : ''}
        </dl>
        ${st === 'pending' ? '<p class="field__hint">승인·반려와 수정·취소 요청은 다음 단계(접수함·내 신청)에서 연결됩니다.</p>' : ''}`,
    });
  }

  if (!pending) draw();
}
