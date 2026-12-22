// 1단계 미리보기 화면들 — 각 기능은 해당 개발 단계에서 실제 화면으로 바뀐다.
// (첫 화면인 배차 캘린더는 calendar-preview.js)
import { icon } from '../ui/icons.js';

function empty({ iconName, title, desc }) {
  return `
    <div class="card">
      <div class="empty">
        <div class="empty__icon">${icon(iconName)}</div>
        <p class="empty__title">${title}</p>
        <p class="empty__desc">${desc}</p>
      </div>
    </div>`;
}

function stat(iconName, label, value, unit, tone = '') {
  return `
    <div class="card lift kpi kpi--compact">
      <div class="kpi__head"><span class="kpi__icon ${tone ? `kpi__icon--${tone}` : ''}">${icon(iconName)}</span>${label}</div>
      <div class="kpi__num">${value}<small>${unit}</small></div>
    </div>`;
}

export function renderMyPreview(el) {
  el.innerHTML = `
    <div class="stat-row">
      ${stat('clock', '승인 대기', 0, '건', 'pending')}
      ${stat('check', '접수 완료', 0, '건')}
      ${stat('route', '올해 운행', 0, '건')}
    </div>
    ${empty({
      iconName: 'clipboard',
      title: '아직 신청한 배차가 없어요',
      desc: '캘린더에서 날짜를 눌러 배차를 신청하면 이곳에서 진행 상황을 확인하고 수정·취소를 요청할 수 있어요.',
    })}`;
}

export function renderInboxPreview(el) {
  el.innerHTML = `
    <div class="stat-row">
      ${stat('inbox', '승인 대기', 0, '건', 'pending')}
      ${stat('sliders', '변경·취소 요청', 0, '건')}
      ${stat('users', '가입 신청', 0, '명')}
    </div>
    ${empty({ iconName: 'inbox', title: '처리할 신청이 없어요', desc: '새 배차 신청이 들어오면 이곳과 알림에 바로 표시됩니다.' })}`;
}

export function renderMembersPreview(el) {
  el.innerHTML = `
    ${empty({ iconName: 'users', title: '가입한 직원이 없어요', desc: '교직원이 가입을 신청하면 승인하고, 부관리자를 지정하거나 관리자 권한을 인계할 수 있어요.' })}`;
}

export function renderBusesPreview(el) {
  el.innerHTML = `
    ${empty({ iconName: 'bus', title: '등록된 버스가 없어요', desc: '버스의 인승·차량번호·운전자를 등록하고, 출장·연가 등 근무상황을 입력하면 달력에 신청 불가일로 표시돼요.' })}`;
}

export function renderSchedulePreview(el) {
  el.innerHTML = empty({ iconName: 'flag', title: '학사일정 관리', desc: '나이스에서 받아 온 학사일정을 확인하고, 틀린 일정은 숨기고 빠진 일정은 직접 추가합니다. 실제 로그인하면 사용할 수 있어요.' });
}

export function renderStatsPreview(el) {
  el.innerHTML = `
    <div class="stat-row stat-row--4">
      ${stat('bus', '이번 달 운행', 0, '건')}
      ${stat('calendar', '올해 누적 운행', 0, '건')}
      ${stat('map', '관외 운행 비율', 0, '%')}
      ${stat('users', '이용 교직원', 0, '명')}
    </div>
    ${empty({ iconName: 'chart', title: '아직 통계를 낼 운행 기록이 없어요', desc: '운행이 쌓이면 월별 운행 건수, 관내·관외 비율, 학년별 이용 현황을 그래프로 보여 드려요.' })}`;
}

export function renderSuperPreview(el) {
  el.innerHTML = `
    <div class="stat-row stat-row--4">
      ${stat('school', '개설 학교', 0, '곳')}
      ${stat('inbox', '개설 신청', 0, '건', 'pending')}
      ${stat('users', '전체 회원', 0, '명')}
      ${stat('bus', '이번 달 신청', 0, '건')}
    </div>
    ${empty({ iconName: 'school', title: '개설된 학교가 없어요', desc: '주무관이 학교 버스 개설을 신청하면 이곳에서 승인하고, 각 학교에 들어가 함께 관리할 수 있어요.' })}`;
}
