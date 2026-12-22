// 9단계 보안 규칙 테스트: 오래된 자료 정리(보유 기간), 직원 삭제 시각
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


const OLD = new Date(Date.now() - 4 * 365 * 86400_000);
const OLD_DATE = OLD.toISOString().slice(0, 10);
const NOW = new Date();

beforeEach(async () => {
  await seedAs(async (db) => {
    await setDoc(doc(db, 'schools/S1/bookings/old'), { ...BASE, date: OLD_DATE, status: 'approved' });
    await setDoc(doc(db, 'schools/S1/bookings/new'), { ...BASE, status: 'pending' });
    await setDoc(doc(db, `schools/S1/calendar/${OLD_DATE.slice(0, 7)}`), { b: {} });
    await setDoc(doc(db, `schools/S1/calendar/${YM}`), { b: {} });
    await setDoc(doc(db, 'schools/S1/logs/old'), { at: OLD, uid: 'u-1', name: '김교사', act: 'booking.create', target: '', detail: '' });
    await setDoc(doc(db, 'schools/S1/notices/old'), { to: 'managers', kind: 'booking.new', bid: 'old', title: '', detail: '', by: 'u-1', byName: '김교사', at: OLD });
    await setDoc(doc(db, 'schools/S1/notices/new'), { to: 'managers', kind: 'booking.new', bid: 'new', title: '', detail: '', by: 'u-1', byName: '김교사', at: NOW });
    await setDoc(doc(db, 'schools/S1/members/m-old'), { name: '옛교사', positionId: 'teacher-e', loginId: 'old', loginEnc: 'old', role: 'member', uid: 'u-x', status: 'removed', removedAt: OLD });
    await setDoc(doc(db, 'schools/S1/members/m-rec'), { name: '최근교사', positionId: 'teacher-e', loginId: 'rec', loginEnc: 'rec', role: 'member', uid: 'u-y', status: 'removed', removedAt: NOW });
  });
});

describe('오래된 자료 정리 (최고관리자만, 보유 기간이 지난 것만)', () => {
  test('지난 운행 신청과 지난 달력은 지울 수 있고, 다가오는 것은 안 된다', async () => {
    await assertSucceeds(deleteDoc(doc(sup(), 'schools/S1/bookings/old')));
    await assertFails(deleteDoc(doc(sup(), 'schools/S1/bookings/new')));
    await assertSucceeds(deleteDoc(doc(sup(), `schools/S1/calendar/${OLD_DATE.slice(0, 7)}`)));
    await assertFails(deleteDoc(doc(sup(), `schools/S1/calendar/${YM}`)));
  });

  test('3년이 지난 활동 기록·알림만 지운다', async () => {
    await assertSucceeds(deleteDoc(doc(sup(), 'schools/S1/logs/old')));
    await assertFails(deleteDoc(doc(sup(), 'schools/S1/logs/l1')));
    await assertSucceeds(deleteDoc(doc(sup(), 'schools/S1/notices/old')));
    await assertFails(deleteDoc(doc(sup(), 'schools/S1/notices/new')));
  });

  test('빠진 지 3년이 지난 직원만 지운다 (지금 직원은 안 됨)', async () => {
    await assertSucceeds(deleteDoc(doc(sup(), 'schools/S1/members/m-old')));
    await assertFails(deleteDoc(doc(sup(), 'schools/S1/members/m-rec')));
    await assertFails(deleteDoc(doc(sup(), 'schools/S1/members/m-1')));
  });

  test('학교관리자·교직원은 아무것도 지울 수 없다', async () => {
    await assertFails(deleteDoc(doc(boss(), 'schools/S1/bookings/old')));
    await assertFails(deleteDoc(doc(kim(), 'schools/S1/bookings/old')));
    await assertFails(deleteDoc(doc(boss(), 'schools/S1/logs/old')));
    await assertFails(deleteDoc(doc(boss(), 'schools/S1/members/m-old')));
  });
});

describe('직원 삭제 시각(removedAt)', () => {
  test('관리자가 직원을 뺄 때 지금 시각을 남긴다', async () => {
    await assertSucceeds(updateDoc(doc(boss(), 'schools/S1/members/m-1'), { status: 'removed', removedAt: serverTimestamp() }));
  });
  test('지난 시각으로 적어 일찍 지워지게 할 수 없다', async () => {
    await assertFails(updateDoc(doc(boss(), 'schools/S1/members/m-1'), { status: 'removed', removedAt: OLD }));
  });
});
