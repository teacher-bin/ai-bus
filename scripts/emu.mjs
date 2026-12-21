// 내 PC에서 실제 Firebase 대신 쓰는 에뮬레이터(로그인 + Firestore)를 켠다.
// 실행: npm run emu  →  브라우저에서 http://localhost:5173/?emu
//
// 켜지면 시험용 계정과 학교를 만들어 둔다 (에뮬레이터 안에만 존재, 끄면 사라짐).
//   최고관리자: super@test.local / test-super-1
//   시험초등학교 학교관리자(주무관): admin@test.local / test-admin-1
//   시험초등학교 교직원 (링크 #/K7MX3Q, 비밀번호 모두 test-staff-1)
//     부관리자 박부장(아이디 park), 교직원 김교사(kim), 이교사(lee)
// 실제 계정·데이터에는 전혀 영향이 없다.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeLoginId, staffEmail } from '../assets/js/data/staff-id.js';

const PROJECT = 'demo-hadong-bus';
const AUTH = 'http://localhost:9099';
const STORE = 'http://localhost:8080';
export const SEED_SUPER = { email: 'super@test.local', password: 'test-super-1', name: '시험 최고관리자' };
const SEED_SCHOOL = { id: '9000001', name: '시험초등학교', code: 'K7MX3Q' };
const SEED_ADMIN = { email: 'admin@test.local', password: 'test-admin-1', name: '시험 주무관' };
const SEED_STAFF = [
  { loginId: 'park', name: '박부장', positionId: 'teacher-e', role: 'subadmin' },
  { loginId: 'kim', name: '김교사', positionId: 'teacher-e', role: 'member' },
  { loginId: 'lee', name: '이교사', positionId: 'teacher-k', role: 'member' },
];
const STAFF_PASSWORD = 'test-staff-1';

const env = { ...process.env };
if (!/^[\x20-\x7e]*$/.test(tmpdir())) {
  // Java 에뮬레이터는 임시 폴더 경로에 한글이 있으면 멈춘다 → 영문 경로를 알려 준다
  const dir = join(process.platform === 'win32' ? 'C:\\Users\\Public' : '/tmp', 'hadong-bus-tmp');
  mkdirSync(dir, { recursive: true });
  env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, `-Djdk.net.unixdomain.tmpdir=${dir}`].filter(Boolean).join(' ');
}

const child = spawn(`firebase emulators:start --only auth,firestore --project ${PROJECT}`, {
  stdio: ['inherit', 'pipe', 'inherit'],
  shell: true,
  env,
});

let seeded = false;
child.stdout.on('data', async (chunk) => {
  process.stdout.write(chunk);
  if (!seeded && /All emulators ready/i.test(String(chunk))) {
    seeded = true;
    try {
      await seed();
      console.log(`\n✔ 시험용 최고관리자: ${SEED_SUPER.email} / ${SEED_SUPER.password}`);
      console.log(`✔ ${SEED_SCHOOL.name} 학교관리자: ${SEED_ADMIN.email} / ${SEED_ADMIN.password}`);
      console.log(`✔ 교직원 링크 http://localhost:5173/?emu#/${SEED_SCHOOL.code} · 아이디 park(부관리자)·kim·lee / ${STAFF_PASSWORD}`);
      console.log('✔ 브라우저에서 http://localhost:5173/?emu 로 여세요.\n');
    } catch (err) {
      console.error('시험 데이터 준비 실패:', err.message);
    }
  }
});
child.on('exit', (code) => process.exit(code ?? 0));

// 계정 만들기 (verified: 이메일 확인 처리까지)
async function account(email, password, displayName, verified) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, displayName, returnSecureToken: true }),
  }).then((x) => x.json());
  if (!r.localId) throw new Error(JSON.stringify(r));
  if (verified) {
    await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({ localId: r.localId, emailVerified: true }),
    });
  }
  return r.localId;
}

// Firestore 문서 쓰기 — 에뮬레이터 관리자 권한으로 보안 규칙을 건너뛴다
const NOW = { __now: true };
function value(v) {
  if (v === NOW) return { timestampValue: new Date().toISOString() };
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  return { stringValue: String(v) };
}
async function put(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)]));
  const res = await fetch(`${STORE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(await res.text());
}

async function seed() {
  const superUid = await account(SEED_SUPER.email, SEED_SUPER.password, SEED_SUPER.name, true);
  await put('config/superAdmins', { uids: [superUid] });

  // 운영 중인 시험 학교 (링크 있음, 25인승·45인승 버스 2대)
  const { id: sid, name, code } = SEED_SCHOOL;
  const adminUid = await account(SEED_ADMIN.email, SEED_ADMIN.password, SEED_ADMIN.name, true);
  await put(`schools/${sid}`, { name, status: 'active', adminUid, adminEmail: SEED_ADMIN.email, linkCode: code, createdAt: NOW });
  await put(`schoolPublic/${sid}`, { name, open: true });
  await put(`links/${code}`, { schoolId: sid, createdAt: NOW });
  await put(`schools/${sid}/members/${adminUid}`, { name: SEED_ADMIN.name, positionId: 'officer', role: 'admin', uid: adminUid, status: 'active', createdAt: NOW, consentAt: NOW });
  await put(`users/${adminUid}`, { kind: 'officer', name: SEED_ADMIN.name, email: SEED_ADMIN.email, schoolId: sid, memberId: adminUid, createdAt: NOW });

  await put(`schools/${sid}/buses/seed-bus`, {
    plate: '경남70자1234', model: '카운티', seats: 25, size: '중형', driverName: '정기사', driverPhone: '010-1234-5678',
    active: true, createdAt: NOW, updatedAt: NOW,
  });
  await put(`schools/${sid}/buses/seed-bus-2`, {
    plate: '경남70자5678', model: '유니버스', seats: 45, size: '대형', driverName: '한기사', driverPhone: '010-2222-3333',
    active: true, createdAt: NOW, updatedAt: NOW,
  });

  for (const [i, st] of SEED_STAFF.entries()) {
    const enc = encodeLoginId(st.loginId);
    const uid = await account(staffEmail(enc, 0, code), STAFF_PASSWORD, st.name, false);
    const mid = `seed-${i + 1}`;
    await put(`schools/${sid}/members/${mid}`, {
      name: st.name, positionId: st.positionId, loginId: st.loginId, loginEnc: enc, role: st.role, uid, status: 'active', createdAt: NOW, consentAt: NOW,
    });
    await put(`schools/${sid}/logins/${enc}`, { memberId: mid, gen: 0 });
    await put(`users/${uid}`, { kind: 'staff', schoolId: sid, memberId: mid, createdAt: NOW });
  }
}
