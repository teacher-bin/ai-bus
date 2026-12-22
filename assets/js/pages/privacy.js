// 개인정보 처리방침·수집 동의 안내 (9단계)
//  - 로그인 화면·학교 링크 화면·내 계정 메뉴·도움말에서 연다 (로그인 없이도 볼 수 있다)
//  - 동의 상자 옆 [자세히 보기]도 같은 창을 연다
import { openDialog } from '../ui/dialog.js';

// ▼ 운영 기관과 문의처 (공개 화면·매뉴얼에 그대로 보입니다)
export const PRIVACY = {
  org: '경상남도하동교육지원청',
  effective: '2026. 12. 22.',
};

// 문의처: 개발자 (로그인 화면·도움말·처리방침에 함께 보인다)
export const CONTACT = {
  label: '문의(개발자)',
  who: '횡천초등학교 교무부장',
  email: 'slowbts@gmail.com',
};

export function contactHtml() {
  return `<span class="contact-line">${CONTACT.label} ${CONTACT.who} · <a href="mailto:${CONTACT.email}">${CONTACT.email}</a></span>`;
}

// 가입·개설 신청 화면의 짧은 동의 문구 (법에서 알리도록 한 네 가지)
export function consentHtml(kind) {
  const items = kind === 'officer' ? '이름, 직위, 이메일' : '이름, 직위, 아이디';
  return `
    <div class="consent">
      <ul class="consent__list">
        <li><b>목적</b> 학교 통학버스 배차 신청·승인·운행 관리</li>
        <li><b>항목</b> ${items} (학생 정보는 받지 않습니다)</li>
        <li><b>보유 기간</b> 운행한 학년도가 끝난 뒤 3년, 학교에서 빠지면 같은 기준으로 삭제</li>
        <li><b>거부할 권리</b> 동의하지 않을 수 있으나, 이 경우 서비스를 쓸 수 없어 학교 담당자에게 따로 신청해야 합니다</li>
      </ul>
      <button type="button" class="link-btn consent__more" data-privacy>개인정보 처리방침 자세히 보기</button>
    </div>`;
}

const BODY = () => `
  <div class="privacy">
    <p class="privacy__lead">${PRIVACY.org}은(는) 통학버스 배차정보시스템 <b>아이·벗(AI·BUS)</b>을 운영하면서
      꼭 필요한 개인정보만 처리하고, 아래와 같이 안전하게 관리합니다.</p>

    <h3>1. 처리 목적</h3>
    <p>학교 통학버스의 배차 신청, 승인, 운행 현황 공유, 이용 통계, 이용자 확인과 알림에만 씁니다. 다른 목적으로 쓰거나 제3자에게 제공하지 않습니다.</p>

    <h3>2. 처리 항목</h3>
    <table class="privacy__tbl">
      <tr><th>교직원</th><td>이름, 직위, 아이디(비밀번호는 암호화되어 운영자도 볼 수 없음), 배차 신청 내용(인솔자 이름, 인원 수 등)</td></tr>
      <tr><th>운전주무관<br>(학교관리자)</th><td>이름, 직위, 이메일(구글 계정 또는 이메일 가입)</td></tr>
      <tr><th>운전원</th><td>이름, 연락처 — 학교관리자가 버스 정보에 입력한 경우</td></tr>
      <tr><th>자동 기록</th><td>신청·처리 시각과 처리한 사람(활동 기록), 알림 확인 시각</td></tr>
    </table>
    <p class="privacy__note">학생의 개인정보는 받지 않습니다(인원 수만 입력).</p>

    <h3>3. 보유 기간과 파기</h3>
    <p>배차 기록과 활동 기록은 <b>운행한 학년도(3월~다음 해 2월)가 끝난 뒤 3년</b> 동안 보관한 뒤 삭제합니다.
      학교에서 빠진 직원의 정보도 같은 기준으로 삭제합니다. 알림은 30일이 지나면 화면에서 보이지 않습니다.
      삭제는 최고관리자가 [오래된 자료 정리]로 되돌릴 수 없게 지웁니다.</p>

    <h3>4. 처리 위탁과 보관 위치</h3>
    <p>자료는 Google의 Firebase(Cloud Firestore, <b>서울 리전</b>)에 저장합니다. 로그인 정보(이메일, 내부 아이디)는 Google Firebase Authentication이 처리하며
      Google의 국외 데이터센터에 보관될 수 있습니다. 화면은 GitHub Pages에서 제공합니다.</p>

    <h3>5. 정보주체의 권리</h3>
    <p>본인의 개인정보를 열람·정정·삭제하거나 처리를 멈추도록 요청할 수 있습니다. 이름·직위 정정과 학교에서 빠지기는 학교 운전주무관(학교관리자)에게,
      그 밖의 요청은 아래 문의처로 연락해 주세요.</p>

    <h3>6. 안전성 확보 조치</h3>
    <p>모든 통신은 암호화(HTTPS)되며, 보안 규칙으로 자기 학교 자료만, 등급에 맞는 범위만 볼 수 있게 막습니다. 비밀번호는 운영자도 볼 수 없게 암호화해 보관합니다.</p>

    <h3>7. 문의처</h3>
    <p>${CONTACT.who}(개발자) · 이메일 <a href="mailto:${CONTACT.email}">${CONTACT.email}</a></p>

    <p class="privacy__note">이 처리방침은 ${PRIVACY.effective}부터 적용합니다.</p>
  </div>`;

export function openPrivacy() {
  return openDialog({ title: '개인정보 처리방침', body: BODY(), wide: true, className: 'dlg--privacy' });
}

// 화면 안의 [data-privacy] 버튼을 누르면 처리방침을 연다
export function bindPrivacyLinks(root) {
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-privacy]')) { e.preventDefault(); openPrivacy(); }
  });
}
