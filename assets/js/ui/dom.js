// 작은 DOM 도우미

// 사용자 입력·외부 데이터를 HTML에 넣을 때는 반드시 이 함수로 감싼다.
export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function initials(name) {
  const s = String(name || '').trim();
  if (!s) return '?';
  // 한글 이름은 성을 뺀 두 글자, 영문은 첫 글자
  if (/^[가-힣]{2,4}$/.test(s)) return s.length >= 3 ? s.slice(1, 3) : s;
  return s[0].toUpperCase();
}

const days = ['일', '월', '화', '수', '목', '금', '토'];
export function todayLabel(date = new Date()) {
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${days[date.getDay()]}요일`;
}

// View Transitions API가 있으면 부드럽게, 없으면 바로 바꾼다.
export function transition(update) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  document.startViewTransition(update);
}
