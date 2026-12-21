// 보안 규칙 자동 테스트 (1단계: 기본 거부 확인)
// 실행: npm run test:rules   (Firestore 에뮬레이터에서 돌아가며 실제 데이터에는 영향 없음)
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-hadong-bus',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'config/superAdmins'), { uids: ['super-1'] });
    await setDoc(doc(ctx.firestore(), 'schools/7000000'), { name: '테스트초등학교' });
  });
});

test('로그인하지 않은 사람은 아무것도 읽을 수 없다', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'schools/7000000')));
  await assertFails(getDoc(doc(db, 'config/superAdmins')));
});

test('로그인한 일반 사용자도 아직 열지 않은 경로는 읽고 쓸 수 없다', async () => {
  const db = env.authenticatedContext('user-1').firestore();
  await assertFails(getDoc(doc(db, 'schools/7000000')));
  await assertFails(setDoc(doc(db, 'schools/7000001'), { name: '가짜학교' }));
});

test('일반 사용자는 최고관리자 목록을 볼 수 없다', async () => {
  const db = env.authenticatedContext('user-1').firestore();
  await assertFails(getDoc(doc(db, 'config/superAdmins')));
});

test('최고관리자는 최고관리자 목록을 읽을 수 있다', async () => {
  const db = env.authenticatedContext('super-1').firestore();
  await assertSucceeds(getDoc(doc(db, 'config/superAdmins')));
});

test('최고관리자라도 화면에서 최고관리자 목록을 고칠 수 없다(콘솔 전용)', async () => {
  const db = env.authenticatedContext('super-1').firestore();
  await assertFails(setDoc(doc(db, 'config/superAdmins'), { uids: ['super-1', 'user-1'] }));
});
