// 로그인 후 화면 틀: 유리 사이드바(PC·태블릿), 상단 바, 떠 있는 하단 탭바(모바일), 본문
import { icon } from './ui/icons.js';
import { esc, initials, transition } from './ui/dom.js';
import { sections, routesFor, defaultPathFor } from './routes.js';
import { logout, isPreview } from './auth.js';
import { toast } from './ui/toast.js';
import { brandHtml, SERVICE_NAME } from './ui/brand.js';
import { displayName, displaySub } from './data/session.js';
import { positionName } from './data/positions.js';
import { listBuses } from './data/buses.js';
import { openBookingForm } from './pages/booking-form.js';
import { setLogSession } from './data/logs.js';
import { mountBell, toggleBell, unmountBell } from './pages/notices.js';
import { checkHandover } from './pages/handover.js';
import { getSchool, asSession } from './data/super.js';

let current = null;
let session = null;
let visible = [];
let home = '/calendar';
let routeBound = false;
let shellRoot = null;
let bound = false;

const ROLE_LABEL = { admin: '학교관리자', subadmin: '부관리자', member: '교직원' };

function avatar(s) {
  const photo = s.user?.photoURL;
  return photo
    ? `<span class="avatar"><img src="${esc(photo)}" alt="" referrerpolicy="no-referrer"></span>`
    : `<span class="avatar">${esc(initials(displayName(s)))}</span>`;
}

function roleLine(s) {
  if (s.as) return `${s.school.name} · 최고관리자(대리)`;
  const parts = [];
  if (s.school?.name) parts.push(s.school.name);
  if (s.role) parts.push(ROLE_LABEL[s.role]);
  else if (s.isSuper) parts.push('최고관리자');
  if (s.member?.positionId) parts.push(positionName(s.member.positionId));
  return parts.join(' · ');
}

// 사이드바 위쪽 오늘 날짜 — 꾸밈 없이 "2026년 12월 20일" 텍스트 한 줄
function todayCard(date = new Date()) {
  return `<p class="today">${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일</p>`;
}

function navHtml() {
  return sections
    .map((s, i) => {
      const items = visible
        .filter((r) => r.section === s.id)
        .map(
          (r) => `
          <a class="nav__item" href="#${r.path}" data-path="${r.path}" title="${r.label}">
            ${icon(r.icon)}<span class="nav__label">${r.label}</span>
          </a>`,
        )
        .join('');
      if (!items) return '';
      const head = i === 0 ? '' : `<div class="nav__section">${s.label}</div><div class="nav__section-gap" aria-hidden="true"></div>`;
      return head + items;
    })
    .join('');
}

// 휴대폰: 아래 탭에 없는 화면(직원 관리·버스·통계 등)은 계정 메뉴에서 연다
//  (도움말은 PC·휴대폰 모두 계정 메뉴에 따로 둔다)
function moreHtml() {
  const more = visible.filter((r) => !r.tab && r.section !== 'help');
  if (!more.length) return '';
  return `<div class="menu__more">${more.map((r) => `
    <a class="menu__item" role="menuitem" href="#${r.path}" data-close-menu>${icon(r.icon)}${esc(r.label)}</a>`).join('')}</div>`;
}

function tabHtml() {
  return visible
    .filter((r) => r.tab)
    .map(
      (r) => `
      <a class="tabbar__item" href="#${r.path}" data-path="${r.path}">
        ${icon(r.icon)}<span>${r.short}</span>
      </a>`,
    )
    .join('');
}

// 최고관리자: 학교에 들어가기(대리 진입) / 나오기
export async function enterSchool(sid) {
  const base = session?.base || session;
  const school = await getSchool(sid).catch(() => null);
  if (!school) { toast('학교 정보를 불러오지 못했습니다.', { type: 'error' }); return; }
  history.replaceState(null, '', `${location.pathname}${location.search}#/admin/inbox`);
  renderShell(shellRoot, asSession(base, school));
  toast(`${school.name}에 들어왔습니다. 처리한 일은 '최고관리자'로 기록됩니다.`);
}
function leaveSchool() {
  if (!session?.base) return;
  history.replaceState(null, '', `${location.pathname}${location.search}#/super`);
  renderShell(shellRoot, session.base);
}

