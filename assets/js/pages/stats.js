// 통계 (관리자·부관리자): 학년도(3월~다음 해 2월) 운행 통계, 엑셀 내려받기, 활동 기록
//  - 통계는 달력 요약 문서 12개만 읽는다 (무료 사용량 절약)
//  - 엑셀은 내려받을 때만 그 기간의 신청 문서를 읽고, 변환 도구(SheetJS)도 그때 불러온다
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { getMonth, todayIso, ymOf, addMonths } from '../data/bookings.js';
import { listLogs, LOG_ACTS, LOG_GROUPS } from '../data/logs.js';
import { exportBookings } from '../data/export.js';

// 차트 색 (validate_palette.js 로 확인: 밝은 화면 기준 모든 검사 통과)
const C1 = '#7c3aed'; // 관내 · 단일 계열
const C2 = '#ec4899'; // 관외

const yearOf = (date) => { const [y, m] = date.split('-').map(Number); return m >= 3 ? y : y - 1; };
const monthsOfYear = (y) => Array.from({ length: 12 }, (_, i) => addMonths(`${y}-03`, i));
const num = (n) => n.toLocaleString('ko-KR');

export async function renderStats(page, { session }) {
  const sid = session.school.id;
  const thisYear = yearOf(todayIso());
  let year = thisYear;
  let tab = 'stats';
  const cache = new Map(); // 학년도 → 달 요약 목록
  let logState = { items: [], cursor: null, loaded: false, group: 'all', busy: false };

  page.innerHTML = `
    <div class="stats">
      <div class="stats__bar">
        <div class="tabs" role="tablist">
          <button type="button" role="tab" class="tabs__btn is-on" data-tab="stats">통계</button>
          <button type="button" role="tab" class="tabs__btn" data-tab="logs">활동 기록</button>
        </div>
        <div class="stats__filters" data-slot="filters">
          <label class="stats__year">
            <span class="sr-only">학년도</span>
            <select class="input select" name="year">
              ${[thisYear, thisYear - 1, thisYear - 2].map((y) => `<option value="${y}">${y}학년도 (${y}.3~${y + 1}.2)</option>`).join('')}
            </select>
          </label>
          <button type="button" class="btn btn--soft" data-act="excel">${icon('download')}<span>엑셀 내려받기</span></button>
        </div>
      </div>
      <div data-slot="body"></div>
    </div>`;
  const body = page.querySelector('[data-slot="body"]');
  const tip = makeTip(page);

  async function loadYear(y) {
    if (!cache.has(y)) {
      const yms = monthsOfYear(y);
      const docs = await Promise.all(yms.map((ym) => getMonth(sid, ym).catch(() => ({ b: {} }))));
      cache.set(y, yms.map((ym, i) => ({ ym, b: docs[i].b || {} })));
    }
    return cache.get(y);
  }

  async function drawStats() {
    const prev = body.querySelector('.stats__grid');
    if (prev) prev.style.opacity = '0.5'; else body.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
    let months;
    try {
      months = await loadYear(year);
    } catch {
      body.innerHTML = `<div class="card share-empty">${icon('alert')}<p>통계를 불러오지 못했습니다. 새로고침해 주세요.</p></div>`;
      return;
    }
    if (tab !== 'stats') return;
    body.innerHTML = statsHtml(aggregate(months), year === thisYear);
  }

  async function drawLogs(more = false) {
    if (!logState.loaded || more) {
      if (logState.busy) return;
      logState.busy = true;
      if (!logState.loaded) body.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
      try {
        const r = await listLogs(sid, more ? logState.cursor : null);
        logState.items = more ? [...logState.items, ...r.items] : r.items;
        logState.cursor = r.cursor;
        logState.loaded = true;
      } catch (e) {
        console.error(e);
        body.innerHTML = `<div class="card share-empty">${icon('alert')}<p>활동 기록을 불러오지 못했습니다.</p></div>`;
        return;
      } finally {
        logState.busy = false;
      }
    }
    if (tab !== 'logs') return;
    body.innerHTML = logsHtml(logState);
  }

  page.onclick = async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t && t.dataset.tab !== tab) {
      tab = t.dataset.tab;
      page.querySelectorAll('.tabs__btn').forEach((b) => b.classList.toggle('is-on', b.dataset.tab === tab));
      page.querySelector('[data-slot="filters"]').hidden = tab !== 'stats';
      if (tab === 'stats') drawStats(); else drawLogs();
      return;
    }
    const g = e.target.closest('[data-group]');
    if (g) { logState.group = g.dataset.group; drawLogs(); return; }
    if (e.target.closest('[data-act="more"]')) { drawLogs(true); return; }
    const x = e.target.closest('[data-act="excel"]');
    if (x) {
      x.disabled = true;
      const span = x.querySelector('span');
      span.textContent = '만드는 중…';
      try {
        const n = await exportBookings(session, year);
        toast(n ? `${year}학년도 배차 ${n}건을 엑셀로 내려받았습니다.` : `${year}학년도에는 내려받을 배차가 없습니다.`, { type: n ? 'success' : 'info' });
      } catch (err) {
        console.error(err);
        toast('엑셀 파일을 만들지 못했습니다. 인터넷 연결을 확인해 주세요.', { type: 'error' });
      } finally {
        x.disabled = false;
        span.textContent = '엑셀 내려받기';
      }
    }
  };
  page.querySelector('select[name="year"]').addEventListener('change', (e) => { year = Number(e.target.value); drawStats(); });

  // 막대에 올리거나 포커스하면 값을 보여 준다
  const showTip = (e) => {
    const el = e.target.closest('[data-tip]');
    if (!el) { tip.hide(); return; }
    tip.show(el.querySelector('.cols__stack') || el, JSON.parse(el.dataset.tip));
  };
  page.addEventListener('pointerover', showTip);
  page.addEventListener('focusin', showTip);
  page.addEventListener('pointerleave', () => tip.hide());
  page.addEventListener('focusout', () => tip.hide());
  page.__cleanup = () => tip.remove();

  drawStats();
}

