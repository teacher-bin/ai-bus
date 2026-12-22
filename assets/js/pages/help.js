// 도움말·사용 안내 (9단계) — 등급에 맞는 안내만 보여 준다
//  - 사용자 매뉴얼(PDF) 내려받기, 자주 묻는 질문, 개인정보 처리방침
import { icon } from '../ui/icons.js';
import { contactHtml } from './privacy.js';

const MANUALS = {
  member: { file: 'assets/manual/아이벗_사용자매뉴얼_교직원.pdf', label: '교직원용 사용자 매뉴얼' },
  manager: { file: 'assets/manual/아이벗_사용자매뉴얼_운전주무관.pdf', label: '운전주무관(학교관리자)용 매뉴얼' },
};

const GUIDES = {
  member: {
    title: '교직원 — 버스 신청하기',
    steps: [
      ['calendar', '달력에서 날짜 누르기', '[배차 캘린더]에서 운행할 날짜를 누르거나 위쪽 [배차 신청]을 누릅니다.'],
      ['clipboard', '신청서 쓰고 보내기', '시간·목적지·인원을 적고 [신청]을 누르면 운전주무관에게 알림이 갑니다.'],
      ['bell', '알림으로 결과 확인', '승인·반려되면 위쪽 종에 숫자가 붙습니다. 누르면 결과와 배정 차량이 보입니다.'],
      ['history', '바꾸거나 취소하기', '[내 신청]에서 승인 전에는 직접 수정·철회, 승인 뒤에는 수정·취소를 요청합니다.'],
    ],
  },
  manager: {
    title: '운전주무관 — 신청 처리하기',
    steps: [
      ['inbox', '접수함 열기', '새 신청이 오면 종에 숫자가 붙습니다. [접수함]에서 승인 대기·변경 요청을 봅니다.'],
      ['check', '승인 또는 반려', '[승인]을 누르고 배정할 버스를 고릅니다. 반려할 때는 사유를 적습니다.'],
      ['bus', '버스·근무 등록', '[버스·근무 관리]에서 버스를 등록하고, 출장·연가를 넣으면 그날은 본교차량 신청이 막힙니다.'],
      ['link', '직원 초대', '[공유하기]의 학교 링크를 메신저로 보내면 교직원이 아이디를 만들어 들어옵니다.'],
    ],
  },
  super: {
    title: '최고관리자 — 운영하기',
    steps: [
      ['gauge', '전체 학교 보기', '[전체 학교]에서 학교별 현황과 할 일 알림을 확인하고, 학교를 눌러 들어가거나 관리자를 지정합니다.'],
      ['school', '개설 신청 처리', '[개설 신청]에서 승인하거나 [대신 개설]로 학교와 링크를 만들어 줍니다.'],
      ['sliders', '설정', '직위 목록, 임시공휴일, 관내 학교 목록을 고칩니다.'],
      ['database', '백업·정리', '한 달에 한 번 전체 백업을 받고, 해마다 3월에 오래된 자료를 정리합니다.'],
    ],
  },
};

const FAQ = {
  member: [
    ['비밀번호를 잊었어요', '학교 운전주무관에게 초기화 코드(6자리)를 받아, 학교 링크 화면의 [비밀번호를 잊었어요]에서 새 비밀번호를 정합니다. 전에 낸 신청은 그대로 남습니다.'],
    ['신청 버튼이 눌리지 않는 날이 있어요', '그날 운전원이 출장·연가 등으로 자리를 비워 본교차량을 쓸 수 없는 날입니다. 외부 임차로는 신청할 수 있습니다.'],
    ['이름이나 직위가 바뀌었어요', '학교 운전주무관에게 고쳐 달라고 요청해 주세요.'],
  ],
  manager: [
    ['교직원이 비밀번호를 잊었대요', '[직원 관리]에서 그 직원의 [초기화 코드]를 눌러 6자리 코드를 알려 주세요. 24시간 안에 써야 합니다.'],
    ['학교 링크가 밖으로 퍼졌어요', '[공유하기]에서 [새 직원 받기]를 끄면 더 이상 가입할 수 없습니다. 모르는 사람은 [직원 관리]에서 삭제합니다.'],
    ['다른 학교로 옮기게 됐어요', '[직원 관리]에서 후임자에게 [학교관리자 권한 인계]를 보냅니다. 후임자가 접속해 수락하면 넘어갑니다.'],
  ],
  super: [
    ['학교관리자가 연락이 안 돼요', '[전체 학교]에서 학교를 눌러 [학교관리자 지정]으로 다른 직원을 관리자로 바꿀 수 있습니다.'],
    ['무료 사용량이 걱정돼요', '[백업·사용량]의 Firebase 사용량 바로가기에서 하루 읽기 횟수를 확인합니다. 한도를 넘으면 다음 날 오후 4~5시까지 멈출 뿐 요금은 나가지 않습니다.'],
  ],
};

export function renderHelp(page, { session }) {
  const isSuper = session.isSuper && !session.school;
  const isManager = ['admin', 'subadmin'].includes(session.role) || session.as;
  const keys = isSuper ? ['super'] : isManager ? ['manager', 'member'] : ['member'];
  const manuals = isSuper ? [] : isManager ? [MANUALS.manager, MANUALS.member] : [MANUALS.member];

  page.innerHTML = `
    <div class="help">
      ${manuals.length ? `
      <section class="card help__manuals">
        <div class="help__manuals-text">
          <h2>${icon('download')} 사용자 매뉴얼</h2>
          <p>실제 화면에 누르는 순서를 표시한 안내서입니다. 내려받아 보거나 인쇄해 쓰세요.</p>
        </div>
        <div class="help__files">
          ${manuals.map((m) => `<a class="btn btn--soft" href="${m.file}" download>${icon('download')}<span>${m.label} (PDF)</span></a>`).join('')}
        </div>
      </section>` : ''}

      ${keys.map((k) => `
      <section class="card help__guide">
        <h2>${GUIDES[k].title}</h2>
        <ol class="help__steps">
          ${GUIDES[k].steps.map(([ic, t, d], i) => `
            <li><span class="help__num">${i + 1}</span><span class="help__ic">${icon(ic)}</span>
              <div><b>${t}</b><p>${d}</p></div></li>`).join('')}
        </ol>
      </section>`).join('')}

      <section class="card help__faq">
        <h2>자주 묻는 질문</h2>
        ${keys.flatMap((k) => FAQ[k]).map(([q, a]) => `
          <details><summary>${q}</summary><p>${a}</p></details>`).join('')}
      </section>

      <p class="help__legal"><button type="button" class="link-btn" data-privacy>${icon('shield')} 개인정보 처리방침</button></p>
      <p class="help__contact">${icon('mail')} ${contactHtml()}</p>
    </div>`;
}