export function renderShell(root, s) {
  shellRoot = root;
  session = s;
  setLogSession(s);
  visible = routesFor(s);
  home = defaultPathFor(s);
  current = null;
  const canBook = !!s.member || s.state === 'preview';
  root.className = '';
  root.innerHTML = `
    <div class="app">
      <aside class="sidebar glass" aria-label="주 메뉴">
        ${brandHtml({ variant: 'sidebar', href: `#${home}` })}
        ${todayCard()}
        <nav class="nav">
          <span class="nav__indicator" aria-hidden="true"></span>
          ${navHtml()}
        </nav>
        <div class="sidebar__foot">
          <button type="button" class="me" data-action="menu" aria-haspopup="menu" aria-label="내 계정">
            ${avatar(s)}
            <span class="me__text">
              <span class="me__name">${esc(displayName(s))}</span>
              <span class="me__sub">${esc(roleLine(s) || displaySub(s))}</span>
            </span>
            ${icon('updown')}
          </button>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <a class="topbar__brand brand__mark" href="#${home}" aria-label="${SERVICE_NAME} 처음 화면">${icon('bus')}</a>
          <div class="topbar__title">
            <h1 data-slot="title"></h1>
            <span class="topbar__note" data-slot="note" hidden></span>
          </div>
          <div class="topbar__actions">
            <button type="button" class="icon-btn" data-action="bell" aria-label="알림" aria-haspopup="dialog" aria-expanded="false">${icon('bell')}</button>
            ${canBook ? `<button type="button" class="btn btn--primary topbar__new" data-action="new">${icon('plus')}<span>배차 신청</span></button>` : ''}
            <button type="button" class="icon-btn topbar__me" data-action="menu" aria-label="내 계정" aria-haspopup="menu">${avatar(s)}</button>
          </div>
        </header>
        ${s.as ? `
        <div class="as-banner" role="status">
          ${icon('shield')}
          <span><b>최고관리자로 ${esc(s.school.name)}을(를) 보는 중</b><small>처리한 일은 활동 기록에 '최고관리자'로 남습니다</small></span>
          <button type="button" class="btn btn--sm as-banner__out" data-action="leave">${icon('logout')}<span>나가기</span></button>
        </div>` : ''}
        <main id="page" class="page" tabindex="-1"></main>
      </div>

      <nav class="tabbar glass" aria-label="하단 메뉴">${tabHtml()}</nav>

      <div class="menu" role="menu" hidden>
        <div class="menu__head">
          <strong>${esc(displayName(s))}</strong>
          <span>${esc(roleLine(s))}</span>
          <span>${esc(displaySub(s))}</span>
        </div>
        ${moreHtml()}
        <a class="menu__item" role="menuitem" href="#/help" data-close-menu>${icon('info')}도움말·사용 안내</a>
        <button type="button" class="menu__item" role="menuitem" data-privacy data-close-menu>${icon('shield')}개인정보 처리방침</button>
        <button type="button" class="menu__item" role="menuitem" data-action="logout">${icon('logout')}로그아웃</button>
      </div>
    </div>`;

  bindShell(root);
  if (!routeBound) {
    routeBound = true;
    window.addEventListener('hashchange', () => {
      if (document.getElementById('page')) onRoute();
    });
  }
  onRoute(true);
  mountBell(root, s);
  checkSetup(root);
  if (!isPreview) checkHandover(root, s);
}

// 이벤트는 처음 한 번만 건다 (대리 진입·나오기로 셸을 다시 그려도 겹치지 않게)
function bindShell(root) {
  new ResizeObserver(() => moveIndicator(false)).observe(root.querySelector('.nav'));
  if (bound) return;
  bound = true;
  const menuEl = () => root.querySelector('.menu');

  root.addEventListener('click', async (e) => {
    const menu = menuEl();
    if (!menu) return;
    if (e.target.closest('[data-close-menu]')) closeMenu(menu);
    const target = e.target.closest('[data-action]');
    const action = target?.dataset.action;
    if (action === 'menu') {
      openMenu(menu, target);
    } else if (action === 'logout') {
      closeMenu(menu);
      unmountBell();
      await logout();
    } else if (action === 'bell') {
      toggleBell();
    } else if (action === 'new') {
      if (isPreview) toast('미리보기에서는 신청할 수 없습니다.');
      else openBookingForm(session, {});
    } else if (action === 'leave') {
      leaveSchool();
    }
  });

  document.addEventListener('click', (e) => {
    const menu = menuEl();
    if (menu && !menu.hidden && !menu.contains(e.target) && !e.target.closest('[data-action="menu"]')) closeMenu(menu);
  });
  document.addEventListener('keydown', (e) => {
    const menu = menuEl();
    if (menu && e.key === 'Escape') closeMenu(menu);
  });

  const onScroll = () => root.querySelector('.topbar')?.classList.toggle('is-scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true });
}

function openMenu(menu, trigger) {
  if (!menu.hidden) { closeMenu(menu); return; }
  const r = trigger.getBoundingClientRect();
  const width = 248;
  const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
  const openUp = r.top > window.innerHeight / 2;
  menu.style.left = `${left}px`;
  menu.style.top = openUp ? '' : `${r.bottom + 8}px`;
  menu.style.bottom = openUp ? `${window.innerHeight - r.top + 8}px` : '';
  menu.dataset.dir = openUp ? 'up' : 'down';
  menu.hidden = false;
  menu.querySelector('.menu__item')?.focus();
}

function closeMenu(menu) {
  menu.hidden = true;
}

function onRoute(initial = false) {
  const path = location.hash.replace(/^#/, '') || home;
  const route = visible.find((r) => r.path === path);
  if (!route) {
    // 볼 수 없는(또는 없는) 화면이면 첫 화면으로. hashchange 를 다시 일으키지 않게 주소만 바꾼다.
    history.replaceState(null, '', `${location.pathname}${location.search}#${home}`);
    onRoute(initial);
    return;
  }
  const changed = current !== route.path;
  current = route.path;

  const draw = () => {
    document.title = `${route.title} · ${SERVICE_NAME}`;
    document.querySelector('[data-slot="title"]').textContent = route.title;
    const note = document.querySelector('[data-slot="note"]');
    const noteText = typeof route.note === 'function' ? route.note() : route.note;
    note.hidden = !noteText;
    note.innerHTML = noteText ? `${icon('info')}<span>${esc(noteText)}</span>` : '';
    document.querySelectorAll('[data-path]').forEach((a) => {
      const on = a.dataset.path === route.path;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    // 화면 전환(View Transition)은 비동기로 그려지므로, 강조 표시는 메뉴 상태를 바꾼 직후 옮긴다.
    moveIndicator(initial !== true);
    const page = document.getElementById('page');
    page.className = 'page'; // 화면별로 붙인 배치 클래스(예: 달력이 화면을 채우는 page--fill)를 초기화
    // 앞 화면이 걸어 둔 실시간 구독 등을 정리
    page.__cleanup?.();
    page.__cleanup = null;
    page.onclick = null;
    page.onkeydown = null;
    route.render(page, { user: session.user, session, enterSchool });
    if (isPreview && route.path === home && initial === true) {
      toast('미리보기 모드: 예시 데이터로 화면을 보여 줍니다.');
    }
  };

  if (initial === true || !changed) draw();
  else transition(draw);
  if (initial !== true) window.scrollTo({ top: 0 });
}

function moveIndicator(animate) {
  const indicator = document.querySelector('.nav__indicator');
  const active = document.querySelector('.nav .nav__item.is-active');
  if (!indicator || !active) return;
  if (!animate) indicator.style.transition = 'none';
  indicator.style.transform = `translateY(${active.offsetTop}px)`;
  indicator.style.height = `${active.offsetHeight}px`;
  indicator.style.opacity = '1';
  if (!animate) {
    indicator.getBoundingClientRect();
    indicator.style.transition = '';
  }
}

// 처음 개설한 학교: 버스가 하나도 없으면 관리자에게 등록 안내를 띄운다.
// 버스 화면에서 등록하면(aibus:buses 알림) 안내가 사라진다.
let setupBound = false;
async function checkSetup(root) {
  if (isPreview || !['admin', 'subadmin'].includes(session?.role) || !session.school) return;
  const count = await listBuses(session.school.id).then((b) => b.filter((x) => x.active).length).catch(() => null);
  showSetup(root, count === 0);
  if (!setupBound) {
    setupBound = true;
    window.addEventListener('aibus:buses', (e) => showSetup(document, e.detail.count === 0));
  }
}

function showSetup(root, need) {
  const old = root.querySelector('.setup-banner');
  if (!need) { old?.remove(); return; }
  if (old) return;
  const page = root.querySelector('#page');
  if (!page) return;
  const banner = document.createElement('div');
  banner.className = 'setup-banner';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `
    <span class="setup-banner__icon">${icon('bus')}</span>
    <div><b>우리 학교 버스를 등록해 주세요</b><span>차량번호·인승·운전자를 등록해야 교직원이 버스를 골라 신청할 수 있습니다.</span></div>
    <a class="btn btn--primary btn--sm" href="#/admin/buses"><span>버스 등록하러 가기</span></a>`;
  page.before(banner);
}
