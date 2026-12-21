// 2단계 보안 규칙 테스트: 주무관·개설 신청·승인·공유 링크·교직원 아이디·비밀번호 초기화
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { encodeLoginId, staffEmail } from '../../assets/js/data/staff-id.js';

let env;
const CODE = 'K7MX3Q';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-hadong-bus',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => { await env?.cleanup(); });

// 공통 준비: 운영 중인 학교 S1(링크 있음), S2(링크 아직 없음)
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'config/superAdmins'), { uids: ['super-1'] });
    for (const [sid, admin, code] of [['S1', 'admin-1', CODE], ['S2', 'admin-2', null]]) {
      await setDoc(doc(db, `schools/${sid}`), { name: `${sid}학교`, status: 'active', adminUid: admin, linkCode: code });
      await setDoc(doc(db, `schoolPublic/${sid}`), { name: `${sid}학교`, open: true });
      await setDoc(doc(db, `schools/${sid}/members/${admin}`), { name: '주무관', positionId: '주무관', role: 'admin', uid: admin, status: 'active' });
      await setDoc(doc(db, `users/${admin}`), { kind: 'officer', name: '주무관', email: `${admin}@test.kr`, schoolId: sid, memberId: admin });
    }
    await setDoc(doc(db, `links/${CODE}`), { schoolId: 'S1' });
  });
});

const officer = (uid, verified = true) =>
  env.authenticatedContext(uid, { email: `${uid}@test.kr`, email_verified: verified }).firestore();
const staffCtx = (uid, enc, gen = 0, code = CODE) =>
  env.authenticatedContext(uid, { email: staffEmail(enc, gen, code), email_verified: false }).firestore();

// 교직원 등록 일괄 쓰기
function signupBatch(db, { uid, mid, loginId, sid = 'S1', role = 'member', gen = 0, reuse = false }) {
  const enc = encodeLoginId(loginId);
  const b = writeBatch(db);
  b.set(doc(db, `schools/${sid}/members/${mid}`), {
    name: '홍길동', positionId: '교사(초등)', loginId, loginEnc: enc, role, uid, status: 'active',
    createdAt: serverTimestamp(), consentAt: serverTimestamp(),
  });
  if (reuse) b.update(doc(db, `schools/${sid}/logins/${enc}`), { memberId: mid, gen });
  else b.set(doc(db, `schools/${sid}/logins/${enc}`), { memberId: mid, gen });
  b.set(doc(db, `users/${uid}`), { kind: 'staff', schoolId: sid, memberId: mid, createdAt: serverTimestamp() });
  return b;
}

async function seedStaff(uid, mid, loginId, role = 'member') {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const enc = encodeLoginId(loginId);
    await setDoc(doc(db, `schools/S1/members/${mid}`), { name: '교직원', positionId: '교사(초등)', loginId, loginEnc: enc, role, uid, status: 'active' });
    await setDoc(doc(db, `schools/S1/logins/${enc}`), { memberId: mid, gen: 0 });
    await setDoc(doc(db, `users/${uid}`), { kind: 'staff', schoolId: 'S1', memberId: mid });
  });
}

