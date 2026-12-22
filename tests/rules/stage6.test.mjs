// 6단계 보안 규칙 테스트: 활동 기록, 학교관리자 권한 인계, 학사일정
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, writeBatch, serverTimestamp, deleteField, arrayUnion,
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

const seedAs = (fn) => env.withSecurityRulesDisabled(async (ctx) => fn(ctx.firestore()));

beforeEach(async () => {
  await env.clearFirestore();
  await seedAs(async (db) => {
    await setDoc(doc(db, 'schools/S1'), { name: 'S1학교', status: 'active', linkCode: CODE, adminUid: 'admin-1', adminEmail: 'admin-1@test.kr' });
    await setDoc(doc(db, 'schools/S1/members/admin-1'), { name: '주무관', positionId: 'officer', role: 'admin', uid: 'admin-1', status: 'active' });
    await setDoc(doc(db, 'users/admin-1'), { kind: 'officer', name: '주무관', email: 'admin-1@test.kr', schoolId: 'S1', memberId: 'admin-1' });
    for (const [uid, mid, loginId, name, role] of [['u-1', 'm-1', 'kim', '김교사', 'member'], ['u-2', 'm-2', 'lee', '이교사', 'member'], ['u-3', 'm-3', 'park', '박교사', 'subadmin']]) {
      await setDoc(doc(db, `schools/S1/members/${mid}`), { name, positionId: 'teacher-e', loginId, loginEnc: encodeLoginId(loginId), role, uid, status: 'active' });
      await setDoc(doc(db, `schools/S1/logins/${encodeLoginId(loginId)}`), { memberId: mid, gen: 0 });
      await setDoc(doc(db, `users/${uid}`), { kind: 'staff', schoolId: 'S1', memberId: mid });
    }
  });
});

const officer = (uid) => env.authenticatedContext(uid, { email: `${uid}@test.kr`, email_verified: true }).firestore();
const staff = (uid, loginId) => env.authenticatedContext(uid, { email: staffEmail(encodeLoginId(loginId), 0, CODE) }).firestore();
const kim = () => staff('u-1', 'kim');
const lee = () => staff('u-2', 'lee');
const park = () => staff('u-3', 'park');
const admin = () => officer('admin-1');

const log = (uid, name, extra = {}) => ({ at: serverTimestamp(), uid, name, act: 'booking.create', target: '12/23 체험학습', detail: '', ...extra });

