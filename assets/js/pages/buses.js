// 버스·근무 관리: 학교 정보(대표 전화·기본 출발지), 버스·운전자 등록/수정, 사용 안 함
// + 운전주무관 근무상황(출장·연가 등): 종일이면 그날 본교차량 신청불가
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { showError } from './gate.js';
import { listLeaves, addLeave, removeLeave, LEAVE_TYPES, todayIso, parseIso } from '../data/bookings.js';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dlabel = (s) => { const d = parseIso(s); return `${d.getMonth() + 1}월 ${d.getDate()}일(${DOW[d.getDay()]})`; };
import {
  BUS_SIZES, sizeForSeats, listBuses, addBus, updateBus, setBusActive, updateSchoolInfo,
} from '../data/buses.js';

const PHONE_RE = /^[0-9-]{0,20}$/;

export async function renderBuses(page, { session }) {
  const school = session.school;
  const sid = school.id;
  let buses = [];
  let leaves = [];

  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
  try {
    [buses, leaves] = await Promise.all([listBuses(sid), listLeaves(sid).catch(() => [])]);
  } catch {
    page.innerHTML = `<div class="card"><div class="empty"><div class="empty__icon">${icon('alert')}</div>
      <p class="empty__title">버스 정보를 불러오지 못했어요</p><p class="empty__desc">잠시 후 새로고침해 주세요.</p></div></div>`;
    return;
  }

  function draw() {
    const active = buses.filter((b) => b.active);
    window.dispatchEvent(new CustomEvent('aibus:buses', { detail: { count: active.length } }));
    const off = buses.filter((b) => !b.active);
    page.innerHTML = `
      <div class="buses">
        <section class="card buses__main">
          <div class="buses__head">
            <div>
              <h2>우리 학교 버스 <span class="badge badge--approved">${active.length}대</span></h2>
              <p>배차 신청서의 "인승·본교차량"과 운전주무관 근무상황에 쓰입니다.</p>
            </div>
            <button type="button" class="btn btn--primary" data-act="add">${icon('plus')}<span>버스 등록</span></button>
          </div>
          ${active.length ? `<div class="bus-grid">${active.map(busCard).join('')}</div>` : `
            <div class="empty buses__empty">
              <div class="empty__icon">${icon('bus')}</div>
              <p class="empty__title">등록된 버스가 없어요</p>
              <p class="empty__desc">학교 버스의 차량번호·인승·운전자를 등록해 주세요. 교직원이 배차를 신청할 때 이 정보를 봅니다.</p>
              <button type="button" class="btn btn--primary" data-act="add">${icon('plus')}<span>첫 버스 등록하기</span></button>
            </div>`}
          ${off.length ? `
            <details class="buses__off">
              <summary>사용 안 함 ${off.length}대</summary>
              <div class="bus-grid">${off.map(busCard).join('')}</div>
            </details>` : ''}
        </section>

        <section class="card buses__school">
          <h2>${icon('school')}<span>학교 정보</span></h2>
          <form class="form" novalidate data-form="school">
            <label class="field"><span class="field__label">학교</span>
              <input class="input" value="${esc(school.name)}" disabled></label>
            <label class="field"><span class="field__label">대표 전화 <small>(선택)</small></span>
              <input class="input" name="phone" inputmode="tel" maxlength="20" placeholder="예: 055-880-0000" value="${esc(school.phone || '')}"></label>
            <label class="field"><span class="field__label">기본 출발지 <small>(선택)</small></span>
              <input class="input" name="origin" maxlength="60" placeholder="예: 학교 정문" value="${esc(school.origin || '')}">
              <span class="field__hint">배차 신청서의 출발지 기본값으로 쓰입니다.</span></label>
            <button class="btn btn--soft" type="submit"><span>학교 정보 저장</span></button>
          </form>
        </section>

        <section class="card buses__leaves">
          <div class="buses__head">
            <div>
              <h2>운전주무관 근무상황 ${leaves.length ? `<span class="badge badge--blocked">${leaves.length}건</span>` : ''}</h2>
              <p><b>종일</b>로 넣은 날은 달력에 "신청불가"로 표시되고 본교차량 신청이 막힙니다(외부 임차는 가능). 시간 단위는 경고만 합니다.</p>
            </div>
            <button type="button" class="btn btn--soft" data-act="leave">${icon('plus')}<span>근무상황 추가</span></button>
          </div>
          ${leaves.length ? `<ul class="leave-list">${leaves.map(leaveRow).join('')}</ul>`
            : '<p class="leave-list__empty">앞으로 예정된 근무상황이 없습니다.</p>'}
        </section>
      </div>`;

    page.querySelectorAll('[data-act="add"]').forEach((b) => b.addEventListener('click', () => editBus(null)));
    page.querySelector('[data-act="leave"]').addEventListener('click', () => newLeave());
    page.querySelectorAll('[data-leave]').forEach((btn) => btn.addEventListener('click', () => dropLeave(leaves.find((l) => l.id === btn.dataset.leave))));
    page.querySelectorAll('[data-bus]').forEach((card) => {
      const bus = buses.find((b) => b.id === card.dataset.bus);
      card.querySelector('[data-act="edit"]')?.addEventListener('click', () => editBus(bus));
      card.querySelector('[data-act="toggle"]')?.addEventListener('click', () => toggle(bus));
    });

    const sf = page.querySelector('[data-form="school"]');
    sf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const phone = sf.phone.value.trim();
      if (!PHONE_RE.test(phone)) { showError(sf, '대표 전화는 숫자와 - 만 넣어 주세요.'); return; }
      showError(sf, '');
      const btn = sf.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        const saved = await updateSchoolInfo(sid, { phone, origin: sf.origin.value });
        school.phone = saved.phone;
        school.origin = saved.origin;
        toast('학교 정보를 저장했습니다.', { type: 'success' });
      } catch {
        showError(sf, '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
      btn.disabled = false;
    });
  }

  function leaveRow(l) {
    const when = l.from === l.to ? dlabel(l.from) : `${dlabel(l.from)} ~ ${dlabel(l.to)}`;
    return `
      <li class="leave">
        <span class="badge ${l.allDay ? 'badge--blocked' : 'badge--pending'}">${esc(l.type)}</span>
        <div class="leave__text">
          <b>${when} · ${l.allDay ? '종일' : `${l.start}~${l.end}`}</b>
          <small>${esc([l.plate, l.driverName, l.memo].filter(Boolean).join(' · '))}</small>
        </div>
        <button type="button" class="btn btn--ghost btn--sm mtable__del" data-leave="${esc(l.id)}"><span>삭제</span></button>
      </li>`;
  }

  async function dropLeave(l) {
    if (!l) return;
    const ok = await confirmDialog({
      title: '근무상황 삭제',
      body: `<p><b>${l.from === l.to ? dlabel(l.from) : `${dlabel(l.from)} ~ ${dlabel(l.to)}`} ${esc(l.type)}</b>을(를) 지울까요? 달력의 신청불가 표시도 함께 사라집니다.</p>`,
      ok: '삭제',
      danger: true,
    });
    if (!ok) return;
    try {
      await removeLeave(sid, l);
      leaves = leaves.filter((x) => x.id !== l.id);
      toast('근무상황을 지웠습니다.', { type: 'success' });
      draw();
    } catch {
      toast('지우지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  }

  async function newLeave() {
    const active = buses.filter((b) => b.active);
    if (!active.length) { toast('먼저 버스를 등록해 주세요. 근무상황은 버스 운전자별로 넣습니다.'); return; }
    const today = todayIso();
    await openDialog({
      title: '근무상황 추가',
      wide: true,
      body: `
        <div class="form">
          <div class="form__row form__row--even">
            <label class="field"><span class="field__label">운전자(버스)</span>
              <select class="select" name="bus">${active.map((b) => `<option value="${esc(b.id)}">${esc(b.driverName || '운전자 미입력')} · ${esc(b.plate)}</option>`).join('')}</select></label>
            <label class="field"><span class="field__label">유형</span>
              <select class="select" name="type">${LEAVE_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></label>
          </div>
          <div class="form__row form__row--even">
            <label class="field"><span class="field__label">시작일</span>
              <input class="input" type="date" name="from" min="${today}" value="${today}" required></label>
            <label class="field"><span class="field__label">종료일</span>
              <input class="input" type="date" name="to" min="${today}" value="${today}" required></label>
          </div>
          <div class="field"><span class="field__label">시간</span>
            <div class="seg seg--full" role="radiogroup" aria-label="종일·시간">
              <label class="seg__btn is-on"><input type="radio" name="allDay" value="y" checked>종일 (신청불가)</label>
              <label class="seg__btn"><input type="radio" name="allDay" value="n">시간 단위 (경고만)</label>
            </div></div>
          <div class="form__row form__row--even" data-slot="times" hidden>
            <label class="field"><span class="field__label">부터</span><input class="input" type="time" name="start" value="13:00" step="600"></label>
            <label class="field"><span class="field__label">까지</span><input class="input" type="time" name="end" value="17:00" step="600"></label>
          </div>
          <label class="field"><span class="field__label">메모 <small>(선택)</small></span>
            <input class="input" name="memo" maxlength="100" placeholder="예: 교육청 연수"></label>
        </div>`,
      actions: [
        { label: '취소', value: null, close: true },
        { label: '추가', value: 'save', kind: 'btn--primary' },
      ],
      onOpen: (_d, form) => {
        form.addEventListener('change', (e) => {
          if (e.target.name === 'allDay') {
            form.querySelectorAll('.seg__btn').forEach((l) => l.classList.toggle('is-on', l.querySelector('input').checked));
            form.querySelector('[data-slot="times"]').hidden = e.target.value === 'y';
          }
          if (e.target.name === 'from' && form.to.value < form.from.value) form.to.value = form.from.value;
        });
      },
      onAction: async (_v, form) => {
        const err = (msg) => { showError(form.querySelector('.form'), msg); return false; };
        const bus = active.find((b) => b.id === form.bus.value);
        const f = {
          busId: bus.id, plate: bus.plate, driverName: bus.driverName || '',
          from: form.from.value, to: form.to.value,
          allDay: form.querySelector('input[name="allDay"]:checked').value === 'y',
          start: form.start.value, end: form.end.value, type: form.type.value, memo: form.memo.value,
        };
        if (!f.from || !f.to) return err('기간을 넣어 주세요.');
        if (f.to < f.from) return err('종료일은 시작일과 같거나 뒤여야 합니다.');
        if ((new Date(f.to) - new Date(f.from)) / 86400000 > 92) return err('한 번에 석 달까지만 넣을 수 있습니다.');
        if (!f.allDay && (!f.start || !f.end || f.start >= f.end)) return err('끝나는 시각은 시작 시각보다 늦어야 합니다.');
        try {
          const id = await addLeave(sid, f, session.user.uid);
          leaves = [...leaves, { id, ...f, start: f.allDay ? '' : f.start, end: f.allDay ? '' : f.end }]
            .sort((a, b) => a.from.localeCompare(b.from));
        } catch {
          return err('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
        toast('근무상황을 추가했습니다. 달력에 바로 표시됩니다.', { type: 'success' });
        draw();
        return true;
      },
    });
  }

  function busCard(b) {
    return `
      <article class="bus-card ${b.active ? '' : 'is-off'}" data-bus="${esc(b.id)}">
        <div class="bus-card__top">
          <span class="bus-card__icon">${icon('bus')}</span>
          <div class="bus-card__title">
            <b>${esc(b.plate)}</b>
            <small>${esc([b.model, b.size].filter(Boolean).join(' · '))}</small>
          </div>
          <span class="bus-card__seats"><b>${b.seats}</b>인승</span>
        </div>
        <dl class="bus-card__info">
          <div><dt>운전자</dt><dd>${esc(b.driverName || '-')}</dd></div>
          <div><dt>연락처</dt><dd>${b.driverPhone ? `<a href="tel:${esc(b.driverPhone)}">${esc(b.driverPhone)}</a>` : '-'}</dd></div>
        </dl>
        <div class="bus-card__acts">
          <button type="button" class="btn btn--soft btn--sm" data-act="edit"><span>수정</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-act="toggle"><span>${b.active ? '사용 안 함' : '다시 사용'}</span></button>
        </div>
      </article>`;
  }

  async function toggle(bus) {
    if (bus.active) {
      const ok = await confirmDialog({
        title: '버스 사용 안 함',
        body: `<p><b>${esc(bus.plate)}</b>을(를) "사용 안 함"으로 바꿀까요?</p>
          <ul class="dlg__list"><li>새 배차 신청에서 고를 수 없게 됩니다.</li>
          <li>지난 배차 기록은 그대로 남고, 언제든 [다시 사용]할 수 있습니다.</li></ul>`,
        ok: '사용 안 함',
      });
      if (!ok) return;
    }
    try {
      await setBusActive(sid, bus.id, !bus.active, bus.plate);
      bus.active = !bus.active;
      toast(bus.active ? `${bus.plate}을(를) 다시 사용합니다.` : `${bus.plate}을(를) 사용 안 함으로 바꿨습니다.`, { type: 'success' });
      draw();
    } catch {
      toast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  }

  async function editBus(bus) {
    const v = bus || { plate: '', model: '', seats: '', size: '', driverName: '', driverPhone: '' };
    await openDialog({
      title: bus ? '버스 정보 수정' : '버스 등록',
      wide: true,
      body: `
        <div class="form">
          <div class="form__row form__row--even">
            <label class="field"><span class="field__label">차량번호</span>
              <input class="input" name="plate" maxlength="20" placeholder="예: 경남70자1234" value="${esc(v.plate)}" required></label>
            <label class="field"><span class="field__label">차종 <small>(선택)</small></span>
              <input class="input" name="model" maxlength="30" placeholder="예: 카운티" value="${esc(v.model)}"></label>
          </div>
          <div class="form__row form__row--even">
            <label class="field"><span class="field__label">인승</span>
              <input class="input" name="seats" type="number" inputmode="numeric" min="1" max="90" placeholder="예: 25" value="${esc(v.seats)}" required></label>
            <div class="field"><span class="field__label">구분</span>
              <div class="seg seg--full" role="radiogroup" aria-label="구분">
                ${BUS_SIZES.map((s) => `<label class="seg__btn ${v.size === s ? 'is-on' : ''}"><input type="radio" name="size" value="${s}" ${v.size === s ? 'checked' : ''}>${s}</label>`).join('')}
              </div>
              <span class="field__hint">인승을 넣으면 자동으로 골라집니다.</span></div>
          </div>
          <div class="form__row form__row--even">
            <label class="field"><span class="field__label">운전자 성명 <small>(선택)</small></span>
              <input class="input" name="driverName" maxlength="20" value="${esc(v.driverName)}"></label>
            <label class="field"><span class="field__label">운전자 연락처 <small>(선택)</small></span>
              <input class="input" name="driverPhone" inputmode="tel" maxlength="20" placeholder="예: 010-0000-0000" value="${esc(v.driverPhone)}"></label>
          </div>
          <p class="field__hint">운전자 연락처는 우리 학교 직원만 볼 수 있습니다.</p>
        </div>`,
      actions: [
        { label: '취소', value: null, close: true },
        { label: bus ? '저장' : '등록', value: 'save', kind: 'btn--primary' },
      ],
      onOpen: (_d, form) => {
        const pickSize = (s) => form.querySelectorAll('.seg__btn').forEach((l) => {
          const input = l.querySelector('input');
          input.checked = input.value === s;
          l.classList.toggle('is-on', input.checked);
        });
        let touched = !!v.size;
        form.seats.addEventListener('input', () => { if (!touched) pickSize(sizeForSeats(Number(form.seats.value))); });
        form.querySelectorAll('input[name="size"]').forEach((r) => r.addEventListener('change', () => { touched = true; pickSize(r.value); }));
        setTimeout(() => form.plate.focus(), 0);
      },
      onAction: async (_v, form) => {
        const data = {
          plate: form.plate.value.trim(),
          model: form.model.value.trim(),
          seats: Number(form.seats.value),
          size: form.querySelector('input[name="size"]:checked')?.value || sizeForSeats(Number(form.seats.value)),
          driverName: form.driverName.value.trim(),
          driverPhone: form.driverPhone.value.trim(),
          active: bus ? bus.active : true,
        };
        const err = (msg) => { showError(form.querySelector('.form'), msg); return false; };
        if (data.plate.length < 2) return err('차량번호를 넣어 주세요.');
        if (!Number.isInteger(data.seats) || data.seats < 1 || data.seats > 90) return err('인승은 1~90 사이 숫자로 넣어 주세요.');
        if (!PHONE_RE.test(data.driverPhone)) return err('연락처는 숫자와 - 만 넣어 주세요.');
        if (buses.some((b) => b.id !== bus?.id && b.plate.replace(/\s/g, '') === data.plate.replace(/\s/g, ''))) {
          return err('같은 차량번호의 버스가 이미 있습니다.');
        }
        try {
          if (bus) {
            await updateBus(sid, bus.id, data);
            Object.assign(bus, data);
          } else {
            const id = await addBus(sid, data);
            buses.push({ id, ...data });
          }
        } catch {
          return err('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
        toast(bus ? '버스 정보를 고쳤습니다.' : `${data.plate}을(를) 등록했습니다.`, { type: 'success' });
        draw();
        return true;
      },
    });
  }

  draw();
}
