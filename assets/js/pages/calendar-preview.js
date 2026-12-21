// 첫 화면(배차 캘린더) 미리보기
// - 다음 운행, 승인 대기, 이번 달 운행, 버스 가동률 요약 + 월 달력 + 처리할 신청
// - 미리보기 모드(?preview)에서는 예시 데이터, 실제 로그인에서는 빈 상태로 보여 준다.
// - 실제 데이터 연결은 4단계(캘린더·신청)와 5단계(승인)에서 이 화면을 바꿔 끼운다.
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { isPreview } from '../auth.js';
import { toast } from '../ui/toast.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

// 양력 고정 공휴일 (음력 공휴일·대체공휴일은 2단계 이후 공휴일 데이터 파일로 대체)
const FIXED_HOLIDAYS = {
  '01-01': '신정', '03-01': '삼일절', '05-05': '어린이날', '06-06': '현충일',
  '08-15': '광복절', '10-03': '개천절', '10-09': '한글날', '12-25': '성탄절',
};

function addDays(base, n) {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}
const key = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const pad = (n) => String(n).padStart(2, '0');
const md = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`;

// 미리보기용 예시 데이터 — 오늘을 기준으로 앞뒤에 배치
function demoData(today) {
  const events = {};
  const put = (offset, status, time, title) => {
    const k = key(addDays(today, offset));
    (events[k] ||= []).push({ status, time, title });
  };
  put(-18, 'done', '09:00', '3학년 체험학습');
  put(-16, 'done', '13:00', '학생회 봉사');
  put(-11, 'done', '09:30', '5·6학년 진로체험');
  put(-9, 'done', '10:00', '축구 대회');
  put(-4, 'done', '09:00', '2학년 생태체험');
  put(2, 'approved', '09:00', '4학년 문화체험');
  put(4, 'pending', '13:30', '학년말 행사');
  put(8, 'pending', '10:00', '돌봄교실 체험');
  put(10, 'pending', '09:00', '교직원 연수');
  put(10, 'approved', '14:00', '방과후 공연');

  const blocked = { [key(addDays(today, 3))]: '연가', [key(addDays(today, 9))]: '출장' };

  return {
    events,
    blocked,
    next: {
      date: addDays(today, 2),
      title: '4학년 문화체험',
      from: { time: '09:00', place: '하동초등학교' },
      to: { time: '10:10', place: '진주 경남문화예술회관' },
      chips: ['관외', '45인승 1대', '학생 38 · 교직원 4'],
    },
    pending: 3,
    monthTrips: 11,
    monthDelta: 2,
    bars: [6, 9, 12, 14, 9, 11],
    rate: 68,
    rateNote: '수업일 19일 중 13일 운행',
    todo: [
      { date: addDays(today, 4), title: '학년말 행사 이동', sub: '13:30 · 문화예술회관 · 관내 · 52명' },
      { date: addDays(today, 8), title: '돌봄교실 체험', sub: '10:00 · 하동 녹차연구소 · 18명' },
      { date: addDays(today, 10), title: '교직원 연수 이동', sub: '09:00 · 창원 · 관외 · 24명' },
    ],
  };
}

function emptyData() {
  return {
    events: {}, blocked: {}, next: null, pending: 0, monthTrips: 0, monthDelta: 0,
    bars: [0, 0, 0, 0, 0, 0], rate: 0, rateNote: '운행 기록이 쌓이면 보여 드려요', todo: [],
  };
}

function heroHtml(next, today) {
  if (!next) {
    return `
      <article class="hero hero--empty">
        ${icon('bus')}
        <div class="hero__main">
          <div class="hero__tag">다음 운행</div>
          <h3 class="hero__title">예정된 운행이 없어요</h3>
          <p class="hero__lead">달력에서 날짜를 눌러 첫 배차를 신청해 보세요.</p>
        </div>
        <button type="button" class="hero__cta" data-action="new">${icon('plus')}배차 신청</button>
      </article>`;
  }
  const dday = Math.round((next.date - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  return `
    <article class="hero">
      ${icon('bus')}
      <div class="hero__main">
        <div class="hero__tag">다음 운행 <span class="hero__dday">${dday === 0 ? '오늘' : `D-${dday}`}</span>${md(next.date)}</div>
        <h3 class="hero__title">${esc(next.title)}</h3>
        <div class="hero__chips">${next.chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>
      </div>
      <div class="route">
        <div class="route__pt"><b>${next.from.time}</b><span>${esc(next.from.place)}</span></div>
        <div class="route__line" aria-hidden="true">${icon('bus')}</div>
        <div class="route__pt route__pt--end"><b>${next.to.time}</b><span>${esc(next.to.place)}</span></div>
      </div>
    </article>`;
}

function calendarHtml(today, data) {
  const y = today.getFullYear();
  const m = today.getMonth();
  const first = new Date(y, m, 1);
  const days = new Date(y, m + 1, 0).getDate();
  const weeks = Math.ceil((first.getDay() + days) / 7);
  const start = addDays(first, -first.getDay());

  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const d = addDays(start, i);
    const k = key(d);
    const out = d.getMonth() !== m;
    const hol = FIXED_HOLIDAYS[`${pad(d.getMonth() + 1)}-${pad(d.getDate())}`];
    const blocked = !out && data.blocked[k];
    const cls = ['cal__cell'];
    if (d.getDay() === 0 || hol) cls.push('is-red');
    if (d.getDay() === 6) cls.push('is-sat');
    if (out) cls.push('is-out');
    if (key(today) === k) cls.push('is-today');
    if (blocked) cls.push('is-blocked');

    let inner = `<span class="cal__num">${d.getDate()}</span>`;
    if (hol) inner += `<span class="cal__hol">${hol}</span>`;
    if (blocked) inner += `<span class="cal__block">신청불가 · ${blocked}</span>`;
    const evs = out ? [] : data.events[k] || [];
    inner += evs
      .map((e) => `<span class="ev ev--${e.status}" title="${e.time} ${esc(e.title)}"><time>${e.time}</time>${esc(e.title)}</span>`)
      .join('');
    return `<div class="${cls.join(' ')}" role="gridcell" aria-label="${d.getMonth() + 1}월 ${d.getDate()}일">${inner}</div>`;
  }).join('');

  return `
    <article class="card cal">
      <div class="cal__head">
        <h3>${y}년 ${m + 1}월</h3>
        <div class="cal__nav">
          <button type="button" class="cal__arrow" data-demo="month" aria-label="이전 달">${icon('chevronLeft')}</button>
          <button type="button" class="cal__arrow" data-demo="month" aria-label="다음 달">${icon('chevronRight')}</button>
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
    </article>`;
}

function todoHtml(todo) {
  const body = todo.length
    ? todo
        .map(
          (t) => `
        <div class="todo__item">
          <div class="datechip"><small>${t.date.getMonth() + 1}월</small><b>${t.date.getDate()}</b></div>
          <div class="todo__text"><b>${esc(t.title)}</b><span>${esc(t.sub)}</span></div>
          <div class="todo__act">
            <button type="button" class="btn btn--ink btn--sm" data-demo="approve">승인</button>
            <button type="button" class="btn btn--soft btn--sm" data-demo="approve">반려</button>
          </div>
        </div>`,
        )
        .join('')
    : `<div class="todo__empty">${icon('check')}<p>처리할 신청이 없어요</p></div>`;
  return `
    <article class="card todo">
      <div class="todo__head">
        <h3>처리할 신청</h3>
        ${todo.length ? `<span class="todo__count">${todo.length}</span>` : ''}
        <a href="#/admin/inbox">접수함 ${icon('arrow')}</a>
      </div>
      ${body}
    </article>`;
}

export function renderCalendarPreview(el) {
  const today = new Date();
  const data = isPreview ? demoData(today) : emptyData();
  const maxBar = Math.max(...data.bars, 1);

  // PC에서는 달력이 남은 화면 높이를 꽉 채운다 (layout: .page--fill)
  el.classList.add('page--fill');
  el.innerHTML = `
    <section class="bento">
      ${heroHtml(data.next, today)}

      <article class="card lift kpi">
        <div class="kpi__head"><span class="kpi__icon kpi__icon--pending">${icon('clock')}</span>승인 대기
          <a class="kpi__go" href="#/admin/inbox">처리 ${icon('arrow')}</a></div>
        <div class="kpi__num"><span data-count="${data.pending}">0</span><small>건</small></div>
        <div class="kpi__note">${data.pending ? '접수함에서 승인·반려해 주세요' : '기다리는 신청이 없어요'}</div>
      </article>

      <article class="card lift kpi">
        <div class="kpi__head"><span class="kpi__icon">${icon('route')}</span>이번 달 운행</div>
        <div class="kpi__num"><span data-count="${data.monthTrips}">0</span><small>건</small></div>
        <div class="kpi__note">${data.monthDelta > 0 ? `지난달보다 <b>+${data.monthDelta}건</b>` : '지난달과 같아요'}</div>
        <div class="bars" aria-hidden="true">${data.bars
          .map((v, i) => `<i style="height:${Math.max(8, (v / maxBar) * 100)}%;animation-delay:${i * 70}ms"></i>`)
          .join('')}</div>
      </article>

      <article class="card lift kpi">
        <div class="kpi__head"><span class="kpi__icon">${icon('gauge')}</span>버스 가동률</div>
        <div class="kpi__num"><span data-count="${data.rate}">0</span><small>%</small></div>
        <div class="kpi__note">${esc(data.rateNote)}</div>
        <svg class="donut" viewBox="0 0 100 100" aria-hidden="true">
          <defs><linearGradient id="donut-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c026d3"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs>
          <circle class="donut__bg" cx="50" cy="50" r="40"/>
          <circle class="donut__fg" cx="50" cy="50" r="40" data-pct="${data.rate}"/>
        </svg>
      </article>
    </section>

    <section class="dash-lower">
      ${calendarHtml(today, data)}
      ${todoHtml(data.todo)}
    </section>

    <button type="button" class="btn btn--primary fab" data-action="new">${icon('plus')}배차 신청</button>`;

  el.querySelectorAll('[data-demo]').forEach((b) =>
    b.addEventListener('click', () =>
      toast(b.dataset.demo === 'approve' ? '승인·반려는 5단계에서 연결됩니다.' : '달 이동은 4단계에서 연결됩니다.'),
    ),
  );
  animateNumbers(el);
}

// 숫자가 0에서 차오르고, 원 그래프가 그려지는 움직임
function animateNumbers(root) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll('[data-count]').forEach((node) => {
    const to = Number(node.dataset.count);
    if (reduce || to === 0) { node.textContent = String(to); return; }
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 1000);
      node.textContent = String(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  root.querySelectorAll('.donut__fg').forEach((c) => {
    const target = 251.3 * (1 - Number(c.dataset.pct) / 100);
    if (reduce) { c.style.strokeDashoffset = target; return; }
    requestAnimationFrame(() => requestAnimationFrame(() => { c.style.strokeDashoffset = target; }));
  });
}