// ── 집계 ─────────────────────────────────────────
function aggregate(months) {
  const thisYm = ymOf(todayIso());
  const out = {
    months: months.map(({ ym }) => ({ ym, in: 0, out: 0 })),
    runs: 0, thisMonth: 0, outRuns: 0, people: 0, pending: 0,
    users: new Set(), buses: new Map(), who: new Map(), dest: new Map(),
  };
  const bump = (map, k, n = 1) => map.set(k, (map.get(k) || 0) + n);
  months.forEach(({ ym, b }, i) => {
    for (const en of Object.values(b)) {
      if (en.st === 'pending') { out.pending += 1; continue; }
      if (en.st !== 'approved') continue; // 접수완료·운행완료만 센다
      const n = en.n || 1;
      out.runs += 1;
      if (ym === thisYm) out.thisMonth += 1;
      if (en.area === '관외') { out.outRuns += 1; out.months[i].out += 1; } else out.months[i].in += 1;
      out.people += en.total || 0;
      out.users.add(en.uid);
      if (!en.own) bump(out.buses, '외부 임차', n);
      else if (en.bus) en.bus.split(', ').filter(Boolean).forEach((p) => bump(out.buses, p));
      else bump(out.buses, '차량 미지정', n);
      bump(out.who, en.who || '이름 없음');
      bump(out.dest, (en.dest || '').trim() || '목적지 없음');
    }
  });
  return out;
}

const top = (map, n = 10) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).slice(0, n);

// ── 그리기 ───────────────────────────────────────
function kpi(iconName, label, value, unit, sub = '') {
  return `
    <div class="card kpi kpi--compact">
      <div class="kpi__head"><span class="kpi__icon">${icon(iconName)}</span>${label}</div>
      <div class="kpi__num">${value}<small>${unit}</small></div>
      ${sub ? `<div class="kpi__sub">${sub}</div>` : ''}
    </div>`;
}

