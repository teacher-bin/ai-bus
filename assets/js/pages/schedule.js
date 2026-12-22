// 학사일정 관리 (관리자·부관리자)
//  - 나이스 학사일정(매일 자동으로 받아 옴): 틀린 것은 숨기기 / 다시 표시
//  - 직접 넣은 일정: 추가·수정·삭제 (달력 요약 문서의 ev 에 저장 → 달력은 한 달에 문서 1개만 읽음)
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import {
  watchMonth, loadSchedule, loadHolidays, holidayOf, saveEvent, removeEvent, hideAutoEvent, EVENT_KINDS,
  todayIso, ymOf, addMonths, parseIso, daysBetween,
} from '../data/bookings.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const KIND_CLASS = { 행사: 'k-event', 휴업일: 'k-off', 방학: 'k-off', 시험: 'k-exam', 공휴일: 'k-hol', 기타: 'k-etc' };
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const range = (a, b) => (a === b ? md(a) : `${md(a)}~${md(b)}`);

export async function renderSchedule(page, { session }) {
  const sid = session.school.id;
  let ym = ymOf(todayIso());
  let month = null;
  let off = null;
  let auto = {};
  let holidays = null;
  let items = [];

  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  [auto, holidays] = await Promise.all([loadSchedule(sid), loadHolidays()]);

  function watch() {
    off?.();
    month = null;
    draw();
    off = watchMonth(sid, ym, (m) => { month = m; draw(); }, () => {
      page.querySelector('[data-slot="list"]').innerHTML = `<p class="sched__empty">${icon('alert')}학사일정을 불러오지 못했습니다. 새로고침해 주세요.</p>`;
    });
  }
  page.__cleanup = () => off?.();

  // 이 달의 일정 묶음: 나이스 일정은 같은 이름이 이어진 날을 한 줄로, 직접 넣은 일정은 한 줄씩
  function collect() {
    const [y, m] = ym.split('-').map(Number);
    const days = daysBetween(`${ym}-01`, `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`);
    const out = [];
    const open = new Map(); // 이름|숨김 → 이어지는 묶음
    for (const d of days) {
      const hidden = month?.hx?.[d.slice(8, 10)] || [];
      const seen = new Set();
      for (const it of auto[d] || []) {
        if (it.kind === '공휴일' && holidayOf(holidays, d)) continue; // 공휴일은 달력이 따로 보여 준다
        const isHidden = hidden.includes(it.name);
        const key = `${it.name}|${isHidden}`;
        seen.add(key);
        const g = open.get(key);
        if (g && g.dates[g.dates.length - 1] === addDay(d, -1)) g.dates.push(d);
        else {
          const ng = { type: 'auto', name: it.name, kind: it.kind, hidden: isHidden, dates: [d] };
          open.set(key, ng);
          out.push(ng);
        }
      }
    }
    for (const [id, e] of Object.entries(month?.ev || {})) out.push({ type: 'manual', id, ...e, dates: [e.from] });
    return out.sort((a, b) => (a.type === 'manual' ? (a.from < `${ym}-01` ? `${ym}-01` : a.from) : a.dates[0])
      .localeCompare(b.type === 'manual' ? (b.from < `${ym}-01` ? `${ym}-01` : b.from) : b.dates[0]));
  }

  function rowHtml(it, i) {
    const from = it.type === 'manual' ? it.from : it.dates[0];
    const to = it.type === 'manual' ? it.to : it.dates[it.dates.length - 1];
    const d = parseIso(from < `${ym}-01` ? `${ym}-01` : from);
    const acts = it.type === 'manual'
      ? `<button type="button" class="btn btn--soft btn--sm" data-act="edit" data-i="${i}"><span>수정</span></button>
         <button type="button" class="btn btn--ghost btn--sm mtable__del" data-act="remove" data-i="${i}"><span>삭제</span></button>`
      : `<button type="button" class="btn btn--ghost btn--sm" data-act="${it.hidden ? 'show' : 'hide'}" data-i="${i}"><span>${it.hidden ? '다시 표시' : '숨기기'}</span></button>`;
    return `
      <div class="sched__row${it.hidden ? ' is-hidden' : ''}">
        <div class="sched__date"><b>${d.getDate()}</b><small>${DOW[d.getDay()]}</small></div>
        <div class="sched__main">
          <div class="sched__title">
            <span class="sched__kind ${KIND_CLASS[it.kind] || 'k-etc'}">${esc(it.kind)}</span>
            <b>${esc(it.name)}</b>
          </div>
          <small>${range(from, to)}${from.slice(0, 7) !== to.slice(0, 7) ? ' (여러 달)' : ''} · ${it.type === 'manual' ? '직접 넣음' : '나이스'}${it.hidden ? ' · 숨김 — 달력에 안 보임' : ''}</small>
        </div>
        <div class="sched__acts">${acts}</div>
      </div>`;
  }

  function draw() {
    const [y, m] = ym.split('-').map(Number);
    if (!page.querySelector('.sched')) {
      page.innerHTML = `
        <div class="sched">
          <section class="card sched__head">
            <div class="sched__nav">
              <button type="button" class="icon-btn" data-nav="-1" aria-label="이전 달">‹</button>
              <h2 data-slot="ym"></h2>
              <button type="button" class="icon-btn" data-nav="1" aria-label="다음 달">›</button>
              <button type="button" class="btn btn--ghost btn--sm" data-nav="0"><span>이번 달</span></button>
            </div>
            <button type="button" class="btn btn--primary" data-act="add">${icon('plus')}<span>일정 추가</span></button>
          </section>
          <section class="card sched__list" data-slot="list"></section>
          <p class="members__help">${icon('info')}<span>
            <b>나이스</b> 학사일정은 매일 새벽 자동으로 받아 옵니다. 틀린 일정은 <b>숨기기</b>, 빠진 일정은 <b>일정 추가</b>로 넣어 주세요.
            직접 넣은 일정은 자동 갱신 때 지워지지 않습니다. 휴업일·방학은 달력의 버스 이용률 계산에서 빠집니다.
          </span></p>
        </div>`;
    }
    page.querySelector('[data-slot="ym"]').textContent = `${y}년 ${m}월`;
    const list = page.querySelector('[data-slot="list"]');
    if (!month) { list.innerHTML = '<div class="share-empty"><div class="spinner"></div></div>'; return; }
    items = collect();
    list.innerHTML = items.length
      ? items.map(rowHtml).join('')
      : `<p class="sched__empty">${icon('calendar')}이 달에는 학사일정이 없습니다.</p>`;
  }

  page.onclick = async (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      const n = Number(nav.dataset.nav);
      ym = n === 0 ? ymOf(todayIso()) : addMonths(ym, n);
      watch();
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const it = items[Number(btn.dataset.i)];
    const act = btn.dataset.act;
    try {
      if (act === 'add') await openEventForm(sid, null, ym);
      else if (act === 'edit') await openEventForm(sid, it, ym);
      else if (act === 'remove') {
        if (!(await confirmDialog({ title: '일정 삭제', body: `<p><b>${esc(it.name)}</b>(${range(it.from, it.to)})을(를) 삭제할까요?</p>`, ok: '삭제', danger: true }))) return;
        await removeEvent(sid, it);
        toast('일정을 삭제했습니다.');
      } else if (act === 'hide' || act === 'show') {
        await hideAutoEvent(sid, it.dates, it.name, act === 'hide');
        toast(act === 'hide' ? `"${it.name}"을(를) 달력에서 숨겼습니다.` : `"${it.name}"을(를) 다시 표시합니다.`);
      }
    } catch (err) {
      console.error(err);
      toast('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  };

  watch();
}

function addDay(d, n) {
  const x = parseIso(d);
  x.setDate(x.getDate() + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

// 일정 추가·수정 창
function openEventForm(sid, ev, ym) {
  const first = ev?.from || (ymOf(todayIso()) === ym ? todayIso() : `${ym}-01`);
  return openDialog({
    title: ev ? '학사일정 수정' : '학사일정 추가',
    body: `
      <div class="form">
        <label class="field"><span class="field__label">일정 이름</span>
          <input class="input" name="name" maxlength="30" required value="${esc(ev?.name || '')}" placeholder="예) 현장체험학습의 날, 수학여행"></label>
        <div class="field"><span class="field__label">구분</span>
          <div class="seg seg--full" role="radiogroup">
            ${EVENT_KINDS.map((k) => { const on = (ev?.kind || '행사') === k; return `<label class="seg__btn ${on ? 'is-on' : ''}"><input type="radio" name="kind" value="${k}" ${on ? 'checked' : ''}>${k}</label>`; }).join('')}
          </div></div>
        <div class="form__row form__row--even">
          <label class="field"><span class="field__label">시작일</span><input class="input" type="date" name="from" required value="${first}"></label>
          <label class="field"><span class="field__label">종료일</span><input class="input" type="date" name="to" required value="${ev?.to || first}"></label>
        </div>
        <p class="form__error" role="alert" hidden></p>
      </div>`,
    actions: [
      { label: '취소', value: null, close: true },
      { label: ev ? '저장' : '추가', value: 'save', kind: 'btn--primary' },
    ],
    onOpen: (d, form) => {
      form.addEventListener('change', () => form.querySelectorAll('.seg__btn').forEach((l) => l.classList.toggle('is-on', l.querySelector('input').checked)));
      form.from.addEventListener('change', () => { if (!form.to.value || form.to.value < form.from.value) form.to.value = form.from.value; });
    },
    onAction: async (_v, form) => {
      const err = form.querySelector('.form__error');
      const f = { name: form.name.value.trim(), kind: form.querySelector('input[name="kind"]:checked')?.value || '행사', from: form.from.value, to: form.to.value };
      const fail = (m) => { err.textContent = m; err.hidden = false; return false; };
      if (!f.name) return fail('일정 이름을 적어 주세요.');
      if (!f.from || !f.to) return fail('날짜를 골라 주세요.');
      if (f.to < f.from) return fail('종료일이 시작일보다 앞설 수 없습니다.');
      if (daysBetween(f.from, f.to).length > 120) return fail('한 일정은 120일까지 넣을 수 있습니다.');
      await saveEvent(sid, f, ev);
      toast(ev ? '일정을 고쳤습니다.' : '일정을 추가했습니다.', { type: 'success' });
      return true;
    },
  });
}
