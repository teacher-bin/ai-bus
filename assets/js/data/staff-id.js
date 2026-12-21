// 교직원 아이디·비밀번호 규칙과 내부용 로그인 주소 만들기 (결정 24·25번, 계획서 5-6)
// 브라우저와 테스트(node)에서 함께 쓰므로 외부 모듈을 불러오지 않는다.

export const LOGIN_ID_MIN = 2;
export const LOGIN_ID_MAX = 20;
export const PASSWORD_MIN = 6;

// 아이디를 비교·저장용 표준 형태로: 앞뒤 공백 제거, 한글 조합형(NFC), 영문 소문자
export function normalizeLoginId(raw) {
  return String(raw ?? '').trim().normalize('NFC').toLowerCase();
}

// 규칙에 맞지 않으면 안내 문구, 맞으면 null
export function loginIdProblem(raw) {
  const id = normalizeLoginId(raw);
  if (!id) return '아이디를 입력해 주세요.';
  if (/\s/.test(id)) return '아이디에는 띄어쓰기를 쓸 수 없습니다.';
  if (!/^[a-z0-9가-힣]+$/.test(id)) return '아이디는 한글, 영문, 숫자만 쓸 수 있습니다.';
  if (id.length < LOGIN_ID_MIN) return `아이디는 ${LOGIN_ID_MIN}자 이상이어야 합니다.`;
  if (id.length > LOGIN_ID_MAX) return `아이디는 ${LOGIN_ID_MAX}자 이하여야 합니다.`;
  return null;
}

const WEAK = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '654321', '123123', '112233', '121212',
  '000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999',
  'qwerty', 'password', 'abcdef', 'abc123', 'asdfgh', 'qwer1234', 'a12345',
]);

export function passwordProblem(pw, loginId) {
  const p = String(pw ?? '');
  if (!p) return '비밀번호를 입력해 주세요.';
  if (p.length < PASSWORD_MIN) return `비밀번호는 ${PASSWORD_MIN}자 이상이어야 합니다.`;
  if (WEAK.has(p.toLowerCase()) || /^(.)\1+$/.test(p)) return '너무 쉬운 비밀번호입니다. 다른 번호를 써 주세요.';
  if (loginId && p.normalize('NFC').toLowerCase() === normalizeLoginId(loginId)) {
    return '아이디와 같은 비밀번호는 쓸 수 없습니다.';
  }
  return null;
}

// 아이디 → 내부 변환값 (Firestore 문서 ID 겸 로그인 주소 앞부분)
//  - 영문 소문자·숫자로만 된 아이디: 그대로 (예: kimhd)
//  - 한글이 섞인 아이디: 'k-' + 글자마다 36진수 3자리 (최대 2 + 60 = 62자)
export function encodeLoginId(raw) {
  const id = normalizeLoginId(raw);
  if (/^[a-z0-9]+$/.test(id)) return id;
  let out = 'k-';
  for (const ch of id) {
    const cp = ch.codePointAt(0);
    let n;
    if (cp >= 48 && cp <= 57) n = cp - 48;              // 0-9  → 0..9
    else if (cp >= 97 && cp <= 122) n = cp - 97 + 10;  // a-z  → 10..35
    else if (cp >= 0xac00 && cp <= 0xd7a3) n = cp - 0xac00 + 36; // 가-힣 → 36..
    else throw new Error('아이디에 쓸 수 없는 글자가 있습니다.');
    out += n.toString(36).padStart(3, '0');
  }
  return out;
}

// 내부용 로그인 주소 (firestore.rules 의 staffEmail 과 반드시 같아야 함)
export function staffEmail(enc, gen, linkCode) {
  return `${enc}@g${gen}.${String(linkCode).toLowerCase()}.aibus.invalid`;
}

// 공유 링크 코드: 대문자·숫자 6자. 눈으로 헷갈리는 0 O 1 I L 과,
// 숫자와 닮은 B(8) S(5) Z(2)는 새로 만들 때 쓰지 않는다. 확인(LINK_CODE_RE)은 조금 넓게 받는다.
export const LINK_ALPHABET = '23456789ACDEFGHJKMNPQRTUVWXY';
export const LINK_CODE_RE = /^[2-9A-HJKMNP-Z]{6}$/;

function randomInts(n, max) {
  const out = [];
  const buf = new Uint32Array(n * 2);
  globalThis.crypto.getRandomValues(buf);
  const limit = Math.floor(0x100000000 / max) * max; // 치우침 방지
  for (const v of buf) {
    if (v < limit) out.push(v % max);
    if (out.length === n) return out;
  }
  return out.length === n ? out : randomInts(n, max);
}

export function newLinkCode() {
  return randomInts(6, LINK_ALPHABET.length).map((i) => LINK_ALPHABET[i]).join('');
}

export function newResetCode() {
  return randomInts(6, 10).join('');
}
