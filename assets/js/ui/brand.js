// 서비스 로고: 아이·벗(AI·BUS)
// - 서비스명 "아이·벗"을 크게, 시스템 정식 명칭은 작은 설명으로 붙인다.
// - "아이들의 안전한 등하교를 돕는 든든한 벗" + "AI의 도움으로 자동화된 BUS 관리"라는 뜻.
import { icon } from './icons.js';

export const SERVICE_NAME = '아이·벗';
export const SERVICE_EN = 'AI·BUS';
export const SYSTEM_NAME = '경상남도하동교육지원청 통학버스 배차정보시스템';
export const SERVICE_TAGLINE = '아이들의 안전한 등하교를 돕는 든든한 벗';

// 아이·벗 글자: 가운데 점에 포인트 색
export const wordmark = `<span class="brand__word">아이<span class="brand__dot">·</span>벗</span>`;

/**
 * @param {object} o
 * @param {'sidebar'|'login'} o.variant
 * @param {string} [o.href]
 */
export function brandHtml({ variant = 'sidebar', href } = {}) {
  const tag = href ? 'a' : 'div';
  const attr = href ? ` href="${href}" aria-label="${SERVICE_NAME} 처음 화면"` : '';
  const sub = variant === 'login' ? SYSTEM_NAME : '통학버스 배차정보시스템';
  return `
    <${tag} class="brand brand--${variant}"${attr}>
      <div class="brand__mark">${icon('bus')}</div>
      <div class="brand__text">
        <span class="brand__name">${wordmark}<span class="brand__en">${SERVICE_EN}</span></span>
        <span class="brand__org">${sub}</span>
      </div>
    </${tag}>`;
}
