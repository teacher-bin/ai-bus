// 종 아이콘 알림함 (8단계)
//  - 위쪽 종에 읽지 않은 알림 수, 누르면 알림함(PC: 종 아래 / 휴대폰: 아래에서 올라옴)
//  - 맨 위 "처리할 일"(관리자: 승인 대기·변경 요청, 모두: 내일 운행), 아래 최근 30일 알림
//  - 화면을 켜 둔 동안 새 알림이 오면 숫자가 바뀌고 토스트로도 알린다
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { isPreview } from '../auth.js';
import {
  watchNotices, seenAt, markSeen, countTodo, countApplications, NOTICE_DAYS,
} from '../data/notices.js';
import { getMonth, ymOf, iso, todayIso } from '../data/bookings.js';
import { openBookingDetail } from './booking-actions.js';

// 알림 종류 → [아이콘, 문장, 꾸밈]
const KINDS = {
  'booking.new': ['plus', (n) => `<b>${esc(n.byName)}</b> 님이 배차를 신청했습니다`, 'new'],
  'booking.edit': ['clipboard', (n) => `<b>${esc(n.byName)}</b> 님이 승인 대기 신청을 수정했습니다`, ''],
  'booking.withdraw': ['x', (n) => `<b>${esc(n.byName)}</b> 님이 신청을 철회했습니다`, ''],
  'booking.reqEdit': ['clipboard', (n) => `<b>${esc(n.byName)}</b> 님이 수정을 요청했습니다`, 'req'],
  'booking.reqCancel': ['alert', (n) => `<b>${esc(n.byName)}</b> 님이 취소를 요청했습니다`, 'req'],
  'booking.reqWithdraw': ['history', (n) => `<b>${esc(n.byName)}</b> 님이 요청을 거두었습니다`, ''],
  'member.join': ['users', (n) => `<b>${esc(n.byName)}</b> 님이 새 직원으로 등록했습니다`, 'new'],
  'booking.approve': ['check', () => '신청이 <b>승인</b>되었습니다', 'ok'],
  'booking.reject': ['x', () => '신청이 <b>반려</b>되었습니다', 'bad'],
  'booking.cancel': ['x', () => '운행이 <b>취소</b>되었습니다', 'bad'],
  'booking.reassign': ['bus', () => '배정 차량이 <b>바뀌었습니다</b>', ''],
  'booking.applyEdit': ['check', () => '수정 요청이 <b>반영</b>되었습니다', 'ok'],
  'booking.decline': ['info', () => '변경 요청이 <b>반영되지 않았습니다</b>', 'bad'],
};
const BY_OTHERS = new Set(['booking.approve', 'booking.reject', 'booking.cancel', 'booking.reassign', 'booking.applyEdit', 'booking.decline']);
const kindOf = (n) => KINDS[n.kind] || ['bell', () => '알림', ''];
const plain = (html) => html.replace(/<[^>]+>/g, '');

function ago(ms) {
  const min = Math.floor((Date.now() - ms) / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}시간 전`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}일 전`;
  const t = new Date(ms);
  return `${t.getMonth() + 1}/${t.getDate()}`;
}

const tomorrowIso = () => { const d = new Date(); d.setDate(d.getDate() + 1); return iso(d); };
const isManager = (s) => ['admin', 'subadmin'].includes(s.role);
const mineEntry = (s, e) => (e.mid ? e.mid === s.member?.id : e.uid === s.user.uid);

// 내일 운행 (관리자: 학교 전체, 교직원: 내 것)
async function tomorrowRuns(s) {
  const day = tomorrowIso();
  const month = await getMonth(s.school.id, ymOf(day));
  return Object.entries(month.b).map(([id, e]) => ({ id, ...e }))
    .filter((e) => e.d === day && e.st === 'approved' && (isManager(s) || mineEntry(s, e)))
    .sort((a, b) => a.s.localeCompare(b.s));
}

const SAMPLE = () => [
  { id: 's1', kind: 'booking.new', byName: '김하동', title: '12/29 5학년 공연 관람', detail: '09:00~12:00 하동문화예술회관', ms: Date.now() - 4 * 60000 },
  { id: 's2', kind: 'booking.reqEdit', byName: '이교사', title: '12/30 학생자치회 연수', detail: '출발 09:00→09:30', ms: Date.now() - 3 * 3600_000 },
  { id: 's3', kind: 'member.join', byName: '정교사', title: '정교사', detail: '교사(초등) · 아이디 jung', ms: Date.now() - 26 * 3600_000 },
];

let state = null;

