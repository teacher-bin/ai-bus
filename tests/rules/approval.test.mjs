// 5단계 보안 규칙 테스트: 승인·반려·운행 취소, 신청자 직접 수정·철회, 수정·취소 요청과 반영
// 실행: npm run test:rules
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, writeBatch, serverTimestamp, deleteField } from 'firebase/firestore';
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

function kstDate(offsetDays) {
  return new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);
}
const D = kstDate(7);
const D2 = kstDate(45); // 다른 달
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
  if (b.req) en.rq = b.req.type;
  return en;
};

// bk-1: 김교사의 신청 (상태는 테스트마다)
async function seed(status = 'pending', extra = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const b = { ...BASE, status, createdAt: new Date(), updatedAt: new Date(), ...extra };
    await setDoc(doc(db, 'schools/S1/bookings/bk-1'), b);
    await setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': entryOf(b) }, last: 'bk-1', at: new Date() });
  });
}

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'schools/S1'), { name: 'S1학교', status: 'active', linkCode: CODE });
    await setDoc(doc(db, 'schools/S1/members/admin-1'), { name: '주무관', positionId: 'officer', role: 'admin', uid: 'admin-1', status: 'active' });
    await setDoc(doc(db, 'users/admin-1'), { kind: 'officer', name: '주무관', email: 'admin-1@test.kr', schoolId: 'S1', memberId: 'admin-1' });
    for (const [uid, mid, loginId, name, role] of [['u-1', 'm-1', 'kim', '김교사', 'member'], ['u-2', 'm-2', 'lee', '이교사', 'member'], ['u-3', 'm-3', 'park', '박교사', 'subadmin']]) {
      await setDoc(doc(db, `schools/S1/members/${mid}`), { name, positionId: 'teacher-e', loginId, loginEnc: encodeLoginId(loginId), role, uid, status: 'active' });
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

// 신청 문서 + 달력 요약을 한 번에 고친다 (앱과 같은 방식)
async function write(db, patch, { cal = true, entry, oldYm } = {}) {
  let cur;
  await env.withSecurityRulesDisabled(async (ctx) => { cur = (await getDoc(doc(ctx.firestore(), 'schools/S1/bookings/bk-1'))).data(); });
  const next = { ...cur, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === null || v === undefined) delete next[k];
  const batch = writeBatch(db);
  batch.update(doc(db, 'schools/S1/bookings/bk-1'), { ...patch, updatedAt: serverTimestamp() });
  const ym = next.date.slice(0, 7);
  if (cal) {
    batch.set(doc(db, `schools/S1/calendar/${ym}`), { b: { 'bk-1': entry || entryOf(next) }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] });
    if (oldYm && oldYm !== ym) batch.update(doc(db, `schools/S1/calendar/${oldYm}`), { 'b.bk-1': deleteField(), last: 'bk-1', at: serverTimestamp() });
  }
  return batch.commit();
}
const handled = (uid) => ({ handledBy: uid, handledAt: serverTimestamp() });
const reqEdit = (over = {}) => {
  const data = {};
  for (const k of ['date', 'start', 'end', 'area', 'seats', 'count', 'ownBus', 'destination', 'purpose', 'note', 'leader', 'staffCount', 'studentCount', 'total']) data[k] = BASE[k];
  return { type: 'edit', data: { ...data, ...over }, reason: '시간 변경', at: serverTimestamp() };
};

describe('승인·반려 (관리자·부관리자)', () => {
  test('관리자는 차량을 배정해 승인하고, 달력에 차량이 함께 표시된다', async () => {
    await seed();
    await assertSucceeds(write(admin(), { status: 'approved', busIds: ['b-1'], busText: '경남70자1234', ...handled('admin-1') }));
    const cal = await getDoc(doc(kim(), `schools/S1/calendar/${YM}`));
    if (cal.data().b['bk-1'].bus !== '경남70자1234') throw new Error('bus not mirrored');
  });

  test('부관리자도 승인할 수 있고, 일반 교직원(신청자 본인 포함)은 승인할 수 없다', async () => {
    await seed();
    await assertFails(write(kim(), { status: 'approved', ...handled('u-1') }));
    await assertFails(write(lee(), { status: 'approved', ...handled('u-2') }));
    await assertSucceeds(write(park(), { status: 'approved', ...handled('u-3') }));
  });

  test('반려는 사유가 있어야 한다', async () => {
    await seed();
    await assertFails(write(admin(), { status: 'rejected', ...handled('admin-1') }));
    await assertSucceeds(write(admin(), { status: 'rejected', reason: '같은 날 다른 운행이 있습니다', ...handled('admin-1') }));
  });

  test('처리자 기록을 남의 것으로 쓰거나 달력을 안 고치면 막힌다', async () => {
    await seed();
    await assertFails(write(admin(), { status: 'approved', ...handled('u-3') }));
    await assertFails(write(admin(), { status: 'approved', ...handled('admin-1') }, { cal: false }));
  });

  test('승인한 운행은 사유를 적어 취소할 수 있다', async () => {
    await seed('approved');
    await assertFails(write(admin(), { status: 'cancelled', ...handled('admin-1') }));
    await assertSucceeds(write(admin(), { status: 'cancelled', reason: '버스 정비', ...handled('admin-1') }));
  });
});

