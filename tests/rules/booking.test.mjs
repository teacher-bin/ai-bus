// 4단계 보안 규칙 테스트: 배차 신청, 달력 요약, 근무상황
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, arrayUnion, deleteField,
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

// 한국 시간 기준 날짜 문자열
function kstDate(offsetDays) {
  const t = new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000);
  return t.toISOString().slice(0, 10);
}
const D = kstDate(7);          // 일주일 뒤
const YM = D.slice(0, 7);
const DD = D.slice(8, 10);

// 학교 S1: 학교관리자 admin-1, 교직원 kim(u-1), lee(u-2) / 학교 S2: admin-2
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'config/superAdmins'), { uids: ['super-1'] });
    for (const [sid, admin] of [['S1', 'admin-1'], ['S2', 'admin-2']]) {
      await setDoc(doc(db, `schools/${sid}`), { name: `${sid}학교`, status: 'active', adminUid: admin, linkCode: CODE });
      await setDoc(doc(db, `schools/${sid}/members/${admin}`), { name: '주무관', positionId: 'officer', role: 'admin', uid: admin, status: 'active' });
      await setDoc(doc(db, `users/${admin}`), { kind: 'officer', name: '주무관', email: `${admin}@test.kr`, schoolId: sid, memberId: admin });
    }
    for (const [uid, mid, loginId, name] of [['u-1', 'm-1', 'kim', '김교사'], ['u-2', 'm-2', 'lee', '이교사']]) {
      await setDoc(doc(db, `schools/S1/members/${mid}`), { name, positionId: 'teacher-e', loginId, loginEnc: encodeLoginId(loginId), role: 'member', uid, status: 'active' });
      await setDoc(doc(db, `users/${uid}`), { kind: 'staff', schoolId: 'S1', memberId: mid });
    }
  });
});

const officer = (uid) => env.authenticatedContext(uid, { email: `${uid}@test.kr`, email_verified: true }).firestore();
const staff = (uid, loginId) => env.authenticatedContext(uid, { email: staffEmail(encodeLoginId(loginId), 0, CODE) }).firestore();
const kim = () => staff('u-1', 'kim');
const lee = () => staff('u-2', 'lee');
const admin = () => officer('admin-1');

function booking(over = {}) {
  return {
    date: D, start: '09:00', end: '12:00', area: '관내', seats: 25, count: 1, ownBus: true,
    destination: '하동 생태공원', purpose: '3학년 체험학습', note: '', leader: '김교사',
    staffCount: 2, studentCount: 20, total: 22,
    uid: 'u-1', memberId: 'm-1', applicantName: '김교사', positionId: 'teacher-e', status: 'pending',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over,
  };
}
const entryOf = (b) => ({
  d: b.date, s: b.start, e: b.end, area: b.area, seats: b.seats, n: b.count, own: b.ownBus,
  dest: b.destination, pur: b.purpose, who: b.applicantName, uid: b.uid, total: b.total, st: b.status,
});

// 신청 + 달력 요약을 한 번에
function apply(db, id, b = booking(), { entry = entryOf(b), sid = 'S1', ym = b.date.slice(0, 7), skipCal = false } = {}) {
  const batch = writeBatch(db);
  batch.set(doc(db, `schools/${sid}/bookings/${id}`), b);
  if (!skipCal) batch.set(doc(db, `schools/${sid}/calendar/${ym}`), { b: { [id]: entry }, last: id, at: serverTimestamp() }, { merge: true });
  return batch.commit();
}

