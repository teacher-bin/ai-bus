// 내 신청 — 다가오는 운행 / 지난 운행 / 반려·취소 (실시간)
import { icon } from '../ui/icons.js';
import { watchMine, todayIso, statusOf } from '../data/bookings.js';
import { bookingCard, openBookingDetail, runAction } from './booking-actions.js';
import { openBookingForm } from './booking-form.js';

export async function renderMy(page, { session }) {
  const sid = session.school.id;
  let list = null;
  let byId = new Map();
  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  page.__cleanup = watchMine(sid, session.member.id, (l) => { list = l; draw(); }, () => {
    page.innerHTML = `<div class="card share-empty">${icon('alert')}<p>내 신청을 불러오지 못했습니다. 새로고침해 주세요.</p></div>`;
  });

  function draw() {
    const today = todayIso();
    byId = new Map(list.map((b) => [b.id, b]));
    const st = (b) => statusOf({ st: b.status, d: b.date, e: b.end });
    const asc = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
    const groups = [
      ['다가오는 운행', list.filter((b) => ['pending', 'approved'].includes(st(b)) && b.date >= today).sort(asc),
        '다가오는 신청이 없어요. 달력에서 날짜를 눌러 신청해 보세요.'],
      ['지난 운행', list.filter((b) => st(b) === 'done' || (st(b) === 'pending' && b.date < today)).sort(asc).reverse().slice(0, 20), ''],
      ['반려·취소', list.filter((b) => ['rejected', 'cancelled'].includes(b.status)).sort(asc).reverse().slice(0, 20), ''],
    ];
    page.innerHTML = `
      <div class="my">
        ${groups.map(([title, items, empty]) => (items.length || empty ? `
          <section class="my__group">
            <h2 class="my__title">${title}${items.length ? `<span class="tabs__n">${items.length}</span>` : ''}</h2>
            <div class="bk-list">
              ${items.length ? items.map((b) => bookingCard(session, b, { who: false })).join('')
                : `<div class="card share-empty">${icon('calendar')}<p>${empty}</p>
                    <button type="button" class="btn btn--primary" data-new>${icon('plus')}<span>배차 신청</span></button></div>`}
            </div>
          </section>` : '')).join('')}
      </div>`;
  }

  page.onclick = async (e) => {
    if (e.target.closest('[data-new]')) { openBookingForm(session, {}); return; }
    const a = e.target.closest('[data-act]');
    if (a) { const bk = byId.get(a.dataset.id); if (bk) runAction(session, bk, a.dataset.act); return; }
    const card = e.target.closest('[data-open]');
    if (card) openBookingDetail(session, byId.get(card.dataset.open) || card.dataset.open);
  };
}
