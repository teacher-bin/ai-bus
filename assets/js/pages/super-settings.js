// 최고관리자 설정: 직위 목록, 임시공휴일, 관내 학교 목록 보정
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { openDialog, confirmDialog } from '../ui/dialog.js';
import { POSITIONS, savePositions, loadPositions } from '../data/positions.js';
import { loadExtraHolidays, saveExtraHolidays } from '../data/super.js';
import { setExtraHolidays } from '../data/bookings.js';
import { loadDirectoryRaw, loadDirOverrides, saveDirOverrides, byKind } from '../data/schools.js';

const TABS = [
  { key: 'pos', label: '직위 목록' },
  { key: 'hol', label: '임시공휴일' },
  { key: 'dir', label: '학교 목록' },
];
const KINDS = ['초등학교', '중학교', '고등학교', '특수학교', '기타'];
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

export function renderSuperSettings(page) {
  let tab = 'pos';
  page.innerHTML = `
    <div class="sset">
      <div class="tabs" role="tablist">
        ${TABS.map((t) => `<button type="button" role="tab" class="tabs__btn ${t.key === tab ? 'is-on' : ''}" data-tab="${t.key}">${t.label}</button>`).join('')}
      </div>
      <div data-slot="body"></div>
    </div>`;
  const body = page.querySelector('[data-slot="body"]');
  const show = () => {
    page.querySelectorAll('.tabs__btn').forEach((b) => b.classList.toggle('is-on', b.dataset.tab === tab));
    body.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';
    ({ pos: positionsTab, hol: holidaysTab, dir: directoryTab })[tab](body);
  };
  page.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || b.dataset.tab === tab) return;
    tab = b.dataset.tab;
    show();
  });
  show();
}

const failed = (body, what) => {
  body.innerHTML = `<div class="card share-empty">${icon('alert')}<p>${what}을(를) 불러오지 못했습니다. 새로고침해 주세요.</p></div>`;
};

// 이름 하나를 묻는 작은 창
async function askName({ title, label, value = '', max = 20 }) {
  let out = null;
  await openDialog({
    title,
    body: `<label class="field"><span class="field__label">${esc(label)}</span>
      <input class="input" name="v" maxlength="${max}" value="${esc(value)}" required></label>
      <p class="form__error" role="alert" data-slot="err" hidden></p>`,
    actions: [{ label: '취소', value: null, close: true }, { label: '저장', value: 'ok', kind: 'btn--primary' }],
    onOpen: (_d, form) => setTimeout(() => form.v.select(), 0),
    onAction: (_v, form) => {
      const v = form.v.value.trim();
      if (!v) {
        const err = form.querySelector('[data-slot="err"]');
        err.textContent = '내용을 입력해 주세요.';
        err.hidden = false;
        return false;
      }
      out = v;
      return true;
    },
  });
  return out;
}

