// 우리 학교 공유하기 (학교관리자·부관리자) — 고정 링크, QR, 안내 문구, [새 직원 받기]
import { icon } from '../ui/icons.js';
import { esc } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { appUrl } from '../firebase.js';
import { createShareLink, getSchoolPublic, setOpen, countMembers } from '../data/schools.js';
import { SERVICE_NAME } from '../ui/brand.js';
import { busy } from './gate.js';

const QR_LIB = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';

async function qrSvg(text) {
  try {
    const { default: qrcode } = await import(QR_LIB);
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true, alt: 'QR 코드' });
  } catch {
    return '<p class="field__hint">QR 코드를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.</p>';
  }
}

function message(name, url) {
  return `[${SERVICE_NAME}] ${name} 통학버스 배차 신청 안내\n`
    + '아래 링크로 들어와 처음 한 번만 직위·성명·아이디·비밀번호를 정하면 바로 버스를 신청할 수 있습니다.\n'
    + url;
}

async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(done, { type: 'success' });
}

export async function renderShare(page, { session }) {
  const school = session.school;
  const isAdmin = session.role === 'admin';
  page.innerHTML = '<div class="card share-empty"><div class="spinner"></div></div>';

  if (!school.linkCode) {
    page.innerHTML = `
      <div class="card share-empty">
        <div class="state-icon">${icon('link')}</div>
        <h2>우리 학교 링크를 만들어 주세요</h2>
        <p>링크를 교직원에게 보내면, 교직원은 <b>가입 승인 없이</b> 처음 한 번만 직위·성명·아이디·비밀번호를 정하고 바로 배차를 신청합니다.</p>
        <div class="notice-box">${icon('info')}<span>링크는 <b>한 번 만들면 바뀌지 않습니다.</b> 주소 끝에 영문·숫자 6글자가 붙은 짧은 주소로 만들어집니다.</span></div>
        ${isAdmin
          ? `<button type="button" class="btn btn--primary btn--lg" data-action="create">${icon('link')}<span>공유 링크 만들기</span></button>`
          : '<p class="field__hint">링크는 학교관리자(운전주무관)가 만들 수 있습니다.</p>'}
      </div>`;
    page.querySelector('[data-action="create"]')?.addEventListener('click', (e) =>
      busy(e.currentTarget, '만드는 중…', async () => {
        try {
          school.linkCode = await createShareLink(school.id);
          toast('우리 학교 링크를 만들었습니다.', { type: 'success' });
          renderShare(page, { session });
        } catch {
          toast('링크를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
        }
      }));
    return;
  }

  const url = appUrl(`#/${school.linkCode}`);
  const [pub, members] = await Promise.all([
    getSchoolPublic(school.id).catch(() => null),
    countMembers(school.id).catch(() => null),
  ]);
  const open = pub?.open === true;
  const msg = message(school.name, url);

  page.innerHTML = `
    <div class="share">
      <section class="card share__link">
        <div class="share__head">
          <span class="kpi__icon">${icon('link')}</span>
          <div><h2>우리 학교 전용 링크</h2><p>한 번 만들어진 링크는 바뀌지 않습니다.</p></div>
        </div>
        <div class="share__url">
          <code>${esc(url)}</code>
          <button type="button" class="btn btn--primary" data-action="copy-url">${icon('copy')}<span>링크 복사</span></button>
        </div>
        <h3 class="share__sub">메신저로 보낼 안내 문구</h3>
        <pre class="share__msg">${esc(msg)}</pre>
        <button type="button" class="btn btn--soft" data-action="copy-msg">${icon('copy')}<span>안내 문구 복사</span></button>
      </section>

      <section class="card share__qr">
        <h2>QR 코드</h2>
        <p>교무실 게시판에 붙이거나 회의 화면에 띄우세요.</p>
        <div class="share__qrbox" data-slot="qr"><div class="spinner"></div></div>
        <button type="button" class="btn btn--soft" data-action="print">${icon('printer')}<span>인쇄하기</span></button>
      </section>

      <section class="card share__open">
        <div class="share__head">
          <span class="kpi__icon ${open ? '' : 'kpi__icon--pending'}">${icon('users')}</span>
          <div>
            <h2>새 직원 받기 <span class="badge ${open ? 'badge--approved' : 'badge--pending'}">${open ? '켜짐' : '꺼짐'}</span></h2>
            <p>${open
              ? '링크로 들어온 교직원이 아이디를 새로 만들 수 있습니다.'
              : '새 아이디를 만들 수 없습니다. 이미 등록한 직원은 그대로 로그인할 수 있어요.'}</p>
          </div>
          ${isAdmin ? `
            <label class="switch">
              <input type="checkbox" data-action="open" ${open ? 'checked' : ''} aria-label="새 직원 받기">
              <span class="switch__track"><span class="switch__thumb"></span></span>
            </label>` : ''}
        </div>
        <p class="share__note">${icon('info')}<span>등록한 직원 <b>${members ?? '-'}명</b>(주무관 포함). 직원이 다 들어오면 꺼 두는 것을 권합니다. 링크가 밖으로 퍼져도 새 계정이 생기지 않습니다.</span></p>
      </section>
    </div>`;

  page.querySelector('[data-action="copy-url"]').addEventListener('click', () => copy(url, '링크를 복사했습니다.'));
  page.querySelector('[data-action="copy-msg"]').addEventListener('click', () => copy(msg, '안내 문구를 복사했습니다. 메신저에 붙여 넣으세요.'));

  const svg = await qrSvg(url);
  page.querySelector('[data-slot="qr"]').innerHTML = svg;

  page.querySelector('[data-action="print"]').addEventListener('click', () => {
    const w = window.open('', '_blank', 'width=640,height=800');
    if (!w) { toast('팝업이 막혀 있습니다. 팝업을 허용해 주세요.', { type: 'error' }); return; }
    w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(school.name)} 통학버스 QR</title>
      <style>body{font-family:Pretendard,system-ui,sans-serif;text-align:center;padding:48px}h1{font-size:30px;margin:0 0 6px}p{font-size:18px;color:#444}svg{width:320px;height:320px;margin:24px auto}code{font-size:15px}</style>
      </head><body><h1>${esc(school.name)} 통학버스 배차 신청</h1><p>휴대폰 카메라로 찍어 들어오세요</p>${svg}<p><code>${esc(url)}</code></p>
      <script>window.onload=()=>{window.print()}<\/script></body></html>`);
    w.document.close();
  });

  page.querySelector('[data-action="open"]')?.addEventListener('change', async (e) => {
    const next = e.currentTarget.checked;
    e.currentTarget.disabled = true;
    try {
      await setOpen(school.id, next);
      toast(next ? '새 직원 받기를 켰습니다.' : '새 직원 받기를 껐습니다.', { type: 'success' });
      renderShare(page, { session });
    } catch {
      e.currentTarget.checked = !next;
      e.currentTarget.disabled = false;
      toast('바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.', { type: 'error' });
    }
  });
}
