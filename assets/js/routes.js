// 화면 목록 — 주소(#/...)와 메뉴, 화면 그리기 함수를 연결한다.
// who: 이 메뉴를 볼 수 있는 사람
//   'member'  학교 구성원 모두 / 'manager' 학교관리자·부관리자 / 'super' 최고관리자
// live: 실제 로그인 데이터가 있어야 하는 화면 (미리보기에서는 숨김)
// note: 상단 바 제목 옆에 붙는 짧은 안내 (아직 연결 전인 화면 표시용)
import { isPreview } from './auth.js';
import { renderCalendarPreview } from './pages/calendar-preview.js';
import {
  renderMyPreview,
  renderInboxPreview,
  renderMembersPreview,
  renderBusesPreview,
  renderStatsPreview,
  renderSchedulePreview,
  renderSuperPreview,
} from './pages/placeholders.js';
import { renderShare } from './pages/share.js';
import { renderSuperApply } from './pages/super-apply.js';
import { renderSuperHome } from './pages/super-home.js';
import { renderSuperSettings } from './pages/super-settings.js';
import { renderSuperBackup } from './pages/super-backup.js';
import { renderMembers } from './pages/members.js';
import { renderBuses } from './pages/buses.js';
import { renderCalendar } from './pages/calendar.js';
import { renderInbox } from './pages/inbox.js';
import { renderMy } from './pages/my.js';
import { renderSchedule } from './pages/schedule.js';
import { renderStats } from './pages/stats.js';
import { renderHelp } from './pages/help.js';

// 미리보기(?preview)에서는 예시 화면, 실제 로그인에서는 진짜 화면
const live = (real, preview) => (page, ctx) => (isPreview ? preview(page, ctx) : real(page, ctx));

export const sections = [
  { id: 'use', label: '이용' },
  { id: 'admin', label: '학교 관리' },
  { id: 'super', label: '최고관리자' },
];

export const routes = [
  {
    path: '/calendar', section: 'use', who: 'member', icon: 'calendar', label: '배차 캘린더', short: '캘린더', title: '배차 캘린더',
    render: live(renderCalendar, renderCalendarPreview), tab: true,
    note: () => (isPreview ? '예시 데이터 미리보기' : ''),
  },
  { path: '/my', section: 'use', who: 'member', icon: 'clipboard', label: '내 신청', short: '내 신청', title: '내 신청', render: live(renderMy, renderMyPreview), tab: true, note: () => (isPreview ? '예시 데이터 미리보기' : '') },
  { path: '/admin/inbox', section: 'admin', who: 'manager', icon: 'inbox', label: '접수함', short: '접수함', title: '접수함', render: live(renderInbox, renderInboxPreview), tab: true, note: () => (isPreview ? '예시 데이터 미리보기' : '') },
  { path: '/admin/share', section: 'admin', who: 'manager', icon: 'link', label: '공유하기', short: '공유', title: '우리 학교 공유하기', render: renderShare, tab: true, live: true },
  { path: '/admin/members', section: 'admin', who: 'manager', icon: 'users', label: '직원 관리', short: '직원', title: '직원 관리', render: live(renderMembers, renderMembersPreview) },
  { path: '/admin/buses', section: 'admin', who: 'manager', icon: 'bus', label: '버스·근무 관리', short: '버스', title: '버스·근무 관리', render: live(renderBuses, renderBusesPreview) },
  { path: '/admin/schedule', section: 'admin', who: 'manager', icon: 'flag', label: '학사일정', short: '일정', title: '학사일정', render: live(renderSchedule, renderSchedulePreview) },
  { path: '/admin/stats', section: 'admin', who: 'manager', icon: 'chart', label: '통계·기록', short: '통계', title: '통계·활동 기록', render: live(renderStats, renderStatsPreview), note: () => (isPreview ? '예시 데이터 미리보기' : '') },
  { path: '/super', section: 'super', who: 'super', icon: 'gauge', label: '전체 학교', short: '전체', title: '전체 학교 현황', render: live(renderSuperHome, renderSuperPreview), tab: true, note: () => (isPreview ? '예시 화면' : '') },
  { path: '/super/apply', section: 'super', who: 'super', icon: 'school', label: '개설 신청', short: '개설', title: '학교 버스 개설 신청', render: renderSuperApply, tab: true, live: true },
  { path: '/super/settings', section: 'super', who: 'super', icon: 'sliders', label: '설정', short: '설정', title: '설정', render: renderSuperSettings, tab: true, live: true },
  { path: '/super/backup', section: 'super', who: 'super', icon: 'database', label: '백업·사용량', short: '백업', title: '백업·사용량', render: renderSuperBackup, tab: true, live: true },
  { path: '/help', section: 'help', who: 'all', icon: 'info', label: '도움말·사용 안내', short: '도움말', title: '도움말·사용 안내', render: renderHelp },
];

// 이 사람이 볼 수 있는 화면만 고른다
export function routesFor(session) {
  if (!session || session.state === 'preview') return routes.filter((r) => !r.live); // 미리보기에는 실제 데이터가 필요한 화면을 빼고 보여 준다
  // 최고관리자가 학교에 들어간 동안: 달력 + 학교 관리 메뉴 (신청·내 신청은 학교 직원만)
  if (session.as) return routes.filter((r) => r.who === 'manager' || r.path === '/calendar' || r.who === 'all');
  const can = (r) => {
    if (r.who === 'all') return true;
    if (r.who === 'super') return session.isSuper;
    if (r.who === 'manager') return ['admin', 'subadmin'].includes(session.role);
    return !!session.member;
  };
  return routes.filter(can);
}

export function defaultPathFor(session) {
  const list = routesFor(session);
  return list[0]?.path || '/calendar';
}