function statsHtml(a, current) {
  const pct = a.runs ? Math.round((a.outRuns / a.runs) * 100) : 0;
  const head = `
    <div class="stat-row stat-row--4">
      ${kpi('bus', current ? '이번 달 운행' : '학년도 운행', num(current ? a.thisMonth : a.runs), '건', current ? `학년도 누적 ${num(a.runs)}건` : '')}
      ${kpi('map', '관외 운행 비율', pct, '%', `관외 ${num(a.outRuns)}건 · 관내 ${num(a.runs - a.outRuns)}건`)}
      ${kpi('users', '이용 교직원', num(a.users.size), '명', '한 번 이상 운행을 신청한 사람')}
      ${kpi('route', '탑승 연인원', num(a.people), '명', '교직원+학생, 운행마다 더한 수')}
    </div>`;
  if (!a.runs) {
    return `${head}
      <div class="card"><div class="empty"><div class="empty__icon">${icon('chart')}</div>
        <p class="empty__title">이 학년도에는 승인된 운행이 아직 없어요</p>
        <p class="empty__desc">${a.pending ? `승인을 기다리는 신청이 ${a.pending}건 있습니다. ` : ''}운행이 쌓이면 월별·버스별·신청자별 통계를 보여 드려요.</p></div></div>`;
  }
  return `${head}
    <div class="stats__grid">
      <section class="card chart chart--wide">
        <header class="chart__head"><h3>월별 운행 건수</h3>
          <div class="chart__legend"><span><i style="background:${C1}"></i>관내</span><span><i style="background:${C2}"></i>관외</span></div>
        </header>
        ${columnsHtml(a.months)}
        <details class="chart__table"><summary>표로 보기</summary>
          <table><thead><tr><th>월</th><th>관내</th><th>관외</th><th>합계</th></tr></thead><tbody>
          ${a.months.map((m) => `<tr><td>${Number(m.ym.slice(5))}월</td><td>${m.in}</td><td>${m.out}</td><td>${m.in + m.out}</td></tr>`).join('')}
          </tbody></table></details>
      </section>
      ${barsCard('버스별 운행', top(a.buses, 12), '대', '배정된 차량 기준 · 외부 임차는 대수')}
      ${barsCard('신청자별 이용', top(a.who), '건', '많이 신청한 10명')}
      ${barsCard('자주 가는 목적지', top(a.dest), '건', '많이 간 10곳')}
    </div>
    ${a.pending ? `<p class="members__help">${icon('info')}<span>통계는 <b>접수완료·운행완료</b>만 셉니다. 승인대기 ${a.pending}건은 빠져 있습니다.</span></p>` : ''}`;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * step >= v) return k * step;
  return 10 * step;
}

