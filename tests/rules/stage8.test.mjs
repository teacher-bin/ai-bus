// 8단계 보안 규칙 테스트: 알림, 초기화 뒤에도 내 신청
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, addDoc, collection, collectionGroup, getDocs, query, orderBy, limit,
  writeBatch, serverTimestamp, Timestamp, where, deleteDoc,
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

function kstDate(offsetDays) {
  return new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);
}
const D = kstDate(7);
const YM = D.slice(0, 7);
const BASE = {
  date: D, start: '09:00', end: '12:00', area: '관내', seats: 25, count: 1, ownBus: true,
  destination: '하동 생태공원', purpose: '3학년 체험학습', note: '', leader: '김교사',
  staffCount: 2, studentCount: 20, total: 22,
  uid: 'u-1', memberId: 'm-1', applicantName: '김교사', positionId: 'teacher-e',
};
const entryOf = (b) => {
  const en = {
    d: b.date, s: b.start, e: b.end, area: b.area, seats: b.seats, n: b.count, own: b.ownBus,
    dest: b.destination, pur: b.purpose, who: b.applicantName, uid: b.uid, total: b.total, st: b.status,
  };
  if (b.busText) en.bus = b.busText;
  return en;
};

beforeEach(async () => {
  await env.clearFirestore();
  await seedAs(async (db) => {
    await setDoc(doc(db, 'config/superAdmins'), { uids: ['super-1'] });
    await setDoc(doc(db, 'users/super-1'), { kind: 'officer', name: '최고관리자', email: 'super-1@test.kr' });
    await setDoc(doc(db, 'schools/S1'), { name: 'S1학교', status: 'active', linkCode: CODE, adminUid: 'u-9', adminEmail: '' });
    await setDoc(doc(db, 'schoolPublic/S1'), { name: 'S1학교', open: true });
    await setDoc(doc(db, `links/${CODE}`), { schoolId: 'S1', createdAt: new Date() });
    for (const [uid, mid, loginId, name, role] of [['u-1', 'm-1', 'kim', '김교사', 'member'], ['u-3', 'm-3', 'park', '박교사', 'subadmin'], ['u-9', 'm-9', 'boss', '최주무관', 'admin']]) {
      await setDoc(doc(db, `schools/S1/members/${mid}`), { name, positionId: 'teacher-e', loginId, loginEnc: encodeLoginId(loginId), role, uid, status: 'active' });
      await setDoc(doc(db, `schools/S1/logins/${encodeLoginId(loginId)}`), { memberId: mid, gen: 0 });
      await setDoc(doc(db, `users/${uid}`), { kind: 'staff', schoolId: 'S1', memberId: mid });
    }
    await setDoc(doc(db, 'schools/S1/logs/l1'), { at: new Date(), uid: 'u-1', name: '김교사', act: 'booking.create', target: '', detail: '' });
  });
});

const officer = (uid) => env.authenticatedContext(uid, { email: `${uid}@test.kr`, email_verified: true }).firestore();
const staff = (uid, loginId, gen = 0) => env.authenticatedContext(uid, { email: staffEmail(encodeLoginId(loginId), gen, CODE) }).firestore();
const sup = () => officer('super-1');
const other = () => officer('other-1'); // 학교 없는 주무관
const kim = () => staff('u-1', 'kim');
const park = () => staff('u-3', 'park');
const boss = () => staff('u-9', 'boss');
const anon = () => env.unauthenticatedContext().firestore();

const note = (extra) => ({ to: 'managers', kind: 'booking.new', bid: 'bk-1', title: '', detail: '', by: 'u-1', byName: '김교사', at: serverTimestamp(), ...extra });
const log = (uid, name, act) => ({ at: serverTimestamp(), uid, name, act, target: '', detail: '' });

