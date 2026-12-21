// 3단계 보안 규칙 테스트: 버스, 학교 정보, 직원 관리(부관리자 권한 범위)
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { encodeLoginId, staffEmail } from '../../assets/js/data/staff-id.js';

let env;
const CODE = 'K7MX3Q';
const CODE2 = 'P4QR7T';

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-hadong-bus',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(async () => { await env?.cleanup(); });

// 학교 S1: 학교관리자 admin-1, 부관리자 sub(u-s), 부관리자 sub2(u-s2), 교직원 kim(u-1)
// 학교 S2: 학교관리자 admin-2
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'config/superAdmins'), { uids: ['super-1'] });
    for (const [sid, admin, code] of [['S1', 'admin-1', CODE], ['S2', 'admin-2', CODE2]]) {
      await setDoc(doc(db, `schools/${sid}`), { name: `${sid}학교`, status: 'active', adminUid: admin, linkCode: code });
      await setDoc(doc(db, `schoolPublic/${sid}`), { name: `${sid}학교`, open: true });
      await setDoc(doc(db, `schools/${sid}/members/${admin}`), { name: '주무관', positionId: 'officer', role: 'admin', uid: admin, status: 'active' });
      await setDoc(doc(db, `users/${admin}`), { kind: 'officer', name: '주무관', email: `${admin}@test.kr`, schoolId: sid, memberId: admin });
    }
    const staff = [['u-s', 'm-s', 'sub', 'subadmin'], ['u-s2', 'm-s2', 'sub2', 'subadmin'], ['u-1', 'm-1', 'kim', 'member']];
    for (const [uid, mid, loginId, role] of staff) {
      const enc = encodeLoginId(loginId);
      await setDoc(doc(db, `schools/S1/members/${mid}`), { name: loginId, positionId: 'teacher-e', loginId, loginEnc: enc, role, uid, status: 'active' });
      await setDoc(doc(db, `schools/S1/logins/${enc}`), { memberId: mid, gen: 0 });
      await setDoc(doc(db, `users/${uid}`), { kind: 'staff', schoolId: 'S1', memberId: mid });
    }
    await setDoc(doc(db, 'schools/S1/buses/b-1'), bus({ createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
  });
});

const officer = (uid) => env.authenticatedContext(uid, { email: `${uid}@test.kr`, email_verified: true }).firestore();
const staff = (uid, loginId) =>
  env.authenticatedContext(uid, { email: staffEmail(encodeLoginId(loginId), 0, CODE) }).firestore();
const admin = () => officer('admin-1');
const sub = () => staff('u-s', 'sub');
const kim = () => staff('u-1', 'kim');

function bus(over = {}) {
  return {
    plate: '경남70자1234', model: '카운티', seats: 25, size: '중형',
    driverName: '김기사', driverPhone: '010-1234-5678', active: true,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over,
  };
}
const edit = (over = {}) => ({ ...over, updatedAt: serverTimestamp() });

describe('버스', () => {
  test('학교관리자와 부관리자는 버스를 등록하고 고칠 수 있다', async () => {
    await assertSucceeds(setDoc(doc(admin(), 'schools/S1/buses/b-2'), bus()));
    await assertSucceeds(setDoc(doc(sub(), 'schools/S1/buses/b-3'), bus({ seats: 45, size: '대형' })));
    await assertSucceeds(updateDoc(doc(sub(), 'schools/S1/buses/b-1'), edit({ driverName: '이기사', active: false })));
  });

  test('교직원은 버스 목록을 볼 수 있지만 등록·수정은 못 한다', async () => {
    await assertSucceeds(getDocs(collection(kim(), 'schools/S1/buses')));
    await assertFails(setDoc(doc(kim(), 'schools/S1/buses/b-2'), bus()));
    await assertFails(updateDoc(doc(kim(), 'schools/S1/buses/b-1'), edit({ seats: 12 })));
  });

  test('다른 학교 관리자와 로그인하지 않은 사람은 버스를 볼 수도 고칠 수도 없다', async () => {
    await assertFails(getDocs(collection(officer('admin-2'), 'schools/S1/buses')));
    await assertFails(setDoc(doc(officer('admin-2'), 'schools/S1/buses/b-2'), bus()));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'schools/S1/buses/b-1')));
  });

  test('형식이 틀린 버스 정보는 저장되지 않는다', async () => {
    const db = admin();
    await assertFails(setDoc(doc(db, 'schools/S1/buses/x1'), bus({ seats: 0 })));
    await assertFails(setDoc(doc(db, 'schools/S1/buses/x2'), bus({ seats: '25' })));
    await assertFails(setDoc(doc(db, 'schools/S1/buses/x3'), bus({ size: '초대형' })));
    await assertFails(setDoc(doc(db, 'schools/S1/buses/x4'), bus({ driverPhone: '전화없음' })));
    await assertFails(setDoc(doc(db, 'schools/S1/buses/x5'), bus({ plate: '' })));
    await assertFails(setDoc(doc(db, 'schools/S1/buses/x6'), bus({ memo: '다른 칸' })));
  });

  test('버스는 지울 수 없고(사용 안 함으로 바꿈), 등록일은 바꿀 수 없다', async () => {
    await assertFails(deleteDoc(doc(admin(), 'schools/S1/buses/b-1')));
    await assertFails(updateDoc(doc(admin(), 'schools/S1/buses/b-1'), edit({ createdAt: Timestamp.fromMillis(0) })));
  });
});

