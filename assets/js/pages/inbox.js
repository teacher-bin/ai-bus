// 접수함 (관리자·부관리자) — 승인대기 / 변경 요청 / 처리한 신청
// 승인대기·변경 요청은 실시간으로 받는다.
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { watchInbox, listHandled, getMonth, leavesOn, isBlocked, isLive, ymOf } from '../data/bookings.js';
import { bookingCard, openBookingDetail, runAction } from './booking-actions.js';

export async function renderInbox(page, { session }) {
  const sid = session.school.id;
  let tab = 'pending';
  let data = null;
  let handled = null;
  const months = new Map(); // 겹침·근무상황 안내용
  let byId = new Map();

  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  const off = watchInbox(sid, (d) => { data = d; loadMonths(); draw(); }, () => {
    page.innerHTML = `<div class="card share-empty">${icon('alert')}<p>접수함을 불러오지 못했습니다. 새로고침해 주세요.</p></div>`;
  });
  page.__cleanup = off;

  async function loadMonths() {
    const need = new Set([...data.pending, ...data.req].map((b) => ymOf(b.date)));
    const fresh = [...need].filter((ym) => !months.has(ym));
    if (!fresh.length) return;
    await Promise.all(fresh.map(async (ym) => months.set(ym, await getMonth(sid, ym).catch(() => null))));
    draw();
  }

  function hintOf(bk) {
    const m = months.get(ymOf(bk.date));
    if (!m) return '';
    const out = [];
    const same = Object.entries(m.b).filter(([id, en]) => id !== bk.id && en.d === bk.date && isLive(en) && bk.start < en.e && en.s < bk.end);
    if (same.length) out.push(`같은 시간대 다른 신청 ${same.length}건`);
    if (bk.ownBus && isBlocked(m, bk.date)) out.push('종일 근무상황 있음');
    const part = leavesOn(m, bk.date).filter((l) => !l.allDay && bk.start < l.e && l.s < bk.end);
    if (part.length) out.push(`근무상황 ${part.map((l) => `${l.type} ${l.s}~${l.e}`).join(', ')}`);
    return out.length ? `${icon('alert')}${esc(out.join(' · '))}` : '';
  }

  function draw() {
    if (!data) return;
    const sortAsc = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
    const lists = {
      pending: [...data.pending].sort(sortAsc),
      req: [...data.req].filter((b) => b.status === 'approved').sort(sortAsc),
      handled: handled || [],
    };
    byId = new Map([...lists.pending, ...lists.req, ...lists.handled].map((b) => [b.id, b]));
    const items = lists[tab];
    const empty = {
      pending: '승인을 기다리는 신청이 없어요',
      req: '처리할 수정·취소 요청이 없어요',
      handled: handled ? '최근 처리한 신청이 없어요' : '불러오는 중…',
    };
    page.innerHTML = `
      <div class="inbox">
        <div class="tabs" role="tablist">
          ${[['pending', '승인대기', lists.pending.length], ['req', '변경 요청', lists.req.length], ['handled', '처리한 신청', null]]
            .map(([k, label, n]) => `<button type="button" role="tab" class="tabs__btn ${tab === k ? 'is-on' : ''}" aria-selected="${tab === k}" data-tab="${k}">${label}${n ? `<span class="tabs__n">${n}</span>` : ''}</button>`).join('')}
        </div>
        <section class="bk-list">
          ${items.length
            ? items.map((b) => bookingCard(session, b, { hint: tab === 'handled' ? '' : hintOf(b) })).join('')
            : `<div class="card share-empty">${icon('check')}<p>${empty[tab]}</p></div>`}
        </section>
        ${tab === 'handled' && handled ? '<p class="cal__foot">최근 처리한 40건까지 보입니다. 지난 운행은 달력에서도 볼 수 있어요.</p>' : ''}
      </div>`;
  }

  async function loadHandled() {
    handled = await listHandled(sid).catch(() => []);
    handled = handled.filter((b) => b.date >= addDays(-60)); // 너무 오래된 것은 빼기
    draw();
  }

  page.onclick = async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) {
      tab = t.dataset.tab;
      draw();
      if (tab === 'handled') loadHandled();
      return;
    }
    const a = e.target.closest('[data-act]');
    if (a) {
      const bk = byId.get(a.dataset.id);
      if (bk && await runAction(session, bk, a.dataset.act) && tab === 'handled') loadHandled();
      return;
    }
    const card = e.target.closest('[data-open]');
    if (card) {
      const bk = byId.get(card.dataset.open);
      if (await openBookingDetail(session, bk || card.dataset.open) && tab === 'handled') loadHandled();
    }
  };
}

function addDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