// 김교사가 새 신청을 내는 일괄 쓰기 (+ 관리자 알림)
function createBatch(db, extraNote = {}) {
  const bk = { ...BASE, status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  const b = writeBatch(db);
  b.set(doc(db, 'schools/S1/bookings/bk-1'), bk);
  b.set(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': { ...entryOf({ ...BASE, status: 'pending' }), mid: 'm-1' } }, last: 'bk-1', at: serverTimestamp() }, { merge: true });
  b.set(doc(collection(db, 'schools/S1/logs')), log('u-1', '김교사', 'booking.create'));
  b.set(doc(collection(db, 'schools/S1/notices')), note(extraNote));
  return b;
}

async function seedPending() {
  const bk = { ...BASE, status: 'pending', createdAt: new Date(), updatedAt: new Date() };
  await seedAs(async (db) => {
    await setDoc(doc(db, 'schools/S1/bookings/bk-1'), bk);
    await setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': entryOf(bk) }, last: 'bk-1', at: new Date() });
  });
  return bk;
}

// 승인하는 일괄 쓰기 (+ 신청자 알림)
function approveBatch(db, bk, by, name, extraNote = {}) {
  const next = { ...bk, status: 'approved', busText: '경남70자1234' };
  const b = writeBatch(db);
  b.update(doc(db, 'schools/S1/bookings/bk-1'), {
    status: 'approved', busIds: ['b-1'], busText: '경남70자1234', handledBy: by, handledAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  b.set(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': { ...entryOf(next), mid: 'm-1' } }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] });
  b.set(doc(collection(db, 'schools/S1/logs')), log(by, name, 'booking.approve'));
  b.set(doc(collection(db, 'schools/S1/notices')), note({ to: 'm-1', kind: 'booking.approve', by, byName: name, detail: '경남70자1234', ...extraNote }));
  return b;
}

describe('알림 남기기', () => {
  test('새 신청과 함께 관리자 알림을 남긴다', async () => {
    await assertSucceeds(createBatch(kim()).commit());
  });

  test('알림 이름이 내 이름이 아니거나, 정해진 종류가 아니면 거부', async () => {
    await assertFails(createBatch(kim(), { byName: '최주무관' }).commit());
    await assertFails(createBatch(kim(), { kind: 'booking.approve' }).commit());
    await assertFails(createBatch(kim(), { by: 'u-3' }).commit());
  });

  test('남의 신청으로 관리자 알림을 만들 수 없다', async () => {
    await seedPending();
    await assertFails(addDoc(collection(park(), 'schools/S1/notices'), note({ by: 'u-3', byName: '박교사' })));
  });

  test('관리자는 승인하면서 신청자에게 알림을 남긴다', async () => {
    const bk = await seedPending();
    await assertSucceeds(approveBatch(boss(), bk, 'u-9', '최주무관').commit());
  });

  test('신청자가 아닌 사람에게 보내거나, 교직원이 처리 알림을 만들면 거부', async () => {
    const bk = await seedPending();
    await assertFails(approveBatch(boss(), bk, 'u-9', '최주무관', { to: 'm-3' }).commit());
    await assertFails(addDoc(collection(kim(), 'schools/S1/notices'), note({ to: 'm-1', kind: 'booking.approve' })));
  });

  test('최고관리자가 대신 처리하면 이름은 "최고관리자"', async () => {
    const bk = await seedPending();
    await assertSucceeds(approveBatch(sup(), bk, 'super-1', '최고관리자').commit());
    const bk2 = await seedPending();
    await assertFails(approveBatch(sup(), bk2, 'super-1', '최주무관').commit());
  });

  test('알림은 고치거나 지울 수 없다', async () => {
    await seedAs((db) => setDoc(doc(db, 'schools/S1/notices/n1'), { ...note({}), at: new Date() }));
    await assertFails(updateDoc(doc(boss(), 'schools/S1/notices/n1'), { title: 'x' }));
    await assertFails(deleteDoc(doc(boss(), 'schools/S1/notices/n1')));
  });
});

describe('알림 읽기', () => {
  beforeEach(async () => {
    await seedAs(async (db) => {
      await setDoc(doc(db, 'schools/S1/notices/n1'), { ...note({}), at: new Date() });
      await setDoc(doc(db, 'schools/S1/notices/n2'), { ...note({ to: 'm-1', kind: 'booking.approve', by: 'u-9', byName: '최주무관' }), at: new Date() });
      await setDoc(doc(db, 'schools/S1/notices/n3'), { ...note({ to: 'm-3', kind: 'booking.reject', by: 'u-9', byName: '최주무관' }), at: new Date() });
    });
  });
  const mine = (db, to) => getDocs(query(collection(db, 'schools/S1/notices'), where('to', '==', to), orderBy('at', 'desc'), limit(30)));

  test('내 알림만 읽는다', async () => {
    await assertSucceeds(mine(kim(), 'm-1'));
    await assertFails(mine(kim(), 'm-3'));
    await assertFails(getDoc(doc(kim(), 'schools/S1/notices/n3')));
  });

  test('관리자 알림은 관리자·부관리자·최고관리자만', async () => {
    await assertFails(mine(kim(), 'managers'));
    await assertSucceeds(mine(park(), 'managers'));
    await assertSucceeds(mine(boss(), 'managers'));
    await assertSucceeds(mine(sup(), 'managers'));
    await assertFails(mine(other(), 'managers'));
  });

  test('알림함을 연 시각(seenAt)은 본인이 고친다', async () => {
    await assertSucceeds(updateDoc(doc(kim(), 'schools/S1/members/m-1'), { seenAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(kim(), 'schools/S1/members/m-3'), { seenAt: serverTimestamp() }));
  });
});

describe('새 직원 등록 알림', () => {
  function signup(db, { withNote = true, name = '정교사' } = {}) {
    const enc = encodeLoginId('jung');
    const b = writeBatch(db);
    b.set(doc(db, 'schools/S1/members/m-5'), {
      name: '정교사', positionId: 'teacher-e', loginId: 'jung', loginEnc: enc, role: 'member', uid: 'u-5', status: 'active',
      createdAt: serverTimestamp(), consentAt: serverTimestamp(),
    });
    b.set(doc(db, `schools/S1/logins/${enc}`), { memberId: 'm-5', gen: 0 });
    b.set(doc(db, 'users/u-5'), { kind: 'staff', schoolId: 'S1', memberId: 'm-5', createdAt: serverTimestamp() });
    if (withNote) b.set(doc(collection(db, 'schools/S1/notices')), note({ kind: 'member.join', bid: '', by: 'u-5', byName: name, title: '정교사' }));
    return b;
  }
  const jung = () => staff('u-5', 'jung');

  test('링크로 가입하면서 관리자에게 알림을 남긴다', async () => {
    await assertSucceeds(signup(jung()).commit());
  });

  test('이름이 다르면 거부, 이미 등록된 직원은 가입 알림을 만들 수 없다', async () => {
    await assertFails(signup(jung(), { name: '최주무관' }).commit());
    await assertFails(addDoc(collection(kim(), 'schools/S1/notices'), note({ kind: 'member.join', bid: '' })));
  });
});

describe('비밀번호 초기화 뒤에도 내 신청', () => {
  test('로그인 계정이 바뀌어도 전에 낸 신청을 철회할 수 있다', async () => {
    const bk = await seedPending(); // uid u-1 로 낸 신청
    await seedAs(async (db) => {
      await updateDoc(doc(db, 'schools/S1/members/m-1'), { uid: 'u-1b' });
      await setDoc(doc(db, 'users/u-1b'), { kind: 'staff', schoolId: 'S1', memberId: 'm-1' });
    });
    const db = staff('u-1b', 'kim', 1);
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1/bookings/bk-1'), { status: 'cancelled', updatedAt: serverTimestamp() });
    b.set(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': { ...entryOf({ ...bk, status: 'cancelled' }), mid: 'm-1' } }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] });
    await assertSucceeds(b.commit());
  });

  test('다른 직원은 철회할 수 없다', async () => {
    const bk = await seedPending();
    const db = park();
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1/bookings/bk-1'), { status: 'cancelled', updatedAt: serverTimestamp() });
    b.set(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': entryOf({ ...bk, status: 'cancelled' }) }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] });
    await assertFails(b.commit());
  });

  test('달력 요약의 직원 번호(mid)는 신청과 같아야 한다', async () => {
    const bk = await seedPending();
    const db = boss();
    const b = approveBatch(db, bk, 'u-9', '최주무관');
    await assertSucceeds(b.commit());
    const bk2 = await seedPending();
    const db2 = boss();
    const next = { ...bk2, status: 'rejected', reason: '차량 없음' };
    const c = writeBatch(db2);
    c.update(doc(db2, 'schools/S1/bookings/bk-1'), { status: 'rejected', reason: '차량 없음', handledBy: 'u-9', handledAt: serverTimestamp(), updatedAt: serverTimestamp() });
    c.set(doc(db2, `schools/S1/calendar/${YM}`), { b: { 'bk-1': { ...entryOf(next), mid: 'm-3' } }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] });
    await assertFails(c.commit());
  });
});