describe('신청자 본인', () => {
  test('승인대기일 때는 직접 고칠 수 있다 (다른 달로 옮기기 포함)', async () => {
    await seed();
    await assertSucceeds(write(kim(), { start: '10:00' }));
    await assertSucceeds(write(kim(), { date: D2 }, { oldYm: YM }));
    const old = await getDoc(doc(kim(), `schools/S1/calendar/${YM}`));
    if ('bk-1' in old.data().b) throw new Error('old entry left');
  });

  test('남의 신청, 지난 날짜, 상태·처리 칸은 고칠 수 없다', async () => {
    await seed();
    await assertFails(write(lee(), { start: '10:00' }));
    await assertFails(write(kim(), { date: kstDate(-1) }));
    await assertFails(write(kim(), { applicantName: '교장' }));
    await assertFails(write(kim(), { busText: '경남70자1234' }));
  });

  test('승인대기일 때는 철회할 수 있다', async () => {
    await seed();
    await assertFails(write(lee(), { status: 'cancelled' }));
    await assertSucceeds(write(kim(), { status: 'cancelled' }));
  });

  test('접수완료 뒤에는 직접 고치거나 철회할 수 없다', async () => {
    await seed('approved');
    await assertFails(write(kim(), { start: '10:00' }));
    await assertFails(write(kim(), { status: 'cancelled' }));
  });

  test('접수완료 뒤에는 수정·취소 요청을 보내고 거둘 수 있다', async () => {
    await seed('approved');
    await assertFails(write(lee(), { req: reqEdit({ start: '10:00' }) }));
    await assertFails(write(kim(), { req: reqEdit({ start: '13:00', end: '12:00' }) }));
    await assertSucceeds(write(kim(), { req: reqEdit({ start: '10:00' }) }));
    await assertSucceeds(write(kim(), { req: null }));
    await assertSucceeds(write(kim(), { req: { type: 'cancel', reason: '행사 취소', at: serverTimestamp() } }));
  });
});

describe('요청 처리 (관리자)', () => {
  test('수정 요청은 요청한 내용 그대로만 반영된다', async () => {
    await seed('approved', { req: { type: 'edit', data: { ...reqEdit({ start: '10:00' }).data }, reason: '', at: new Date() } });
    await assertFails(write(admin(), { start: '11:00', req: null, ...handled('admin-1') }));
    await assertSucceeds(write(admin(), { start: '10:00', req: null, ...handled('admin-1') }));
  });

  test('취소 요청은 운행 취소로 반영하고, 요청 거절은 이유가 있어야 한다', async () => {
    await seed('approved', { req: { type: 'cancel', reason: '행사 취소', at: new Date() } });
    await assertFails(write(admin(), { req: null, ...handled('admin-1') }));
    await assertSucceeds(write(admin(), { req: null, reqNote: '대체 버스를 구했습니다', ...handled('admin-1') }));
  });

  test('취소 요청 반영', async () => {
    await seed('approved', { req: { type: 'cancel', reason: '행사 취소', at: new Date() } });
    await assertSucceeds(write(admin(), { status: 'cancelled', reason: '신청자 요청: 행사 취소', req: null, ...handled('admin-1') }));
  });
});

describe('달력 요약 보호', () => {
  test('신청 문서와 다른 내용으로 요약을 바꾸거나 항목을 뺄 수 없다', async () => {
    await seed();
    const db = lee();
    await assertFails(setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': { ...entryOf({ ...BASE, status: 'approved' }) } }, last: 'bk-1', at: serverTimestamp() }, { mergeFields: ['b.bk-1', 'last', 'at'] }));
    await assertFails(setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: { 'bk-1': deleteField() }, last: 'bk-1', at: serverTimestamp() }, { merge: true }));
  });
});
