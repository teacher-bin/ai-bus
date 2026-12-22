// 최고관리자: 전체 백업 내려받기, Firebase 사용량 보는 곳
import { icon } from '../ui/icons.js';
import { toast } from '../ui/toast.js';
import { exportAll, markBackup, retentionCutoff, findOldData, deleteOldData } from '../data/super.js';
import { confirmDialog } from '../ui/dialog.js';
import { db, isEmu } from '../firebase.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

const PROJECT = 'ai-bus-8635c';
const CONSOLE = `https://console.firebase.google.com/project/${PROJECT}`;
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export async function renderSuperBackup(page) {
  const snap = await getDoc(doc(db, 'config/backup')).catch(() => null);
  let last = snap?.exists() ? snap.data() : null;

  const cut = retentionCutoff();
  const draw = () => {
    const at = last?.lastAt?.toDate?.();
    const days = at ? Math.floor((Date.now() - at.getTime()) / 86400_000) : null;
    page.innerHTML = `
      <div class="sset">
        <section class="card sset__card backup">
          <header class="sset__head">
            <div><h2>전체 백업</h2><p>무료 요금제에는 자동 백업이 없어서, 한 달에 한 번 모든 자료를 파일로 내려받아 보관합니다.</p></div>
          </header>
          <div class="backup__body">
            <span class="kpi__icon backup__icon">${icon('database')}</span>
            <div class="backup__text">
              <b>${at ? `마지막 백업: ${stamp(at)}` : '아직 백업한 적이 없습니다'}</b>
              <small>${at ? `${days === 0 ? '오늘' : `${days}일 전`} · 문서 ${Number(last.count || 0).toLocaleString('ko-KR')}개` : '처음 한 번은 지금 받아 두세요.'}</small>
              ${days != null && days > 30 ? '<span class="badge badge--pending">30일이 지났습니다</span>' : ''}
            </div>
            <button type="button" class="btn btn--primary" data-act="backup">${icon('download')}<span>전체 백업 내려받기</span></button>
          </div>
          <p class="backup__progress" data-slot="progress" hidden></p>
          <ul class="dlg__list backup__notes">
            <li>모든 학교의 직원·버스·신청·달력·근무상황·활동 기록과 설정이 <b>JSON 파일 하나</b>로 받아집니다.</li>
            <li>원본 그대로라 문제가 생겼을 때 이 파일로 복구할 수 있습니다. 표로 보려면 학교별 [통계·기록]의 엑셀을 쓰세요.</li>
            <li>교직원 성명 등 개인정보가 들어 있으니 <b>업무용 PC나 교육청 클라우드</b>에만 보관해 주세요.</li>
            <li>문서를 모두 한 번씩 읽으므로, 학교가 많으면 하루 읽기 한도(5만 회)의 일부를 씁니다. 하루에 여러 번 받지 마세요.</li>
          </ul>
        </section>

        <section class="card sset__card backup">
          <header class="sset__head">
            <div><h2>오래된 자료 정리</h2><p>개인정보 보유 기간(운행한 학년도가 끝난 뒤 3년)이 지난 자료를 지웁니다. 해마다 3월에 한 번 하면 됩니다.</p></div>
          </header>
          <div class="backup__body">
            <span class="kpi__icon backup__icon backup__icon--warn">${icon('history')}</span>
            <div class="backup__text">
              <b>${cut.lastYear}학년도까지의 자료</b>
              <small>${cut.date.replace(/-/g, '. ')}. 전의 배차 신청·달력·근무상황·활동 기록·알림, 그 전에 학교에서 빠진 직원</small>
            </div>
            <button type="button" class="btn btn--soft" data-act="scan">${icon('history')}<span>정리할 자료 찾기</span></button>
          </div>
          <p class="backup__progress" data-slot="clean" hidden></p>
        </section>

        <section class="card sset__card">
          <header class="sset__head">
            <div><h2>Firebase 사용량</h2><p>무료 한도를 넘으면 요금이 나가지 않고, 한국시간 오후 4~5시쯤 한도가 다시 채워질 때까지 기능이 멈춥니다.</p></div>
          </header>
          <div class="usage">
            <a class="usage__link" href="${CONSOLE}/firestore/databases/-default-/usage" target="_blank" rel="noopener">
              ${icon('chart')}<span><b>Firestore 사용량</b><small>문서 읽기 하루 5만 회 · 쓰기 2만 회 · 저장 1GiB</small></span>${icon('external')}</a>
            <a class="usage__link" href="${CONSOLE}/authentication/users" target="_blank" rel="noopener">
              ${icon('users')}<span><b>로그인 계정</b><small>가입한 계정 목록과 수</small></span>${icon('external')}</a>
            <a class="usage__link" href="${CONSOLE}/usage" target="_blank" rel="noopener">
              ${icon('gauge')}<span><b>전체 사용량·요금</b><small>무료 요금제(Spark)인지, 한도에 가까운지</small></span>${icon('external')}</a>
          </div>
          <p class="members__help">${icon('info')}<span>사용량은 서버 기능 없이는 이 화면 안에서 직접 읽을 수 없어서, Firebase 콘솔로 연결합니다.
            콘솔은 프로젝트 소유자(최고관리자) 구글 계정으로 열립니다.</span></p>
        </section>
      </div>`;
  };
  draw();

  page.onclick = async (e) => {
    const scan = e.target.closest('[data-act="scan"]');
    if (scan) { cleanOld(scan); return; }
    const btn = e.target.closest('[data-act="backup"]');
    if (!btn) return;
    const prog = page.querySelector('[data-slot="progress"]');
    btn.disabled = true;
    prog.hidden = false;
    prog.textContent = '자료를 모으는 중…';
    try {
      const data = await exportAll((step) => { prog.textContent = `${step} 자료를 모으는 중…`; });
      const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
      const d = new Date();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `아이벗_전체백업_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${isEmu ? '_에뮬레이터' : ''}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      await markBackup(data.count).catch(() => {});
      last = { lastAt: { toDate: () => new Date() }, count: data.count };
      toast(`백업 파일을 내려받았습니다. (문서 ${data.count.toLocaleString('ko-KR')}개)`, { type: 'success' });
      draw();
    } catch (err) {
      console.error(err);
      btn.disabled = false;
      prog.textContent = '백업하지 못했습니다. 잠시 후 다시 시도해 주세요.';
      toast('백업하지 못했습니다.', { type: 'error' });
    }
  };
}

// 오래된 자료 정리: 찾기 → 개수 확인 → 지우기
async function cleanOld(btn) {
  const page = btn.closest('.sset');
  const prog = page.querySelector('[data-slot="clean"]');
  btn.disabled = true;
  prog.hidden = false;
  prog.textContent = '정리할 자료를 찾는 중…';
  try {
    const found = await findOldData((name) => { prog.textContent = `${name} 자료를 확인하는 중…`; });
    if (!found.total) { prog.textContent = '지울 자료가 없습니다. 보유 기간이 지난 자료가 아직 없어요.'; return; }
    const L = { bookings: '배차 신청', calendar: '달력 요약(월)', leaves: '근무상황', logs: '활동 기록', notices: '알림', members: '빠진 직원' };
    const list = Object.entries(found.count).filter(([, n]) => n).map(([k, n]) => `<li>${L[k]} <b>${n.toLocaleString('ko-KR')}건</b></li>`).join('');
    prog.textContent = `지울 자료 ${found.total.toLocaleString('ko-KR')}건을 찾았습니다.`;
    const ok = await confirmDialog({
      title: '오래된 자료를 지울까요?',
      body: `<p>${found.cutoff.lastYear}학년도까지의 자료입니다.</p><ul class="dlg__list">${list}</ul>
        <p class="dlg__note">지운 자료는 되돌릴 수 없습니다. 지우기 전에 위의 <b>전체 백업</b>을 받아 두었는지 확인해 주세요.</p>`,
      ok: `${found.total.toLocaleString('ko-KR')}건 지우기`,
      danger: true,
    });
    if (!ok) { prog.textContent = '정리를 취소했습니다.'; return; }
    await deleteOldData(found.refs, (n, total) => { prog.textContent = `지우는 중… ${n}/${total}`; });
    prog.textContent = `${found.total.toLocaleString('ko-KR')}건을 지웠습니다.`;
    toast('오래된 자료를 정리했습니다.', { type: 'success' });
  } catch (err) {
    console.error(err);
    prog.textContent = '정리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  } finally {
    btn.disabled = false;
  }
}

