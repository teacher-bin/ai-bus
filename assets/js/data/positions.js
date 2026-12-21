// 직위 목록 (기본값, 결정 19번). 7단계에서 최고관리자가 고칠 수 있게 config/positions 로 옮긴다.
// 회원 정보에는 고유번호(id)를 저장하므로 이름이 바뀌어도 기존 정보가 그대로 이어진다.
export const POSITIONS = [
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
];

export function positionName(id) {
  return POSITIONS.find((p) => p.id === id)?.name || id || '';
}

export function positionOptions(selected = '') {
  return [
    `<option value="" disabled ${selected ? '' : 'selected'}>직위를 고르세요</option>`,
    ...POSITIONS.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.name}</option>`),
  ].join('');
}