describe('주무관 계정과 개설 신청', () => {
  test('확인된 이메일의 주무관은 자기 계정 정보를 만들 수 있다', async () => {
    await assertSucceeds(setDoc(doc(officer('o-1'), 'users/o-1'), {
      kind: 'officer', name: '김주무', email: 'o-1@test.kr', createdAt: serverTimestamp(),
    }));
  });

  test('이메일 확인 전에는 주무관 계정 정보를 만들 수 없다', async () => {
    await assertFails(setDoc(doc(officer('o-1', false), 'users/o-1'), {
      kind: 'officer', name: '김주무', email: 'o-1@test.kr', createdAt: serverTimestamp(),
    }));
  });

  test('남의 계정 정보나 학교 소속을 스스로 넣을 수 없다', async () => {
    const db = officer('o-1');
    await assertFails(setDoc(doc(db, 'users/o-2'), { kind: 'officer', name: 'x', email: 'o-1@test.kr', createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'users/o-1'), { kind: 'officer', name: 'x', email: 'o-1@test.kr', schoolId: 'S1', createdAt: serverTimestamp() }));
  });

  const app = (uid) => ({
    uid, email: `${uid}@test.kr`, schoolId: '9000003', schoolName: '테스트초등학교', name: '김주무', positionId: '주무관',
    status: 'pending', createdAt: serverTimestamp(), consentAt: serverTimestamp(),
  });

  test('주무관은 아직 열리지 않은 학교의 개설을 신청할 수 있다', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/o-1'), { kind: 'officer', name: '김주무', email: 'o-1@test.kr' }));
    const db = officer('o-1');
    await assertSucceeds(setDoc(doc(db, 'applications/9000003'), app('o-1')));
    await assertSucceeds(getDoc(doc(db, 'applications/9000003')));
  });

  test('이미 운영 중인 학교나 남의 이름으로는 개설 신청할 수 없다', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/o-1'), { kind: 'officer', name: '김주무', email: 'o-1@test.kr' }));
    const db = officer('o-1');
    await assertFails(setDoc(doc(db, 'applications/S1'), { ...app('o-1'), schoolId: 'S1' }));
    await assertFails(setDoc(doc(db, 'applications/9000003'), { ...app('o-2') }));
  });

  test('교직원 아이디 계정은 개설 신청할 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    const db = staffCtx('u-1', 'kimhd');
    await assertFails(setDoc(doc(db, 'applications/9000003'), { ...app('u-1'), email: staffEmail('kimhd', 0, CODE) }));
  });

  test('최고관리자만 개설을 승인(학교 생성)할 수 있다', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/o-1'), { kind: 'officer', name: '김주무', email: 'o-1@test.kr' });
      await setDoc(doc(ctx.firestore(), 'applications/9000003'), app('o-1'));
    });
    const approve = (db) => {
      const b = writeBatch(db);
      b.set(doc(db, 'schools/9000003'), { name: '테스트초등학교', status: 'active', adminUid: 'o-1', linkCode: null });
      b.set(doc(db, 'schoolPublic/9000003'), { name: '테스트초등학교', open: true });
      b.set(doc(db, 'schools/9000003/members/o-1'), { name: '김주무', positionId: '주무관', role: 'admin', uid: 'o-1', status: 'active' });
      b.update(doc(db, 'users/o-1'), { schoolId: '9000003', memberId: 'o-1' });
      b.delete(doc(db, 'applications/9000003'));
      return b.commit();
    };
    await assertFails(approve(officer('o-1')));
    await assertSucceeds(approve(officer('super-1')));
  });
});

describe('공유 링크', () => {
  const makeLink = (db, sid, code) => {
    const b = writeBatch(db);
    b.set(doc(db, `links/${code}`), { schoolId: sid, createdAt: serverTimestamp() });
    b.update(doc(db, `schools/${sid}`), { linkCode: code });
    return b.commit();
  };

  test('학교관리자는 링크를 한 번 만들 수 있다', async () => {
    await assertSucceeds(makeLink(officer('admin-2'), 'S2', 'ABCD23'));
  });

  test('링크는 다시 만들거나 바꾸거나 지울 수 없다', async () => {
    const db = officer('admin-1');
    await assertFails(makeLink(db, 'S1', 'ABCD23'));
    await assertFails(setDoc(doc(db, `links/${CODE}`), { schoolId: 'S2' }));
    await assertFails(deleteDoc(doc(db, `links/${CODE}`)));
  });

  test('다른 학교 관리자나 형식이 틀린 코드로는 만들 수 없다', async () => {
    await assertFails(makeLink(officer('admin-1'), 'S2', 'ABCD23'));
    await assertFails(makeLink(officer('admin-2'), 'S2', 'ABCD0O')); // 0, O 는 쓰지 않음
  });

  test('로그인 전에도 링크와 학교 이름은 볼 수 있지만, 학교 정보와 링크 목록은 볼 수 없다', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(db, `links/${CODE}`)));
    await assertSucceeds(getDoc(doc(db, 'schoolPublic/S1')));
    await assertFails(getDocs(collection(db, 'links')));
    await assertFails(getDoc(doc(db, 'schools/S1')));
  });

  test('[새 직원 받기]는 학교관리자만 바꿀 수 있다', async () => {
    await seedStaff('u-9', 'm-9', 'sub', 'subadmin');
    await assertSucceeds(updateDoc(doc(officer('admin-1'), 'schoolPublic/S1'), { open: false }));
    await assertFails(updateDoc(doc(staffCtx('u-9', 'sub'), 'schoolPublic/S1'), { open: true }));
    await assertFails(updateDoc(doc(officer('admin-2'), 'schoolPublic/S1'), { open: true }));
    await assertFails(updateDoc(doc(officer('admin-1'), 'schoolPublic/S1'), { name: '바꾼이름' }));
  });
});