describe('배차 신청', () => {
  test('교직원은 본인 이름으로 신청하고, 달력 요약에 함께 들어간다', async () => {
    await assertSucceeds(apply(kim(), 'bk-1'));
    const cal = await getDoc(doc(lee(), `schools/S1/calendar/${YM}`));
    assert(cal.data().b['bk-1'].dest === '하동 생태공원');
    // 같은 달 두 번째 신청(다른 사람)도 요약에 더해진다
    await assertSucceeds(apply(lee(), 'bk-2', booking({ uid: 'u-2', memberId: 'm-2', applicantName: '이교사', leader: '이교사' })));
  });

  test('학교관리자도 신청할 수 있다', async () => {
    await assertSucceeds(apply(admin(), 'bk-a', booking({ uid: 'admin-1', memberId: 'admin-1', applicantName: '주무관', positionId: 'officer', leader: '주무관' })));
  });

  test('남의 이름·다른 직원번호·승인 상태로는 신청할 수 없다', async () => {
    await assertFails(apply(kim(), 'bk-1', booking({ uid: 'u-2' })));
    await assertFails(apply(kim(), 'bk-2', booking({ memberId: 'm-2' })));
    await assertFails(apply(kim(), 'bk-3', booking({ applicantName: '교장' })));
    await assertFails(apply(kim(), 'bk-4', booking({ status: 'approved' })));
  });

  test('지난 날짜, 시간 순서가 틀린 신청, 인원 합계가 틀린 신청은 막힌다', async () => {
    await assertFails(apply(kim(), 'bk-1', booking({ date: kstDate(-1) })));
    await assertFails(apply(kim(), 'bk-2', booking({ start: '13:00', end: '12:00' })));
    await assertFails(apply(kim(), 'bk-3', booking({ total: 30 })));
    await assertFails(apply(kim(), 'bk-4', booking({ staffCount: 0, studentCount: 0, total: 0 })));
    await assertFails(apply(kim(), 'bk-5', booking({ area: '해외' })));
    await assertFails(apply(kim(), 'bk-6', booking({ count: 0 })));
  });

  test('오늘 날짜는 신청할 수 있다', async () => {
    const today = kstDate(0);
    await assertSucceeds(apply(kim(), 'bk-t', booking({ date: today })));
  });

  test('달력 요약 없이, 또는 내용이 다른 요약으로는 신청할 수 없다', async () => {
    await assertFails(apply(kim(), 'bk-1', booking(), { skipCal: true }));
    await assertFails(apply(kim(), 'bk-2', booking(), { entry: { ...entryOf(booking()), dest: '다른 곳' } }));
    await assertFails(apply(kim(), 'bk-3', booking(), { entry: { ...entryOf(booking()), st: 'approved' } }));
  });

  test('남의 요약 항목을 지우거나 고칠 수 없다', async () => {
    await apply(kim(), 'bk-1');
    const db = lee();
    await assertFails(setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': deleteField() }, last: 'bk-1', at: serverTimestamp() }, { merge: true }));
    await assertFails(setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': { ...entryOf(booking()), dest: '바꿈' } }, last: 'bk-1', at: serverTimestamp() }, { merge: true }));
    await assertFails(updateDoc(doc(db, `schools/S1/calendar/${YM}`), { off: { [DD]: ['x'] }, at: serverTimestamp() }));
  });

  test('달력 요약을 함께 고치지 않으면 신청을 고칠 수 없고, 지울 수는 없다', async () => {
    await apply(kim(), 'bk-1');
    await assertFails(updateDoc(doc(kim(), 'schools/S1/bookings/bk-1'), { destination: '바꿈' }));
    await assertFails(deleteDoc(doc(kim(), 'schools/S1/bookings/bk-1')));
  });

  test('다른 학교 사람은 신청·달력을 볼 수 없고 신청도 못 한다', async () => {
    await apply(kim(), 'bk-1');
    await assertFails(getDoc(doc(officer('admin-2'), `schools/S1/calendar/${YM}`)));
    await assertFails(getDoc(doc(officer('admin-2'), 'schools/S1/bookings/bk-1')));
    await assertFails(apply(officer('admin-2'), 'bk-x', booking({ uid: 'admin-2', memberId: 'admin-2', applicantName: '주무관', positionId: 'officer' })));
  });
});

describe('근무상황', () => {
  function addLeave(db, id = 'lv-1', over = {}) {
    const leave = {
      busId: 'b-1', plate: '경남70자1234', driverName: '정기사', from: D, to: D, allDay: true, start: '', end: '',
      type: '연가', memo: '', by: 'admin-1', createdAt: serverTimestamp(), ...over,
    };
    const batch = writeBatch(db);
    batch.set(doc(db, `schools/S1/leaves/${id}`), leave);
    batch.set(doc(db, `schools/S1/calendar/${YM}`), {
      lv: { [id]: { from: leave.from, to: leave.to, allDay: leave.allDay, s: leave.start, e: leave.end, type: leave.type, plate: leave.plate, driver: leave.driverName } },
      off: leave.allDay ? { [DD]: arrayUnion(id) } : {},
      at: serverTimestamp(),
    }, { merge: true });
    return batch.commit();
  }

  test('관리자는 근무상황을 넣고, 교직원은 넣을 수 없다', async () => {
    await assertSucceeds(addLeave(admin()));
    await assertFails(addLeave(kim(), 'lv-2', { by: 'u-1' }));
  });

  test('종일 근무상황이 있는 날은 본교차량을 신청할 수 없지만, 외부 임차는 된다', async () => {
    await addLeave(admin());
    await assertFails(apply(kim(), 'bk-1'));
    await assertSucceeds(apply(kim(), 'bk-2', booking({ ownBus: false })));
  });

  test('시간 단위 근무상황은 신청을 막지 않는다(경고만)', async () => {
    await addLeave(admin(), 'lv-1', { allDay: false, start: '13:00', end: '17:00' });
    await assertSucceeds(apply(kim(), 'bk-1'));
  });

  test('관리자는 근무상황을 지울 수 있다', async () => {
    await addLeave(admin());
    const db = admin();
    const batch = writeBatch(db);
    batch.delete(doc(db, 'schools/S1/leaves/lv-1'));
    batch.set(doc(db, `schools/S1/calendar/${YM}`), { lv: { 'lv-1': deleteField() }, off: { [DD]: deleteField() }, at: serverTimestamp() }, { merge: true });
    await assertSucceeds(batch.commit());
    await assertSucceeds(apply(kim(), 'bk-1'));
  });
});

function assert(ok) {
  if (!ok) throw new Error('assertion failed');
}
