// 배차 신청서 (가운데 창) — 달력 날짜 누르기, [배차 신청] 버튼에서 연다
//  mode: 'new'(새 신청) | 'edit'(승인대기 신청 직접 수정) | 'request'(접수완료 신청 수정 요청)
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog } from '../ui/dialog.js';
import { showError } from './gate.js';
import { listBuses } from '../data/buses.js';
import {
  createBooking, editOwnPending, requestEdit, EDIT_KEYS, fieldsOf, getMonth, loadHolidays, holidayOf, leavesOn, isBlocked, isLive, todayIso, ymOf, parseIso,
} from '../data/bookings.js';

const HIRE_SEATS = [12, 15, 25, 28, 35, 45]; // 외부 임차 때 고를 인승
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dateLabel = (s) => { const d = parseIso(s); return `${d.getMonth() + 1}월 ${d.getDate()}일(${DOW[d.getDay()]})`; };

let opening = false;

export async function openBookingForm(session, { date, booking = null, mode = 'new' } = {}) {
  if (opening || !session?.school || !session.member) return false;
  opening = true;
  const sid = session.school.id;
  let buses = [];
  let holidays = null;
  try {
    [buses, holidays] = await Promise.all([listBuses(sid).catch(() => []), loadHolidays()]);
  } finally {
    opening = false;
  }
  const active = buses.filter((b) => b.active);
  const busSeats = [...new Set(active.map((b) => b.seats))].sort((a, b) => a - b);
  const today = todayIso();
  const bk = booking ? (mode === 'request' && booking.req?.type === 'edit' ? { ...booking, ...booking.req.data } : booking) : null;
  const startDate = bk ? bk.date : date && date >= today ? date : today;
  const month = { ym: '', data: null };
  let saved = false;
  const v = (k, d) => (bk ? esc(String(bk[k])) : d);
  const titles = { new: '배차 신청', edit: '신청 수정', request: '수정 요청' };
  const oks = { new: '신청하기', edit: '수정하기', request: '요청 보내기' };

  await openDialog({
    title: titles[mode],
    wide: true,
    className: 'dlg--booking',
    body: `
      <div class="form bform">
        <div class="bform__r3">
          <label class="field"><span class="field__label">운행일</span>
            <input class="input" type="date" name="date" min="${today}" value="${startDate}" required></label>
          <label class="field"><span class="field__label">출발</span>
            <input class="input" type="time" name="start" value="${v('start', '09:00')}" step="600" required></label>
          <label class="field"><span class="field__label">복귀</span>
            <input class="input" type="time" name="end" value="${v('end', '12:00')}" step="600" required></label>
        </div>
        ${mode === 'request' ? '<p class="notice-box">접수완료된 신청이라 바로 바뀌지 않고, <b>관리자가 반영하면</b> 바뀝니다. 그때까지는 원래 내용으로 운행이 잡혀 있습니다.</p>' : ''}
        <div class="bform__alerts" data-slot="alerts" aria-live="polite"></div>
        <div class="form__row form__row--even">
          <div class="field"><span class="field__label">구분</span>
            <div class="seg seg--full" role="radiogroup" aria-label="관내·관외">
              ${['관내', '관외'].map((a) => { const on = (bk ? bk.area : '관내') === a; return `<label class="seg__btn ${on ? 'is-on' : ''}"><input type="radio" name="area" value="${a}" ${on ? 'checked' : ''}>${a}</label>`; }).join('')}
            </div></div>
          <div class="field"><span class="field__label">차량</span>
            <div class="seg seg--full" role="radiogroup" aria-label="본교차량·외부 임차">
              <label class="seg__btn ${!bk || bk.ownBus ? 'is-on' : ''}"><input type="radio" name="own" value="y" ${!bk || bk.ownBus ? 'checked' : ''}>본교차량</label>
              <label class="seg__btn ${bk && !bk.ownBus ? 'is-on' : ''}"><input type="radio" name="own" value="n" ${bk && !bk.ownBus ? 'checked' : ''}>외부 임차</label>
            </div></div>
        </div>
        <div class="bform__r3">
          <label class="field"><span class="field__label">인승</span>
            <select class="select" name="seats" required></select></label>
          <label class="field"><span class="field__label">대수</span>
            <input class="input" type="number" name="count" min="1" max="10" value="${v('count', '1')}" inputmode="numeric" required></label>
          <label class="field"><span class="field__label">인솔자</span>
            <input class="input" name="leader" maxlength="20" value="${bk ? esc(bk.leader) : esc(session.member.name)}" required></label>
        </div>
        <div class="form__row form__row--even">
          <label class="field"><span class="field__label">목적지</span>
            <input class="input" name="destination" maxlength="60" value="${v('destination', '')}" placeholder="예: 진주 경남문화예술회관" required></label>
          <label class="field"><span class="field__label">신청 목적</span>
            <input class="input" name="purpose" maxlength="100" value="${v('purpose', '')}" placeholder="예: 4학년 문화체험학습" required></label>
        </div>
        <div class="bform__r3">
          <label class="field"><span class="field__label">교직원</span>
            <input class="input" type="number" name="staffCount" min="0" max="999" value="${v('staffCount', '1')}" inputmode="numeric"></label>
          <label class="field"><span class="field__label">학생</span>
            <input class="input" type="number" name="studentCount" min="0" max="999" value="${v('studentCount', '0')}" inputmode="numeric"></label>
          <div class="field"><span class="field__label">합계 (자동)</span>
            <output class="bform__total" name="total">${bk ? bk.total : 1}명</output></div>
        </div>
        <label class="field"><span class="field__label">기타 요청 <small>(선택)</small></span>
          <textarea class="input bform__note" name="note" maxlength="300" rows="2" placeholder="예: 출발 장소 후문, 휠체어 이용 학생 1명">${bk ? esc(bk.note) : ''}</textarea></label>
        ${mode === 'request' ? `<label class="field"><span class="field__label">요청 사유 <small>(선택)</small></span>
          <input class="input" name="reason" maxlength="200" value="${booking.req?.reason ? esc(booking.req.reason) : ''}" placeholder="예: 공연 시간이 1시간 늦춰졌습니다"></label>` : ''}
      </div>`,
    actions: [
      { label: '취소', value: null, close: true },
      { label: oks[mode], value: 'save', kind: 'btn--primary' },
    ],
    onOpen: (_d, form) => {
      const el = (n) => form.elements[n];
      const syncSeg = () => form.querySelectorAll('.seg__btn').forEach((l) => l.classList.toggle('is-on', l.querySelector('input').checked));
      const own = () => form.querySelector('input[name="own"]:checked').value === 'y';

      let first = true;
      function fillSeats() {
        const keep = first && bk ? bk.seats : Number(el('seats').value) || 0;
        first = false;
        const list = [...(own() ? busSeats : HIRE_SEATS)];
        if (keep && !list.includes(keep) && bk && own() === bk.ownBus) list.push(keep);
        list.sort((a, b) => a - b);
        el('seats').innerHTML = list.length
          ? list.map((s) => {
            const plates = own() ? active.filter((b) => b.seats === s).map((b) => b.plate).join(', ') : '';
            return `<option value="${s}">${s}인승${plates ? ` (${esc(plates)})` : ''}</option>`;
          }).join('')
          : '<option value="">등록된 버스가 없어요</option>';
        if (list.includes(keep)) el('seats').value = String(keep);
      }

      function total() {
        const n = (Number(el('staffCount').value) || 0) + (Number(el('studentCount').value) || 0);
        form.querySelector('.bform__total').textContent = `${n}명`;
      }

      form.addEventListener('change', (e) => {
        if (e.target.type === 'radio') syncSeg();
        if (e.target.name === 'own') fillSeats();
        if (['date', 'start', 'end', 'own'].includes(e.target.name)) check(form);
      });
      form.addEventListener('input', (e) => {
        if (['staffCount', 'studentCount'].includes(e.target.name)) total();
      });
      fillSeats();
      check(form);
      if (!bk) setTimeout(() => el('destination').focus(), 0);
    },
    onAction: async (_v, form) => {
      const err = (msg) => { showError(form.querySelector('.bform'), msg); return false; };
      const problems = await check(form);
      if (problems.block) return err(problems.block);
      const el = (n) => form.elements[n];
      const f = {
        date: el('date').value,
        start: el('start').value,
        end: el('end').value,
        area: form.querySelector('input[name="area"]:checked').value,
        ownBus: form.querySelector('input[name="own"]:checked').value === 'y',
        seats: Number(el('seats').value),
        count: Number(el('count').value),
        destination: el('destination').value.trim(),
        purpose: el('purpose').value.trim(),
        leader: el('leader').value.trim(),
        staffCount: Number(el('staffCount').value) || 0,
        studentCount: Number(el('studentCount').value) || 0,
        note: el('note').value,
      };
      if (!f.start || !f.end || f.start >= f.end) return err('복귀 시각은 출발 시각보다 늦어야 합니다.');
      if (!f.seats) return err(f.ownBus ? '등록된 버스가 없습니다. [외부 임차]로 신청하거나 관리자에게 버스 등록을 요청해 주세요.' : '인승을 골라 주세요.');
      if (!Number.isInteger(f.count) || f.count < 1 || f.count > 10) return err('대수는 1~10 사이로 넣어 주세요.');
      if (!f.destination) return err('목적지를 넣어 주세요.');
      if (!f.purpose) return err('신청 목적을 넣어 주세요.');
      if (!f.leader) return err('인솔자를 넣어 주세요.');
      if (f.staffCount + f.studentCount < 1) return err('교직원·학생 인원을 넣어 주세요.');
      if (f.staffCount > 999 || f.studentCount > 999) return err('인원이 너무 많습니다.');
      if (booking) {
        const next = fieldsOf(f);
        if (EDIT_KEYS.every((k) => next[k] === booking[k])) return err('바뀐 내용이 없습니다.');
      }
      try {
        if (mode === 'edit') await editOwnPending(session, booking, f);
        else if (mode === 'request') await requestEdit(session, booking, f, el('reason').value);
        else await createBooking(session, f);
      } catch {
        return err(mode === 'new'
          ? '신청하지 못했습니다. 근무상황이 새로 등록됐을 수 있으니 달력을 확인한 뒤 다시 시도해 주세요.'
          : '저장하지 못했습니다. 그 사이 관리자가 처리했을 수 있으니 새로고침해 확인해 주세요.');
      }
      const msg = {
        new: `${dateLabel(f.date)} 배차를 신청했습니다. 관리자가 승인하면 접수완료로 바뀝니다.`,
        edit: '신청을 고쳤습니다.',
        request: '수정을 요청했습니다. 관리자가 반영하면 바뀝니다.',
      };
      toast(msg[mode], { type: 'success', duration: 4500 });
      saved = true;
      return true;
    },
  });
  return saved;

  // 날짜·시간·차량을 바꿀 때마다 공휴일·근무상황·겹치는 신청을 확인한다.
  // 돌려주는 값: { block: 신청을 막는 이유 }
  async function check(form) {
    const el = (n) => form.elements[n];
    const date = el('date').value;
    const box = form.querySelector('[data-slot="alerts"]');
    const out = { block: '' };
    const notes = [];
    if (!date) { box.innerHTML = ''; return out; }
    if (date < today) out.block = '지난 날짜는 신청할 수 없습니다.';
    const hol = holidayOf(holidays, date);
    if (hol) out.block = `${dateLabel(date)}은 공휴일(${hol})이라 신청할 수 없습니다.`;

    if (month.ym !== ymOf(date)) {
      month.ym = ymOf(date);
      month.data = await getMonth(sid, month.ym).catch(() => null);
    }
    const m = month.data;
    const own = form.querySelector('input[name="own"]:checked').value === 'y';
    const s = el('start').value;
    const e = el('end').value;
    if (m) {
      const lv = leavesOn(m, date);
      if (own && isBlocked(m, date)) {
        const why = lv.filter((l) => l.allDay).map((l) => l.type).join('·');
        out.block ||= `${dateLabel(date)}은 운전주무관 ${why}로 본교차량을 신청할 수 없습니다. [외부 임차]로는 신청할 수 있어요.`;
      }
      for (const l of lv.filter((x) => !x.allDay)) {
        if (own && s < l.e && l.s < e) notes.push(`운전주무관 ${l.type} ${l.s}~${l.e} — 시간이 겹칩니다.`);
      }
      const same = Object.entries(m.b)
        .filter(([id, b]) => id !== booking?.id && b.d === date && isLive(b) && s < b.e && b.s < e)
        .map(([, b]) => b);
      if (same.length) {
        notes.push(`같은 시간대 신청 ${same.length}건: ${same.map((b) => `${b.s}~${b.e} ${b.dest}`).join(', ')} (신청은 가능, 관리자가 판단)`);
      }
    }
    box.innerHTML = [
      out.block && `<p class="bform__alert bform__alert--block">${icon('alert')}<span>${esc(out.block)}</span></p>`,
      ...notes.map((n) => `<p class="bform__alert">${icon('info')}<span>${esc(n)}</span></p>`),
    ].filter(Boolean).join('');
    return out;
  }
}