function columnsHtml(months) {
  const max = niceMax(Math.max(...months.map((m) => m.in + m.out)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  return `
    <div class="cols" role="img" aria-label="월별 운행 건수 막대 그래프">
      <div class="cols__grid" aria-hidden="true">${ticks.slice().reverse().map((t) => `<span><em>${t}</em></span>`).join('')}</div>
      <div class="cols__plot">
        ${months.map((m) => {
    const total = m.in + m.out;
    const label = `${Number(m.ym.slice(0, 4))}년 ${Number(m.ym.slice(5))}월`;
    const tipData = esc(JSON.stringify({ title: label, rows: [['관내', `${m.in}건`, C1], ['관외', `${m.out}건`, C2], ['합계', `${total}건`]] }));
    return `
          <div class="cols__col" tabindex="0" data-tip="${tipData}" aria-label="${label} 관내 ${m.in}건, 관외 ${m.out}건">
            <div class="cols__stack" style="height:${(total / max) * 100}%">
              ${total ? `<b class="cols__val">${total}</b>` : ''}
              ${m.out ? `<i class="cols__seg" style="flex:${m.out};background:${C2}"></i>` : ''}
              ${m.in ? `<i class="cols__seg" style="flex:${m.in};background:${C1}"></i>` : ''}
            </div>
            <span class="cols__x">${Number(m.ym.slice(5))}월</span>
          </div>`;
  }).join('')}
      </div>
    </div>`;
}

function barsCard(title, rows, unit, sub) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return `
    <section class="card chart">
      <header class="chart__head"><h3>${title}</h3><small>${sub}</small></header>
      ${rows.length ? `<ol class="hbars">
        ${rows.map(([name, v]) => `
          <li class="hbars__row" tabindex="0" data-tip="${esc(JSON.stringify({ title: name, rows: [[title.replace(/별.*$/, ''), `${v}${unit}`, C1]] }))}">
            <span class="hbars__name" title="${esc(name)}">${esc(name)}</span>
            <span class="hbars__track"><i style="width:${(v / max) * 100}%;background:${C1}"></i></span>
            <b class="hbars__val">${num(v)}</b>
          </li>`).join('')}
      </ol>` : '<p class="sched__empty">자료가 없습니다.</p>'}
    </section>`;
}

// 값 풍선 (이름·값은 textContent 로 넣는다)
function makeTip(host) {
  const el = document.createElement('div');
  el.className = 'viz-tip';
  el.hidden = true;
  el.setAttribute('role', 'tooltip');
  document.body.append(el);
  return {
    show(target, data) {
      el.replaceChildren();
      const h = document.createElement('div');
      h.className = 'viz-tip__title';
      h.textContent = data.title;
      el.append(h);
      for (const [name, value, color] of data.rows) {
        const row = document.createElement('div');
        row.className = 'viz-tip__row';
        const key = document.createElement('i');
        if (color) key.style.background = color; else key.className = 'is-none';
        const v = document.createElement('b');
        v.textContent = value;
        const n = document.createElement('span');
        n.textContent = name;
        row.append(key, v, n);
        el.append(row);
      }
      el.hidden = false;
      const r = target.getBoundingClientRect();
      const w = el.offsetWidth;
      el.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`;
      el.style.top = `${Math.max(8, r.top - el.offsetHeight - 8)}px`;
    },
    hide() { el.hidden = true; },
    remove() { el.remove(); host.__tip = null; },
  };
}

// ── 활동 기록 ────────────────────────────────────
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
function logsHtml(st) {
  const group = LOG_GROUPS.find((g) => g.key === st.group) || LOG_GROUPS[0];
  const items = st.items.filter((l) => group.match(l.act));
  const byDay = new Map();
  for (const l of items) {
    const d = l.at?.toDate?.() || new Date();
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (!byDay.has(key)) byDay.set(key, { d, list: [] });
    byDay.get(key).list.push({ ...l, d });
  }
  const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `
    <div class="logs">
      <div class="chips" role="group" aria-label="기록 걸러 보기">
        ${LOG_GROUPS.map((g) => `<button type="button" class="chip ${g.key === st.group ? 'is-on' : ''}" data-group="${g.key}" aria-pressed="${g.key === st.group}">${g.label}</button>`).join('')}
      </div>
      <section class="card logs__list">
        ${items.length ? [...byDay.values()].map(({ d, list }) => `
          <h3 class="logs__day">${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})</h3>
          ${list.map((l) => `
            <div class="logs__row">
              <time>${hm(l.d)}</time>
              <span class="logs__act">${esc(LOG_ACTS[l.act] || l.act)}</span>
              <div class="logs__main"><b>${esc(l.target || '')}</b>${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</div>
              <span class="logs__who">${esc(l.name)}</span>
            </div>`).join('')}`).join('')
    : `<p class="sched__empty">${icon('history')}${st.items.length ? '이 종류의 기록이 아직 없습니다. [더 보기]로 지난 기록을 불러올 수 있어요.' : '아직 활동 기록이 없습니다.'}</p>`}
      </section>
      ${st.cursor ? '<button type="button" class="btn btn--soft logs__more" data-act="more"><span>더 보기</span></button>' : ''}
      <p class="members__help">${icon('info')}<span>누가 언제 무엇을 했는지 남는 기록입니다. 기록은 <b>추가만</b> 되고, 관리자도 고치거나 지울 수 없습니다.</span></p>
    </div>`;
}

