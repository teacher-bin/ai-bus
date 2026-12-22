// 학교: 관내 학교 목록, 개설 신청·승인, 공유 링크, [새 직원 받기]
import { db, isEmu } from '../firebase.js';
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, orderBy,
  writeBatch, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { addLog } from './logs.js';
import { newLinkCode } from './staff-id.js';

// ── 관내 학교 목록 (나이스에서 받아 둔 정적 파일) ───────
// 최고관리자의 보정(config/directory: 숨김·이름 수정·추가, 결정 36)을 얹어서 돌려준다.
let directory = null;
export async function loadDirectoryRaw() {
  const f = isEmu ? 'data/schools.sample.json' : 'data/schools.json';
  const res = await fetch(f, { cache: 'no-cache' }).catch(() => null);
  return res?.ok ? (await res.json().catch(() => ({}))).schools || [] : [];
}
export async function loadDirOverrides() {
  const snap = await getDoc(doc(db, 'config/directory')).catch(() => null);
  const d = snap?.exists() ? snap.data() : {};
  return { hide: d.hide || {}, rename: d.rename || {}, add: d.add || {} };
}
const KIND_ORDER = ['유치원', '초등학교', '중학교', '고등학교', '특수학교', '기타'];
export const byKind = (a, b) => ((KIND_ORDER.indexOf(a.kind) + 1 || 99) - (KIND_ORDER.indexOf(b.kind) + 1 || 99))
  || a.name.localeCompare(b.name, 'ko');
export function applyOverrides(raw, ov) {
  const list = raw
    .filter((s) => !ov.hide[s.code])
    .map((s) => (ov.rename[s.code] ? { ...s, name: ov.rename[s.code] } : s));
  for (const [code, s] of Object.entries(ov.add)) {
    if (!list.some((x) => x.code === code)) list.push({ code, name: s.name, kind: s.kind || '기타', address: s.address || '', tel: s.tel || '' });
  }
  return list.sort(byKind);
}
export async function loadDirectory() {
  if (directory) return directory;
  const [raw, ov] = await Promise.all([loadDirectoryRaw(), loadDirOverrides()]);
  directory = applyOverrides(raw, ov);
  return directory;
}
export async function saveDirOverrides(ov) {
  await setDoc(doc(db, 'config/directory'), { hide: ov.hide, rename: ov.rename, add: ov.add, at: serverTimestamp() });
  directory = null;
}

// 이미 운영 중인 학교 ID 목록
export async function openedSchoolIds() {
  const snap = await getDocs(collection(db, 'schoolPublic'));
  return new Set(snap.docs.map((d) => d.id));
}

// ── 개설 신청 (주무관) ───────────────────────────────
export async function applyForSchool(user, { school, name, positionId }) {
  const profileRef = doc(db, 'users', user.uid);
  const profile = await getDoc(profileRef);
  if (!profile.exists()) {
    await setDoc(profileRef, { kind: 'officer', name, email: user.email, createdAt: serverTimestamp() });
  } else if (profile.data().name !== name) {
    await updateDoc(profileRef, { name });
  }
  try {
    await setDoc(doc(db, 'applications', school.code), {
      uid: user.uid,
      email: user.email,
      schoolId: school.code,
      schoolName: school.name,
      name,
      positionId,
      status: 'pending',
      createdAt: serverTimestamp(),
      consentAt: serverTimestamp(),
    });
  } catch (err) {
    if (err.code === 'permission-denied') {
      throw new Error('이미 개설되었거나 다른 분이 개설을 신청한 학교입니다. 최고관리자에게 문의해 주세요.');
    }
    throw err;
  }
}

export async function cancelApplication(sid) {
  await deleteDoc(doc(db, 'applications', sid));
}

// ── 개설 승인 (최고관리자) ────────────────────────────
export async function listApplications() {
  const snap = await getDocs(query(collection(db, 'applications'), orderBy('createdAt', 'asc')));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function approveApplication(app) {
  const b = writeBatch(db);
  b.set(doc(db, 'schools', app.schoolId), {
    name: app.schoolName,
    status: 'active',
    adminUid: app.uid,
    adminEmail: app.email,
    linkCode: null,
    createdAt: serverTimestamp(),
  });
  b.set(doc(db, 'schoolPublic', app.schoolId), { name: app.schoolName, open: true });
  b.set(doc(db, 'schools', app.schoolId, 'members', app.uid), {
    name: app.name,
    positionId: app.positionId,
    role: 'admin',
    uid: app.uid,
    status: 'active',
    createdAt: serverTimestamp(),
    consentAt: app.consentAt || serverTimestamp(),
  });
  b.update(doc(db, 'users', app.uid), { schoolId: app.schoolId, memberId: app.uid });
  b.delete(doc(db, 'applications', app.schoolId));
  await b.commit();
}

export async function rejectApplication(app, reason) {
  await updateDoc(doc(db, 'applications', app.schoolId), {
    status: 'rejected',
    reason: reason || '',
    decidedAt: serverTimestamp(),
  });
}

// ── 공유 링크 (학교관리자, 한 번만) ────────────────────
export async function createShareLink(sid) {
  for (let i = 0; i < 4; i += 1) {
    const code = newLinkCode();
    const b = writeBatch(db);
    b.set(doc(db, 'links', code), { schoolId: sid, createdAt: serverTimestamp() });
    b.update(doc(db, 'schools', sid), { linkCode: code });
    try {
      await b.commit();
      return code;
    } catch (err) {
      // 같은 코드가 이미 있으면(아주 드묾) 다른 코드로 다시 시도
      const current = await getDoc(doc(db, 'schools', sid)).catch(() => null);
      if (current?.data()?.linkCode) return current.data().linkCode;
      if (err.code !== 'permission-denied' || i === 3) throw err;
    }
  }
  throw new Error('링크를 만들지 못했습니다.');
}

export async function getSchoolPublic(sid) {
  const snap = await getDoc(doc(db, 'schoolPublic', sid));
  return snap.exists() ? snap.data() : null;
}

export async function setOpen(sid, open) {
  const b = writeBatch(db);
  b.update(doc(db, 'schoolPublic', sid), { open });
  addLog(b, 'school.open', '새 직원 받기', open ? '켬' : '끔');
  await b.commit();
}

export async function countMembers(sid) {
  const snap = await getDocs(query(collection(db, 'schools', sid, 'members'), where('status', '==', 'active')));
  return snap.size;
}
