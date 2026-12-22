// 직위 목록 (결정 19번). 최고관리자가 config/positions 에서 고친다(7단계).
// 회원 정보에는 고유번호(id)를 저장하므로 이름이 바뀌어도 기존 정보가 그대로 이어진다.
// 쓰지 않는 직위는 지우지 않고 '사용 중지'(active: false) — 새 가입 목록에서만 빠진다.
import { db } from '../firebase.js';
import { doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

export const DEFAULT_POSITIONS = [
  { id: 'principal', name: '교장' },
  { id: 'vice', name: '교감' },
  { id: 'teacher-e', name: '교사(초등)' },
  { id: 'teacher-k', name: '교사(유치원)' },
  { id: 'teacher-n', name: '교사(영양)' },
  { id: 'teacher-h', name: '교사(보건)' },
  { id: 'office-head', name: '행정실장' },
  { id: 'officer', name: '주무관' },
  { id: 'admin-staff', name: '교무행정원' },
  { id: 'care', name: '돌봄전담사' },
  { id: 'etc', name: '기타' },
].map((p) => ({ ...p, active: true }));

// 지금 쓰는 목록 (처음에는 기본값, loadPositions 뒤에는 서버 목록)
export let POSITIONS = DEFAULT_POSITIONS.map((p) => ({ ...p }));

let loaded = null;
export function loadPositions() {
  loaded ||= getDoc(doc(db, 'config/positions'))
    .then((snap) => {
      const list = snap.exists() ? snap.data().list : null;
      if (Array.isArray(list) && list.length) POSITIONS = list.map((p) => ({ id: p.id, name: p.name, active: p.active !== false }));
    })
    .catch(() => {});
  return loaded;
}

export async function savePositions(list) {
  const clean = list.map((p) => ({ id: p.id, name: p.name.trim(), active: p.active !== false }));
  await setDoc(doc(db, 'config/positions'), { list: clean, at: serverTimestamp() });
  POSITIONS = clean.map((p) => ({ ...p }));
}

export function positionName(id) {
  return POSITIONS.find((p) => p.id === id)?.name || DEFAULT_POSITIONS.find((p) => p.id === id)?.name || id || '';
}

// 가입·정보 수정 목록: 사용 중인 직위만. 이미 고른 직위가 사용 중지됐어도 그대로 보여 준다.
export function positionOptions(selected = '') {
  const shown = POSITIONS.filter((p) => p.active || p.id === selected);
  return [
    `<option value="" disabled ${selected ? '' : 'selected'}>직위를 고르세요</option>`,
    ...shown.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.name}</option>`),
  ].join('');
}