// 셸을 그릴 때마다 부른다. 앞의 구독은 정리한다.
export function mountBell(root, s) {
  unmountBell();
  const btn = root.querySelector('[data-action="bell"]');
  if (!btn) return;
  state = { s, btn, list: null, known: null, off: null, panel: null };
  const st = state;

  if (isPreview) {
    st.list = SAMPLE();
    paintBadge(st, 2);
  } else if (s.school && (s.member || s.as)) {
    st.off = watchNotices(s, (list) => {
      const fresh = st.known ? list.filter((n) => !st.known.has(n.id)) : [];
      st.known = new Set(list.map((n) => n.id));
      st.list = list;
      paintBadge(st);
      if (st.panel && !st.panel.hidden) { paintList(st); markSeen(s).catch(() => {}); paintBadge(st); }
      if (fresh.length === 1) toast(plain(kindOf(fresh[0])[1](fresh[0])) + (fresh[0].title ? ` · ${fresh[0].title}` : ''));
      else if (fresh.length > 1) toast(`새 알림 ${fresh.length}건이 있습니다.`);
    }, () => {});
    if (s.member && !s.as) remindTomorrow(s);
  } else {
    st.list = [];
  }
}

export function unmountBell() {
  if (!state) return;
  state.off?.();
  state.panel?.remove();
  state.scrim?.remove();
  if (state.onKey) document.removeEventListener('keydown', state.onKey);
  if (state.onDoc) document.removeEventListener('click', state.onDoc, true);
  state = null;
}

export function toggleBell() {
  if (!state) return;
  if (state.panel && !state.panel.hidden) closePanel(state);
  else openPanel(state);
}

function unread(st) {
  if (!st.list) return 0;
  if (isPreview) return st.previewUnread ?? 2;
  const seen = seenAt(st.s);
  return st.list.filter((n) => n.ms > seen).length;
}

function paintBadge(st, n = unread(st)) {
  let b = st.btn.querySelector('.bell-n');
  if (!n) { b?.remove(); st.btn.setAttribute('aria-label', '알림'); return; }
  if (!b) { b = document.createElement('span'); b.className = 'bell-n'; st.btn.append(b); }
  b.textContent = n > 9 ? '9+' : String(n);
  st.btn.setAttribute('aria-label', `알림, 읽지 않은 알림 ${n}건`);
}

function openPanel(st) {
  if (!st.panel) {
    st.scrim = document.createElement('div');
    st.scrim.className = 'npanel-scrim';
    st.panel = document.createElement('section');
    st.panel.className = 'npanel glass';
    st.panel.setAttribute('role', 'dialog');
    st.panel.setAttribute('aria-label', '알림');
    document.body.append(st.scrim, st.panel);
    st.scrim.addEventListener('click', () => closePanel(st));
    st.panel.addEventListener('click', (e) => onPanelClick(st, e));
    st.onKey = (e) => { if (e.key === 'Escape' && st.panel && !st.panel.hidden) closePanel(st); };
    document.addEventListener('keydown', st.onKey);
    st.onDoc = (e) => {
      if (!st.panel || st.panel.hidden) return;
      if (!st.panel.contains(e.target) && !st.btn.contains(e.target)) closePanel(st);
    };
    document.addEventListener('click', st.onDoc, true);
  }
  const prevSeen = isPreview ? Date.now() - 3600_000 : seenAt(st.s);
  st.panel.innerHTML = `
    <header class="npanel__head">
      <strong>알림</strong><span>최근 ${NOTICE_DAYS}일</span>
      <button type="button" class="icon-btn icon-btn--sm" data-close aria-label="닫기">${icon('x')}</button>
    </header>
    <div class="npanel__body">
      <div class="ntodo" data-todo><div class="ntodo__load">처리할 일을 확인하는 중…</div></div>
      <ul class="nlist" data-list></ul>
    </div>`;
  st.prevSeen = prevSeen;
  paintList(st);
  place(st);
  st.panel.hidden = false;
  st.scrim.hidden = false;
  requestAnimationFrame(() => { st.panel.classList.add('is-open'); st.panel.querySelector('[data-close]')?.focus(); });
  st.btn.setAttribute('aria-expanded', 'true');
  loadTodo(st);
  if (isPreview) st.previewUnread = 0;
  else markSeen(st.s).catch(() => {});
  paintBadge(st, 0);
}

function closePanel(st) {
  if (!st.panel) return;
  st.panel.classList.remove('is-open');
  st.panel.hidden = true;
  st.scrim.hidden = true;
  st.btn.setAttribute('aria-expanded', 'false');
  if (st.panel.contains(document.activeElement)) st.btn.focus(); // 키보드로 연 경우 종으로 돌아간다
}

// PC: 종 바로 아래 오른쪽 맞춤 / 휴대폰: CSS 가 아래쪽 시트로 둔다
function place(st) {
  const r = st.btn.getBoundingClientRect();
  st.panel.style.setProperty('--np-top', `${Math.round(r.bottom + 10)}px`);
  st.panel.style.setProperty('--np-right', `${Math.max(12, Math.round(window.innerWidth - r.right))}px`);
}