// ── 직위 목록 ───────────────────────────────────────
async function positionsTab(body) {
  await loadPositions();
  let list = POSITIONS.map((p) => ({ ...p }));

  const save = async (next, msg) => {
    try {
      await savePositions(next);
      list = next;
      toast(msg, { type: 'success' });
      draw();
    } catch {
      toast('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  };

  function draw() {
    body.innerHTML = `
      <section class="card sset__card">
        <header class="sset__head">
          <div><h2>직위 목록</h2><p>교직원이 가입할 때 고르는 목록입니다. 위에서부터 이 순서로 보입니다.</p></div>
          <button type="button" class="btn btn--primary" data-act="add">${icon('plus')}<span>직위 추가</span></button>
        </header>
        <ol class="sset__list">
          ${list.map((p, i) => `
            <li class="sset__row ${p.active ? '' : 'is-off'}" data-i="${i}">
              <span class="sset__order">
                <button type="button" class="icon-btn icon-btn--sm" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="${esc(p.name)} 위로">${icon('chevronUp')}</button>
                <button type="button" class="icon-btn icon-btn--sm" data-act="down" ${i === list.length - 1 ? 'disabled' : ''} aria-label="${esc(p.name)} 아래로">${icon('chevronDown')}</button>
              </span>
              <span class="sset__name"><b>${esc(p.name)}</b>${p.active ? '' : '<span class="badge badge--cancelled">사용 중지</span>'}</span>
              <span class="sset__acts">
                <button type="button" class="btn btn--ghost btn--sm" data-act="rename"><span>이름 수정</span></button>
                <button type="button" class="btn btn--ghost btn--sm" data-act="toggle"><span>${p.active ? '사용 중지' : '다시 사용'}</span></button>
              </span>
            </li>`).join('')}
        </ol>
      </section>
      <p class="members__help">${icon('info')}<span>
        직원 정보에는 직위의 고유번호가 저장되어, 이름을 고치면 이미 가입한 직원에게도 바뀐 이름이 보입니다.
        쓰지 않는 직위는 지우지 않고 <b>사용 중지</b>합니다. 새 가입 목록에서만 빠지고 기존 직원 정보는 그대로입니다.</span></p>`;
  }
  draw();

  body.onclick = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'add') {
      const name = await askName({ title: '직위 추가', label: '직위 이름' });
      if (!name) return;
      if (list.some((p) => p.name === name)) { toast('같은 이름의 직위가 이미 있습니다.', { type: 'error' }); return; }
      // '기타'는 늘 맨 끝에 둔다
      const etc = list.findIndex((p) => p.id === 'etc');
      const next = [...list];
      next.splice(etc >= 0 ? etc : next.length, 0, { id: `p-${Date.now().toString(36)}`, name, active: true });
      await save(next, `'${name}'을(를) 추가했습니다.`);
      return;
    }
    const i = Number(btn.closest('[data-i]').dataset.i);
    const p = list[i];
    const next = list.map((x) => ({ ...x }));
    if (act === 'up' || act === 'down') {
      const j = act === 'up' ? i - 1 : i + 1;
      [next[i], next[j]] = [next[j], next[i]];
      await save(next, '순서를 바꿨습니다.');
    } else if (act === 'rename') {
      const name = await askName({ title: '직위 이름 수정', label: '직위 이름', value: p.name });
      if (!name || name === p.name) return;
      next[i].name = name;
      await save(next, `'${p.name}' → '${name}'(으)로 고쳤습니다.`);
    } else if (act === 'toggle') {
      if (p.active && next.filter((x) => x.active).length <= 1) { toast('사용 중인 직위가 하나는 있어야 합니다.', { type: 'error' }); return; }
      next[i].active = !p.active;
      await save(next, p.active ? `'${p.name}'을(를) 사용 중지했습니다.` : `'${p.name}'을(를) 다시 사용합니다.`);
    }
  };
}

// ── 임시공휴일 ──────────────────────────────────────
async function holidaysTab(body) {
  let days;
  try {
    days = await loadExtraHolidays();
  } catch {
    failed(body, '임시공휴일');
    return;
  }
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const label = (iso) => {
    const d = new Date(`${iso}T00:00:00`);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`;
  };

  const save = async (next, msg) => {
    try {
      await saveExtraHolidays(next);
      days = next;
      setExtraHolidays(next);
      toast(msg, { type: 'success' });
      draw();
    } catch {
      toast('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  };

  function draw() {
    const all = Object.entries(days).sort(([a], [b]) => a.localeCompare(b));
    const coming = all.filter(([d]) => d >= today);
    const past = all.filter(([d]) => d < today).reverse();
    const row = ([d, name]) => `
      <li class="sset__row ${d < today ? 'is-off' : ''}" data-d="${d}">
        <span class="sset__name"><b>${esc(name)}</b><small>${label(d)}</small></span>
        <span class="sset__acts"><button type="button" class="btn btn--ghost btn--sm mtable__del" data-act="del"><span>삭제</span></button></span>
      </li>`;
    body.innerHTML = `
      <section class="card sset__card">
        <header class="sset__head">
          <div><h2>임시공휴일</h2><p>법정 공휴일은 매일 자동으로 받아 옵니다. 갑자기 정해진 임시공휴일만 여기에 넣으세요.</p></div>
        </header>
        <form class="sset__add" novalidate>
          <label class="field"><span class="field__label">날짜</span><input class="input" type="date" name="date" min="${today.slice(0, 4)}-01-01" required></label>
          <label class="field"><span class="field__label">이름</span><input class="input" name="name" maxlength="20" placeholder="예: 임시공휴일" required></label>
          <button type="submit" class="btn btn--primary">${icon('plus')}<span>추가</span></button>
        </form>
        <ol class="sset__list">
          ${coming.map(row).join('') || '<li class="sset__none">앞으로 예정된 임시공휴일이 없습니다.</li>'}
        </ol>
        ${past.length ? `<details class="sset__past"><summary>지난 임시공휴일 ${past.length}개</summary><ol class="sset__list">${past.map(row).join('')}</ol></details>` : ''}
      </section>
      <p class="members__help">${icon('info')}<span>넣은 날은 모든 학교의 달력에 공휴일로 표시되고, 신청 화면에서도 공휴일로 안내됩니다.</span></p>`;
  }
  draw();

  body.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const date = f.date.value;
    const name = f.name.value.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name) { toast('날짜와 이름을 넣어 주세요.', { type: 'error' }); return; }
    if (days[date]) { toast('그날은 이미 넣어 두었습니다.', { type: 'error' }); return; }
    await save({ ...days, [date]: name }, `${label(date)}을(를) 공휴일로 넣었습니다.`);
  };
  body.onclick = async (e) => {
    const btn = e.target.closest('[data-act="del"]');
    if (!btn) return;
    const d = btn.closest('[data-d]').dataset.d;
    const ok = await confirmDialog({ title: '임시공휴일 삭제', body: `<p>${label(d)} <b>${esc(days[d])}</b>을(를) 지울까요?</p>`, ok: '삭제', danger: true });
    if (!ok) return;
    const next = { ...days };
    delete next[d];
    await save(next, '지웠습니다.');
  };
}

// ── 관내 학교 목록 보정 ─────────────────────────────
async function directoryTab(body) {
  let raw;
  let ov;
  try {
    [raw, ov] = await Promise.all([loadDirectoryRaw(), loadDirOverrides()]);
  } catch {
    failed(body, '학교 목록');
    return;
  }
  let q = '';

  const save = async (next, msg) => {
    try {
      await saveDirOverrides(next);
      ov = next;
      toast(msg, { type: 'success' });
      draw();
    } catch {
      toast('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  };

  function rows() {
    const list = [
      ...raw.map((s) => ({ ...s, added: false })),
      ...Object.entries(ov.add).filter(([c]) => !raw.some((s) => s.code === c)).map(([code, s]) => ({ code, ...s, added: true })),
    ];
    const needle = q.trim();
    return list
      .filter((s) => !needle || `${s.name}${ov.rename[s.code] || ''}${s.code}`.includes(needle))
      .sort(byKind);
  }

  function draw() {
    const list = rows();
    const hidden = Object.keys(ov.hide).length;
    body.innerHTML = `
      <section class="card sset__card">
        <header class="sset__head">
          <div><h2>관내 학교 목록</h2><p>나이스에서 매달 자동으로 받아 오는 목록(${raw.length}곳)입니다. 실제와 다르면 여기서 고치세요.${hidden ? ` 숨긴 학교 ${hidden}곳.` : ''}</p></div>
          <button type="button" class="btn btn--primary" data-act="add">${icon('plus')}<span>기관 추가</span></button>
        </header>
        <label class="members__search sset__search">${icon('school')}
          <input class="input" type="search" name="q" placeholder="학교 이름·코드로 찾기" value="${esc(q)}" autocomplete="off"></label>
        <ol class="sset__list" data-slot="rows">
          ${list.map((s) => {
            const name = ov.rename[s.code] || s.name;
            const off = !!ov.hide[s.code];
            return `
            <li class="sset__row ${off ? 'is-off' : ''}" data-code="${esc(s.code)}">
              <span class="sset__name"><b>${esc(name)}</b>
                ${s.added ? '<span class="badge badge--req">직접 추가</span>' : ''}${off ? '<span class="badge badge--cancelled">숨김</span>' : ''}
                <small>${esc(s.kind)} · ${esc(s.code)}${ov.rename[s.code] ? ` · 나이스 이름: ${esc(s.name)}` : ''}</small></span>
              <span class="sset__acts">
                <button type="button" class="btn btn--ghost btn--sm" data-act="rename"><span>이름 수정</span></button>
                ${s.added
                  ? '<button type="button" class="btn btn--ghost btn--sm mtable__del" data-act="remove"><span>삭제</span></button>'
                  : `<button type="button" class="btn btn--ghost btn--sm" data-act="hide"><span>${off ? '다시 표시' : '숨기기'}</span></button>`}
              </span>
            </li>`;
          }).join('') || '<li class="sset__none">맞는 학교가 없습니다.</li>'}
        </ol>
      </section>
      <p class="members__help">${icon('info')}<span>이 목록은 주무관이 <b>학교 버스 개설 신청</b>을 할 때와 <b>대신 개설</b>할 때 고르는 목록입니다.
        숨긴 학교는 목록에서만 빠지고, 이미 개설된 학교에는 영향이 없습니다.</span></p>`;
    const input = body.querySelector('input[name="q"]');
    input.oninput = () => {
      q = input.value;
      const pos = input.selectionStart;
      draw();
      const again = body.querySelector('input[name="q"]');
      again.focus();
      again.setSelectionRange(pos, pos);
    };
  }
  draw();

  body.onclick = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const next = { hide: { ...ov.hide }, rename: { ...ov.rename }, add: { ...ov.add } };
    if (act === 'add') {
      const s = await askSchool();
      if (!s) return;
      if (raw.some((x) => x.code === s.code) || ov.add[s.code]) { toast('같은 코드의 학교가 이미 있습니다.', { type: 'error' }); return; }
      next.add[s.code] = { name: s.name, kind: s.kind };
      await save(next, `${s.name}을(를) 추가했습니다.`);
      return;
    }
    const code = btn.closest('[data-code]').dataset.code;
    const base = raw.find((x) => x.code === code) || { code, ...ov.add[code] };
    const name = ov.rename[code] || base.name;
    if (act === 'rename') {
      const v = await askName({ title: '학교 이름 수정', label: '학교 이름', value: name, max: 40 });
      if (!v || v === name) return;
      if (ov.add[code]) next.add[code] = { ...next.add[code], name: v };
      else if (v === base.name) delete next.rename[code];
      else next.rename[code] = v;
      await save(next, `이름을 '${v}'(으)로 고쳤습니다.`);
    } else if (act === 'hide') {
      if (next.hide[code]) delete next.hide[code];
      else next.hide[code] = true;
      await save(next, next.hide[code] ? `${name}을(를) 목록에서 숨겼습니다.` : `${name}을(를) 다시 표시합니다.`);
    } else if (act === 'remove') {
      const ok = await confirmDialog({ title: '기관 삭제', body: `<p>직접 추가한 <b>${esc(name)}</b>을(를) 목록에서 지울까요?</p>`, ok: '삭제', danger: true });
      if (!ok) return;
      delete next.add[code];
      delete next.rename[code];
      await save(next, '지웠습니다.');
    }
  };
}

async function askSchool() {
  let out = null;
  await openDialog({
    title: '기관 추가',
    body: `
      <p class="dlg__note">나이스 목록에 없는 기관(신설 학교, 분교 등)을 넣습니다. 학교코드는 나이스 표준학교코드 7자리입니다.</p>
      <label class="field"><span class="field__label">학교 이름</span><input class="input" name="name" maxlength="40" required></label>
      <div class="form__row form__row--even">
        <label class="field"><span class="field__label">학교코드</span><input class="input" name="code" inputmode="numeric" maxlength="7" placeholder="예: 9181099" required></label>
        <label class="field"><span class="field__label">구분</span><select class="input select" name="kind">${KINDS.map((k) => `<option>${k}</option>`).join('')}</select></label>
      </div>
      <p class="form__error" role="alert" data-slot="err" hidden></p>`,
    actions: [{ label: '취소', value: null, close: true }, { label: '추가', value: 'ok', kind: 'btn--primary' }],
    onAction: (_v, form) => {
      const err = form.querySelector('[data-slot="err"]');
      const name = form.name.value.trim();
      const code = form.code.value.trim();
      if (!name || !/^\d{7}$/.test(code)) {
        err.textContent = '학교 이름과 7자리 숫자 학교코드를 넣어 주세요.';
        err.hidden = false;
        return false;
      }
      out = { name, code, kind: form.kind.value };
      return true;
    },
  });
  return out;
}