describe('교직원 아이디 등록', () => {
  test('링크 코드와 맞는 내부 주소로 로그인한 사람은 스스로 등록할 수 있다', async () => {
    await assertSucceeds(signupBatch(staffCtx('u-1', 'kimhd'), { uid: 'u-1', mid: 'm-1', loginId: 'kimhd' }).commit());
  });

  test('한글 아이디도 등록할 수 있다', async () => {
    const enc = encodeLoginId('김하동');
    await assertSucceeds(signupBatch(staffCtx('u-2', enc), { uid: 'u-2', mid: 'm-2', loginId: '김하동' }).commit());
  });

  test('내부 주소가 다르면(다른 학교 코드·다른 아이디) 등록할 수 없다', async () => {
    await assertFails(signupBatch(staffCtx('u-1', 'kimhd', 0, 'ZZZZZZ'), { uid: 'u-1', mid: 'm-1', loginId: 'kimhd' }).commit());
    await assertFails(signupBatch(staffCtx('u-1', 'other'), { uid: 'u-1', mid: 'm-1', loginId: 'kimhd' }).commit());
  });

  test('이미 쓰는 아이디는 등록할 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    await assertFails(signupBatch(staffCtx('u-2', 'kimhd'), { uid: 'u-2', mid: 'm-2', loginId: 'kimhd' }).commit());
  });

  test('스스로 관리자 등급으로 등록할 수 없다', async () => {
    await assertFails(signupBatch(staffCtx('u-1', 'kimhd'), { uid: 'u-1', mid: 'm-1', loginId: 'kimhd', role: 'admin' }).commit());
  });

  test('[새 직원 받기]가 꺼져 있으면 등록할 수 없다', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'schoolPublic/S1'), { open: false }));
    await assertFails(signupBatch(staffCtx('u-1', 'kimhd'), { uid: 'u-1', mid: 'm-1', loginId: 'kimhd' }).commit());
  });

  test('링크를 아직 만들지 않은 학교에는 등록할 수 없다', async () => {
    await assertFails(signupBatch(staffCtx('u-1', 'kimhd', 0, 'null'), { uid: 'u-1', mid: 'm-1', loginId: 'kimhd', sid: 'S2' }).commit());
  });
});