function paintList(st) {
  const ul = st.panel?.querySelector('[data-list]');
  if (!ul) return;
  const list = st.list;
  if (!list) { ul.innerHTML = '<li class="nlist__empty"><div class="spinner"></div></li>'; return; }
  if (!list.length) {
    ul.innerHTML = `<li class="nlist__empty">${icon('bell')}<p>최근 ${NOTICE_DAYS}일 동안 받은 알림이 없어요.</p></li>`;
    return;
  }
  ul.innerHTML = list.map((n) => {
    const [ic, text, tone] = kindOf(n);
    const isNew = n.ms > (st.prevSeen ?? 0);
    const go = n.kind === 'member.join' ? 'members' : n.bid ? 'booking' : '';
    return `
      <li>
        <button type="button" class="nitem${isNew ? ' is-new' : ''}" data-go="${go}" data-bid="${esc(n.bid || '')}">
          <span class="nitem__ic nitem__ic--${tone || 'plain'}">${icon(ic)}</span>
          <span class="nitem__text">
            <span class="nitem__line">${text(n)}</span>
            ${n.title && n.kind !== 'member.join' ? `<span class="nitem__title">${esc(n.title)}</span>` : ''}
            ${n.detail ? `<span class="nitem__detail">${esc(n.detail)}</span>` : ''}
            <span class="nitem__meta">${BY_OTHERS.has(n.kind) ? `${esc(n.byName)} · ` : ''}${ago(n.ms)}</span>
          </span>
          ${isNew ? '<span class="nitem__dot" aria-label="새 알림"></span>' : ''}
        </button>
      </li>`;
  }).join('');
}

async function loadTodo(st) {
  const box = st.panel.querySelector('[data-todo]');
  const s = st.s;
  const rows = [];
  try {
    if (isPreview) {
      rows.push(todoRow('inbox', '승인 대기 <b>2건</b> · 변경 요청 <b>1건</b>', '#/admin/inbox', '접수함'));
      rows.push(todoRow('bus', '내일 운행 <b>1건</b>', '', '', ['09:00 5학년 공연 관람 · 경남70자1234']));
    } else if (!s.school) {
      if (s.isSuper) {
        const n = await countApplications();
        rows.push(todoRow('school', n ? `개설 신청 <b>${n}건</b>이 기다리고 있습니다` : '기다리는 개설 신청이 없습니다', n ? '#/super/apply' : '', '개설 신청'));
      }
    } else {
      const [todo, runs] = await Promise.all([
        isManager(s) ? countTodo(s.school.id) : null,
        tomorrowRuns(s),
      ]);
      if (todo) {
        rows.push(todo.pending || todo.req
          ? todoRow('inbox', `승인 대기 <b>${todo.pending}건</b> · 변경 요청 <b>${todo.req}건</b>`, '#/admin/inbox', '접수함')
          : todoRow('inbox', '처리할 신청이 없습니다', '', ''));
      }
      rows.push(todoRow('bus', runs.length ? `내일 운행 <b>${runs.length}건</b>` : '내일 운행이 없습니다', '', '',
        runs.slice(0, 3).map((e) => `${e.s} ${e.pur}${isManager(s) ? ` (${e.who})` : ''}${e.bus ? ` · ${e.bus}` : ''}`)
          .concat(runs.length > 3 ? [`외 ${runs.length - 3}건`] : [])));
    }
  } catch {
    rows.push(todoRow('alert', '처리할 일을 불러오지 못했습니다', '', ''));
  }
  if (!box.isConnected) return;
  box.innerHTML = rows.length ? `<h3 class="ntodo__title">처리할 일</h3>${rows.join('')}` : '';
}

function todoRow(ic, html, href, go, lines = []) {
  return `
    <div class="ntodo__row">
      <span class="ntodo__ic">${icon(ic)}</span>
      <div class="ntodo__text"><span>${html}</span>
        ${lines.map((l) => `<small>${esc(l)}</small>`).join('')}</div>
      ${href ? `<a class="ntodo__go" href="${href}" data-close>${go} ${icon('arrow')}</a>` : ''}
    </div>`;
}

function onPanelClick(st, e) {
  if (e.target.closest('[data-close]')) { closePanel(st); return; }
  const item = e.target.closest('.nitem');
  if (!item) return;
  if (isPreview) { toast('미리보기에서는 예시 알림만 보여 줍니다.'); return; }
  closePanel(st);
  if (item.dataset.go === 'members') location.hash = '#/admin/members';
  else if (item.dataset.go === 'booking') openBookingDetail(st.s, item.dataset.bid);
}

// 운행 전날 안내: 하루에 한 번, 내일 내 운행이 있으면 토스트
async function remindTomorrow(s) {
  const key = `aibus.tmr.${s.school.id}.${s.member.id}`;
  const today = todayIso();
  try { if (localStorage.getItem(key) === today) return; } catch { return; }
  const runs = await tomorrowRuns(s).catch(() => null);
  if (!runs) return;
  try { localStorage.setItem(key, today); } catch { /* 무시 */ }
  const mine = runs.filter((e) => mineEntry(s, e));
  if (!mine.length) return;
  const e = mine[0];
  toast(`내일 ${e.s} '${e.pur}' 운행이 있습니다${e.bus ? ` (${e.bus})` : ''}${mine.length > 1 ? ` 외 ${mine.length - 1}건` : ''}.`, { duration: 6000 });
}
