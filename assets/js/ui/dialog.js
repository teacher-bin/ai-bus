// 가운데 뜨는 창(브라우저 기본 <dialog>) — Esc·바깥 누르기로 닫힘
//
// openDialog({ title, body, actions, onAction, onOpen })
//   actions: [{ label, value, kind: 'btn--primary' | 'btn--danger' | 'btn--soft', close: true }]
//     close: true 인 버튼(취소 등)은 onAction 없이 바로 닫힌다.
//   onAction(value, form): 버튼을 누르면 호출. false 를 돌려주거나 오류가 나면 창을 닫지 않는다.
//   돌려주는 값: 누른 버튼의 value (닫기·Esc 는 null)
import { esc } from './dom.js';

export function openDialog({ title, body = '', actions = [{ label: '닫기', value: null, close: true }], onAction, onOpen, wide = false, className = '' }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = `dlg${wide ? ' dlg--wide' : ''}${className ? ` ${className}` : ''}`;
    d.innerHTML = `
      <form method="dialog" class="dlg__box" novalidate>
        <h2 class="dlg__title">${esc(title)}</h2>
        <div class="dlg__body">${body}</div>
        <div class="dlg__actions">
          ${actions.map((a, i) => `<button class="btn ${a.kind || 'btn--soft'}" value="${i}" ${a.close ? 'formnovalidate' : ''}><span>${esc(a.label)}</span></button>`).join('')}
        </div>
      </form>`;
    document.body.append(d);
    const form = d.querySelector('form');
    let result = null;
    // 닫을 때 바로 지운다 ('close' 이벤트가 늦거나 안 오는 브라우저가 있어 직접 정리)
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      resolve(result);
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const i = Number(e.submitter?.value ?? actions.findIndex((a) => !a.close));
      const a = actions[i];
      if (!a) return;
      if (a.close || !onAction) {
        result = a.value ?? null;
        finish();
        return;
      }
      const btn = e.submitter || form.querySelector(`[value="${i}"]`);
      const span = btn?.querySelector('span');
      const label = span?.textContent;
      form.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      if (span) span.textContent = '처리 중…';
      let ok = false;
      try {
        ok = (await onAction(a.value, form)) !== false;
      } catch (err) {
        console.error(err);
        ok = false;
      }
      form.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      if (span) span.textContent = label;
      if (ok) {
        result = a.value ?? null;
        finish();
      }
    });

    // 창 바깥(어두운 부분)을 누르면 닫기
    d.addEventListener('click', (e) => { if (e.target === d) finish(); });
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(); }); // Esc
    d.addEventListener('close', finish);

    onOpen?.(d, form);
    d.showModal();
  });
}

export function confirmDialog({ title, body, ok = '확인', danger = false }) {
  return openDialog({
    title,
    body,
    actions: [
      { label: '취소', value: false, close: true },
      { label: ok, value: true, kind: danger ? 'btn--danger' : 'btn--primary', close: true },
    ],
  }).then((v) => v === true);
}