describe('교직원 이용 권한', () => {
  test('교직원은 자기 학교와 자기 정보만 읽고, 직원 목록·다른 학교는 볼 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    const db = staffCtx('u-1', 'kimhd');
    await assertSucceeds(getDoc(doc(db, 'schools/S1')));
    await assertSucceeds(getDoc(doc(db, 'schools/S1/members/m-1')));
    await assertFails(getDoc(doc(db, 'schools/S1/members/admin-1')));
    await assertFails(getDocs(collection(db, 'schools/S1/members')));
    await assertFails(getDoc(doc(db, 'schools/S2')));
  });

  test('교직원은 자기 성명·직위만 고칠 수 있고 등급은 못 바꾼다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    const db = staffCtx('u-1', 'kimhd');
    await assertSucceeds(updateDoc(doc(db, 'schools/S1/members/m-1'), { name: '홍길순', positionId: '교감' }));
    await assertFails(updateDoc(doc(db, 'schools/S1/members/m-1'), { role: 'subadmin' }));
  });

  test('학교관리자만 부관리자를 지정하고, 부관리자는 직원 목록을 볼 수 있다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    await seedStaff('u-2', 'm-2', 'lee');
    await assertFails(updateDoc(doc(staffCtx('u-2', 'lee'), 'schools/S1/members/m-1'), { role: 'subadmin' }));
    await assertSucceeds(updateDoc(doc(officer('admin-1'), 'schools/S1/members/m-1'), { role: 'subadmin' }));
    const sub = staffCtx('u-1', 'kimhd');
    await assertSucceeds(getDocs(collection(sub, 'schools/S1/members')));
    await assertFails(updateDoc(doc(sub, 'schools/S1/members/m-2'), { role: 'subadmin' }));
    await assertFails(updateDoc(doc(sub, 'schools/S1/members/admin-1'), { status: 'removed' }));
  });

  test('삭제된 직원은 더 이상 학교 정보를 볼 수 없고, 그 아이디는 새 직원이 다시 쓸 수 있다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    const admin = officer('admin-1');
    const b = writeBatch(admin);
    b.update(doc(admin, 'schools/S1/members/m-1'), { status: 'removed' });
    b.update(doc(admin, 'schools/S1/logins/kimhd'), { memberId: null });
    await assertSucceeds(b.commit());
    await assertFails(getDoc(doc(staffCtx('u-1', 'kimhd'), 'schools/S1')));
    await assertSucceeds(signupBatch(staffCtx('u-3', 'kimhd', 1), { uid: 'u-3', mid: 'm-3', loginId: 'kimhd', gen: 1, reuse: true }).commit());
  });
});

describe('비밀번호 초기화 코드', () => {
  const issue = (db, code = '482913', hours = 24) => setDoc(doc(db, 'schools/S1/resets/m-1'), {
    code, expiresAt: Timestamp.fromMillis(Date.now() + hours * 3600_000), by: 'admin-1',
  });

  function resetBatch(db, uid, code) {
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1/logins/kimhd'), { gen: 1 });
    b.update(doc(db, 'schools/S1/members/m-1'), { uid, lastReset: code });
    b.set(doc(db, `users/${uid}`), { kind: 'staff', schoolId: 'S1', memberId: 'm-1', createdAt: serverTimestamp() });
    b.delete(doc(db, 'schools/S1/resets/m-1'));
    return b.commit();
  }

  test('관리자는 초기화 코드를 만들 수 있지만 아무도 다시 읽을 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    const admin = officer('admin-1');
    await assertSucceeds(issue(admin));
    await assertFails(getDoc(doc(admin, 'schools/S1/resets/m-1')));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'schools/S1/resets/m-1')));
  });

  test('일반 교직원은 초기화 코드를 만들 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    await seedStaff('u-2', 'm-2', 'lee');
    await assertFails(issue(staffCtx('u-2', 'lee')));
  });

  test('맞는 코드로 새 비밀번호 계정에 다시 연결할 수 있다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    await issue(officer('admin-1'));
    await assertSucceeds(resetBatch(staffCtx('u-new', 'kimhd', 1), 'u-new', '482913'));
    await assertSucceeds(getDoc(doc(staffCtx('u-new', 'kimhd', 1), 'schools/S1')));
    await assertFails(getDoc(doc(staffCtx('u-1', 'kimhd'), 'schools/S1'))); // 예전 계정은 끊김
  });

  test('틀린 코드, 만료된 코드, 코드 없이는 초기화할 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    await assertFails(resetBatch(staffCtx('u-new', 'kimhd', 1), 'u-new', '482913')); // 발급 전
    await issue(officer('admin-1'));
    await assertFails(resetBatch(staffCtx('u-new', 'kimhd', 1), 'u-new', '111111'));
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'schools/S1/resets/m-1'), {
      code: '482913', expiresAt: Timestamp.fromMillis(Date.now() - 1000), by: 'admin-1',
    }));
    await assertFails(resetBatch(staffCtx('u-new', 'kimhd', 1), 'u-new', '482913'));
  });

  test('관리자는 만료 기한을 하루 넘게 잡을 수 없다', async () => {
    await seedStaff('u-1', 'm-1', 'kimhd');
    await assertFails(issue(officer('admin-1'), '482913', 72));
  });
});