describe('활동 기록', () => {
  test('직원은 자기 이름으로 기록을 더할 수 있다', async () => {
    await assertSucceeds(addDoc(collection(kim(), 'schools/S1/logs'), log('u-1', '김교사')));
  });

  test('남의 이름·계정, 정해지지 않은 종류, 지난 시각으로는 쓸 수 없다', async () => {
    await assertFails(addDoc(collection(kim(), 'schools/S1/logs'), log('u-1', '이교사')));
    await assertFails(addDoc(collection(kim(), 'schools/S1/logs'), log('u-2', '이교사')));
    await assertFails(addDoc(collection(kim(), 'schools/S1/logs'), log('u-1', '김교사', { act: 'hack.it' })));
    await assertFails(addDoc(collection(kim(), 'schools/S1/logs'), log('u-1', '김교사', { at: new Date(2026, 0, 1) })));
    await assertFails(addDoc(collection(kim(), 'schools/S1/logs'), log('u-1', '김교사', { extra: 1 })));
  });

  test('다른 학교에는 쓸 수 없다', async () => {
    await assertFails(addDoc(collection(kim(), 'schools/S2/logs'), log('u-1', '김교사')));
  });

  test('기록은 고치거나 지울 수 없다 (관리자도)', async () => {
    await seedAs((db) => setDoc(doc(db, 'schools/S1/logs/l1'), { at: new Date(), uid: 'u-1', name: '김교사', act: 'booking.create', target: '', detail: '' }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1/logs/l1'), { detail: '고침' }));
    await assertFails(deleteDoc(doc(admin(), 'schools/S1/logs/l1')));
  });

  test('관리자·부관리자만 읽는다', async () => {
    await assertSucceeds(getDocs(collection(admin(), 'schools/S1/logs')));
    await assertSucceeds(getDocs(collection(park(), 'schools/S1/logs')));
    await assertFails(getDocs(collection(kim(), 'schools/S1/logs')));
  });
});

// ── 권한 인계 ────────────────────────────────────
const req = (extra = {}) => ({ to: 'm-1', toName: '김교사', from: 'admin-1', fromName: '주무관', stay: false, at: serverTimestamp(), ...extra });

async function seedHandover(extra = {}) {
  await seedAs((db) => updateDoc(doc(db, 'schools/S1'), {
    handover: { to: 'm-1', toName: '김교사', from: 'admin-1', fromName: '주무관', stay: false, at: new Date(), ...extra },
  }));
}

const last = (result, extra = {}) => ({ result, from: 'admin-1', fromName: '주무관', to: 'm-1', toName: '김교사', at: serverTimestamp(), ...extra });

// 김교사가 수락하는 일괄 쓰기 (앱과 같은 방식)
async function accept(db, { stay = false, from = 'admin-1', fromName = '주무관', me = 'm-1', skipOld = false, skipMe = false } = {}) {
  const b = writeBatch(db);
  if (!skipMe) b.update(doc(db, `schools/S1/members/${me}`), { role: 'admin' });
  if (!skipOld) {
    if (stay) b.update(doc(db, `schools/S1/members/${from}`), { role: 'member' });
    else b.update(doc(db, `schools/S1/members/${from}`), { status: 'removed', leftBy: 'handover' });
  }
  b.update(doc(db, 'schools/S1'), {
    adminUid: me === 'm-1' ? 'u-1' : 'u-2', adminEmail: '', handover: deleteField(), handoverLast: last('accepted', { from, fromName }),
  });
  return b.commit();
}

describe('권한 인계', () => {
  test('학교관리자는 직원에게 인계를 요청하고 취소할 수 있다', async () => {
    await assertSucceeds(updateDoc(doc(admin(), 'schools/S1'), { handover: req() }));
    await assertSucceeds(updateDoc(doc(admin(), 'schools/S1'), { handover: deleteField() }));
  });

  test('부관리자는 요청할 수 없고, 나 자신·이름이 틀린 요청·지난 시각은 안 된다', async () => {
    await assertFails(updateDoc(doc(park(), 'schools/S1'), { handover: req({ from: 'm-3', fromName: '박교사' }) }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { handover: req({ to: 'admin-1', toName: '주무관' }) }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { handover: req({ toName: '박교사' }) }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { handover: req({ at: new Date() }) }));
    await assertFails(updateDoc(doc(admin(), 'schools/S1'), { handover: req({ to: 'm-9' }) }));
  });

  test('후임자가 수락하면 관리자가 되고 기존 관리자는 학교에서 빠진다', async () => {
    await seedHandover();
    await assertSucceeds(accept(kim()));
    let s;
    await seedAs(async (db) => {
      s = {
        me: (await getDoc(doc(db, 'schools/S1/members/m-1'))).data(),
        old: (await getDoc(doc(db, 'schools/S1/members/admin-1'))).data(),
        school: (await getDoc(doc(db, 'schools/S1'))).data(),
      };
    });
    if (s.me.role !== 'admin' || s.old.status !== 'removed' || s.school.adminUid !== 'u-1' || s.school.handover) throw new Error('결과가 다름');
    // 빠진 관리자는 자기 직원 문서만 읽을 수 있다 (안내용)
    await assertSucceeds(getDoc(doc(admin(), 'schools/S1/members/admin-1')));
    await assertFails(getDoc(doc(admin(), 'schools/S1')));
    // 새 관리자는 바로 관리자 일을 할 수 있다
    await assertSucceeds(updateDoc(doc(kim(), 'schools/S1/members/m-2'), { role: 'subadmin' }));
  });

  test('남기기로 했으면 기존 관리자는 일반 교직원이 된다', async () => {
    await seedHandover({ stay: true });
    await assertFails(accept(kim(), { stay: false }));
    await assertSucceeds(accept(kim(), { stay: true }));
  });

  test('요청받지 않은 직원은 수락할 수 없다', async () => {
    await seedHandover();
    await assertFails(accept(lee(), { me: 'm-2' }));
  });

  test('두 사람의 등급을 함께 바꾸지 않으면 수락할 수 없다', async () => {
    await seedHandover();
    await assertFails(accept(kim(), { skipOld: true }));
    await assertFails(accept(kim(), { skipMe: true }));
  });

  test('요청 없이 스스로 관리자가 될 수 없다', async () => {
    await assertFails(updateDoc(doc(kim(), 'schools/S1/members/m-1'), { role: 'admin' }));
    await assertFails(accept(kim()));
  });

  test('7일이 지난 요청은 수락할 수 없다', async () => {
    await seedHandover({ at: new Date(Date.now() - 8 * 86400_000) });
    await assertFails(accept(kim()));
  });

  test('후임자는 거절할 수 있고, 결과가 남는다', async () => {
    await seedHandover();
    await assertFails(updateDoc(doc(lee(), 'schools/S1'), { handover: deleteField(), handoverLast: last('rejected') }));
    await assertSucceeds(updateDoc(doc(kim(), 'schools/S1'), { handover: deleteField(), handoverLast: last('rejected') }));
  });

  test('아이디로 들어오던 관리자도 인계하고 빠질 수 있고, 아이디는 그대로 남아 안내를 볼 수 있다', async () => {
    const enc = encodeLoginId('park');
    await seedAs(async (db) => {
      await updateDoc(doc(db, 'schools/S1/members/m-3'), { role: 'admin' });
      await updateDoc(doc(db, 'schools/S1/members/admin-1'), { role: 'member' });
      await updateDoc(doc(db, 'schools/S1'), {
        handover: { to: 'm-1', toName: '김교사', from: 'm-3', fromName: '박교사', stay: false, at: new Date() },
      });
    });
    await assertSucceeds(accept(kim(), { from: 'm-3', fromName: '박교사' }));
    await assertFails(updateDoc(doc(kim(), `schools/S1/logins/${enc}`), { memberId: 'm-1' }));
    await assertSucceeds(getDoc(doc(park(), 'schools/S1/members/m-3')));
  });
});

describe('학사일정', () => {
  const YM = '2027-03';
  test('관리자·부관리자는 직접 넣은 일정과 숨김을 달력 요약에 쓸 수 있다', async () => {
    await assertSucceeds(setDoc(doc(admin(), `schools/S1/calendar/${YM}`),
      { ev: { e1: { from: '2027-03-02', to: '2027-03-02', name: '입학식', kind: '행사' } }, at: serverTimestamp() }, { merge: true }));
    await assertSucceeds(setDoc(doc(park(), `schools/S1/calendar/${YM}`),
      { hx: { '03': arrayUnion('개학식') }, at: serverTimestamp() }, { merge: true }));
  });

  test('일반 교직원은 학사일정을 바꿀 수 없다', async () => {
    await assertFails(setDoc(doc(kim(), `schools/S1/calendar/${YM}`),
      { ev: { e1: { from: '2027-03-02', to: '2027-03-02', name: '입학식', kind: '행사' } }, at: serverTimestamp() }, { merge: true }));
  });
});