describe('학교 정보', () => {
  test('관리자·부관리자는 대표 전화와 기본 출발지를 고칠 수 있다', async () => {
    await assertSucceeds(updateDoc(doc(admin(), 'schools/S1'), { phone: '055-883-1234', origin: '횡천초등학교 정문', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(sub(), 'schools/S1'), { origin: '후문 주차장', updatedAt: serverTimestamp() }));
  });

  test('교직원은 학교 정보를 고칠 수 없고, 관리자도 이름·링크·상태는 못 바꾼다', async () => {
    await assertFails(updateDoc(doc(kim(), 'schools/S1'), { phone: '055-000-0000', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { name: '다른학교', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { status: 'closed', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { phone: '전화번호', updatedAt: serverTimestamp() }));
  });
});

describe('직원 관리 권한 범위', () => {
  test('부관리자는 일반 교직원만 삭제할 수 있다', async () => {
    await assertSucceeds(updateDoc(doc(sub(), 'schools/S1/members/m-1'), { status: 'removed' }));
    await assertFails(updateDoc(doc(sub(), 'schools/S1/members/m-s2'), { status: 'removed' }));
    await assertFails(updateDoc(doc(sub(), 'schools/S1/members/admin-1'), { status: 'removed' }));
  });

  test('학교관리자는 부관리자도 삭제할 수 있지만 자기 자신은 못 지운다', async () => {
    await assertSucceeds(updateDoc(doc(admin(), 'schools/S1/members/m-s2'), { status: 'removed' }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1/members/admin-1'), { status: 'removed' }));
  });

  test('다른 학교 관리자는 우리 학교 직원을 보거나 지울 수 없다', async () => {
    await assertFails(getDocs(collection(officer('admin-2'), 'schools/S1/members')));
    await assertFails(updateDoc(doc(officer('admin-2'), 'schools/S1/members/m-1'), { status: 'removed' }));
  });

  test('부관리자는 일반 교직원에게만 초기화 코드를 발급할 수 있다', async () => {
    const code = (by) => ({ code: '482913', expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600_000), by });
    await assertSucceeds(setDoc(doc(sub(), 'schools/S1/resets/m-1'), code('u-s')));
    await assertFails(setDoc(doc(sub(), 'schools/S1/resets/m-s2'), code('u-s')));
    await assertFails(setDoc(doc(sub(), 'schools/S1/resets/admin-1'), code('u-s')));
    await assertSucceeds(setDoc(doc(admin(), 'schools/S1/resets/m-s2'), code('admin-1')));
  });

  test('삭제된 직원에게는 초기화 코드를 발급할 수 없다', async () => {
    const code = { code: '482913', expiresAt: Timestamp.fromMillis(Date.now() + 24 * 3600_000), by: 'admin-1' };
    await updateDoc(doc(admin(), 'schools/S1/members/m-1'), { status: 'removed' });
    await assertFails(setDoc(doc(admin(), 'schools/S1/resets/m-1'), code));
  });

  test('부관리자 해제는 학교관리자만, 삭제된 직원은 지정할 수 없다', async () => {
    await assertFails(updateDoc(doc(sub(), 'schools/S1/members/m-s2'), { role: 'member' }));
    await assertSucceeds(updateDoc(doc(admin(), 'schools/S1/members/m-s2'), { role: 'member' }));
    await updateDoc(doc(admin(), 'schools/S1/members/m-1'), { status: 'removed' });
    await assertFails(updateDoc(doc(admin(), 'schools/S1/members/m-1'), { role: 'subadmin' }));
  });
});
