// 7단계 보안 규칙 테스트: 최고관리자 (대리 처리, 관리자 지정·초기화 코드, 대신 개설, 운영 중지, 설정, 백업)
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, addDoc, collection, collectionGroup, getDocs, query, orderBy, limit,
  writeBatch, serverTimestamp, Timestamp,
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

const supLog = (extra = {}) => ({ at: serverTimestamp(), uid: 'super-1', name: '최고관리자', act: 'booking.approve', target: '', detail: '', ...extra });

describe('대리 진입: 최고관리자가 학교관리자처럼 처리', () => {
  test('승인(차량 배정)과 활동 기록을 함께 쓸 수 있다', async () => {
    const bk = { ...BASE, status: 'pending', createdAt: new Date(), updatedAt: new Date() };
    await seedAs(async (db) => {
      await setDoc(doc(db, 'schools/S1/bookings/bk-1'), bk);
      await setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': entryOf(bk) }, last: 'bk-1', at: new Date() });
    });
    const next = { ...bk, status: 'approved', busText: '경남70자1234' };
    const db = sup();
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1/bookings/bk-1'), {
      status: 'approved', busIds: ['b-1'], busText: '경남70자1234', handledBy: 'super-1', handledAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    b.set(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': entryOf(next) }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] });
    b.set(doc(collection(db, 'schools/S1/logs')), supLog());
    await assertSucceeds(b.commit());
  });

  test('버스 등록·학사일정도 할 수 있고, 기록 이름은 "최고관리자"여야 한다', async () => {
    await assertSucceeds(setDoc(doc(sup(), 'schools/S1/buses/b-1'), {
      plate: '경남70자1234', model: '', seats: 25, size: '중형', driverName: '', driverPhone: '', active: true,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(sup(), `schools/S1/calendar/${YM}`), { ev: {}, at: serverTimestamp() }, { merge: true }));
    await assertFails(addDoc(collection(sup(), 'schools/S1/logs'), supLog({ name: '김교사' })));
  });

  test('다른 학교의 주무관은 여전히 할 수 없다', async () => {
    await assertFails(setDoc(doc(other(), `schools/S1/calendar/${YM}`), { ev: {}, at: serverTimestamp() }, { merge: true }));
    await assertFails(getDocs(collection(other(), 'schools/S1/logs')));
  });
});

describe('학교관리자 지정·초기화 코드', () => {
  test('최고관리자는 교직원을 학교관리자로 지정하고 기존 관리자를 교직원으로 바꾼다', async () => {
    const db = sup();
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1/members/m-1'), { role: 'admin' });
    b.update(doc(db, 'schools/S1/members/m-9'), { role: 'member' });
    b.update(doc(db, 'schools/S1'), { adminUid: 'u-1', adminEmail: '' });
    await assertSucceeds(b.commit());
  });

  test('학교관리자·부관리자는 다른 직원을 학교관리자로 만들 수 없다', async () => {
    await assertFails(updateDoc(doc(boss(), 'schools/S1/members/m-1'), { role: 'admin' }));
    await assertFails(updateDoc(doc(park(), 'schools/S1/members/m-1'), { role: 'admin' }));
  });

  const reset = () => ({ code: '482913', expiresAt: Timestamp.fromMillis(Date.now() + 3600_000), by: 'super-1' });

  test('학교관리자의 초기화 코드는 최고관리자만 만든다', async () => {
    await assertFails(setDoc(doc(park(), 'schools/S1/resets/m-9'), { ...reset(), by: 'u-3' }));
    await assertSucceeds(setDoc(doc(sup(), 'schools/S1/resets/m-9'), reset()));
    // 학교관리자 본인이 아닌 교직원 코드는 지금처럼 관리자도 만든다
    await assertSucceeds(setDoc(doc(boss(), 'schools/S1/resets/m-1'), { ...reset(), by: 'u-9' }));
  });

  test('아이디로 들어오는 학교관리자는 그 코드로 비밀번호를 다시 정한다', async () => {
    const enc = encodeLoginId('boss');
    await seedAs((db) => setDoc(doc(db, 'schools/S1/resets/m-9'), reset()));
    const db = env.authenticatedContext('u-9b', { email: staffEmail(enc, 1, CODE) }).firestore();
    const b = writeBatch(db);
    b.update(doc(db, `schools/S1/logins/${enc}`), { gen: 1 });
    b.update(doc(db, 'schools/S1/members/m-9'), { uid: 'u-9b', lastReset: '482913' });
    await assertSucceeds(b.commit());
  });
});

describe('대신 개설', () => {
  const open = (db, sid = 'S2', code = 'ABCDEF') => {
    const b = writeBatch(db);
    b.set(doc(db, `schools/${sid}`), { name: 'S2학교', status: 'active', adminUid: null, adminEmail: '', linkCode: code, createdAt: serverTimestamp() });
    b.set(doc(db, `schoolPublic/${sid}`), { name: 'S2학교', open: true });
    b.set(doc(db, `links/${code}`), { schoolId: sid, createdAt: serverTimestamp() });
    return b.commit();
  };

  test('최고관리자는 학교와 공유 링크를 한 번에 만든다', async () => {
    await assertSucceeds(open(sup()));
  });

  test('다른 사람은 만들 수 없고, 이미 링크가 있는 학교의 링크는 바꿀 수 없다', async () => {
    await assertFails(open(other()));
    const db = sup();
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1'), { linkCode: 'ZZZZZZ' });
    b.set(doc(db, 'links/ZZZZZZ'), { schoolId: 'S1', createdAt: serverTimestamp() });
    await assertFails(b.commit());
  });
});

describe('운영 중지', () => {
  test('중지된 학교에는 새 신청을 낼 수 없다', async () => {
    await seedAs((db) => updateDoc(doc(db, 'schools/S1'), { status: 'suspended' }));
    const db = kim();
    const b = writeBatch(db);
    b.set(doc(db, 'schools/S1/bookings/bk-2'), { ...BASE, status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    b.set(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-2': entryOf({ ...BASE, status: 'pending' }) }, last: 'bk-2', at: serverTimestamp() }, { mergeFields: ['b.bk-2', 'last', 'at'] });
    await assertFails(b.commit());
  });

  test('중지된 학교의 링크로는 새 직원이 등록할 수 없다', async () => {
    await seedAs((db) => updateDoc(doc(db, 'schoolPublic/S1'), { suspended: true }));
    const enc = encodeLoginId('newbie');
    const db = staff('u-new', 'newbie');
    const b = writeBatch(db);
    b.set(doc(db, `schools/S1/logins/${enc}`), { memberId: 'm-new', gen: 0 });
    b.set(doc(db, 'schools/S1/members/m-new'), {
      name: '새교사', positionId: 'teacher-e', loginId: 'newbie', loginEnc: enc, role: 'member', uid: 'u-new', status: 'active',
      createdAt: serverTimestamp(), consentAt: serverTimestamp(),
    });
    await assertFails(b.commit());
  });

  test('운영 중지·재개는 최고관리자만 한다', async () => {
    await assertFails(updateDoc(doc(boss(), 'schools/S1'), { status: 'suspended' }));
    const db = sup();
    const b = writeBatch(db);
    b.update(doc(db, 'schools/S1'), { status: 'suspended' });
    b.update(doc(db, 'schoolPublic/S1'), { suspended: true });
    await assertSucceeds(b.commit());
  });
});

describe('설정: 직위·임시공휴일·학교 목록', () => {
  test('직위 목록은 로그인 전에도 읽고, 최고관리자만 고친다', async () => {
    await seedAs((db) => setDoc(doc(db, 'config/positions'), { list: [{ id: 'etc', name: '기타', active: true }], at: new Date() }));
    await assertSucceeds(getDoc(doc(anon(), 'config/positions')));
    await assertFails(setDoc(doc(boss(), 'config/positions'), { list: [], at: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(sup(), 'config/positions'), { list: [{ id: 'etc', name: '기타', active: true }], at: serverTimestamp() }));
  });

  test('임시공휴일·학교 목록 보정은 로그인한 사람이 읽고, 최고관리자만 고친다', async () => {
    await assertSucceeds(setDoc(doc(sup(), 'config/holidays'), { days: { '2027-01-04': '임시공휴일' }, at: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(sup(), 'config/directory'), { hide: {}, rename: {}, add: {}, at: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(kim(), 'config/holidays')));
    await assertFails(getDoc(doc(anon(), 'config/holidays')));
    await assertFails(setDoc(doc(boss(), 'config/holidays'), { days: {}, at: serverTimestamp() }));
    await assertFails(setDoc(doc(sup(), 'config/holidays'), { days: {}, at: serverTimestamp(), extra: 1 }));
  });
});

describe('전체 현황·백업', () => {
  test('최고관리자는 모든 학교의 활동 기록을 한꺼번에 읽는다', async () => {
    await assertSucceeds(getDocs(query(collectionGroup(sup(), 'logs'), orderBy('at', 'desc'), limit(20))));
    await assertFails(getDocs(query(collectionGroup(boss(), 'logs'), orderBy('at', 'desc'), limit(20))));
  });

  test('백업을 위해 최고관리자만 아이디·링크 목록을 읽는다', async () => {
    await assertSucceeds(getDocs(collection(sup(), 'schools/S1/logins')));
    await assertSucceeds(getDocs(collection(sup(), 'links')));
    await assertFails(getDocs(collection(boss(), 'schools/S1/logins')));
    await assertFails(getDocs(collection(kim(), 'links')));
    await assertSucceeds(setDoc(doc(sup(), 'config/backup'), { lastAt: serverTimestamp() }));
    await assertFails(getDoc(doc(boss(), 'config/backup')));
  });
});
