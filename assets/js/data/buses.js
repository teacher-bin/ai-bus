// 버스·학교 정보 (학교관리자·부관리자가 관리, 교직원은 읽기만)
import { db } from '../firebase.js';
import {
  doc, getDocs, addDoc, updateDoc, collection, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

export const BUS_SIZES = ['소형', '중형', '대형'];

// 인승으로 구분을 추천 (15인 이하 소형, 16~35인 중형, 36인 이상 대형)
export function sizeForSeats(seats) {
  if (!seats) return '중형';
  if (seats <= 15) return '소형';
  if (seats <= 35) return '중형';
  return '대형';
}

export async function listBuses(sid) {
  const snap = await getDocs(collection(db, 'schools', sid, 'buses'));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => Number(b.active) - Number(a.active)
      || (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
}

function clean(data) {
  return {
    plate: data.plate.trim(),
    model: (data.model || '').trim(),
    seats: Number(data.seats),
    size: data.size,
    driverName: (data.driverName || '').trim(),
    driverPhone: (data.driverPhone || '').replace(/[^0-9-]/g, ''),
    active: data.active !== false,
  };
}

export async function addBus(sid, data) {
  const ref = await addDoc(collection(db, 'schools', sid, 'buses'), {
    ...clean(data), createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateBus(sid, id, data) {
  await updateDoc(doc(db, 'schools', sid, 'buses', id), { ...clean(data), updatedAt: serverTimestamp() });
}

export async function setBusActive(sid, id, active) {
  await updateDoc(doc(db, 'schools', sid, 'buses', id), { active, updatedAt: serverTimestamp() });
}

export async function updateSchoolInfo(sid, { phone, origin }) {
  const data = {
    phone: (phone || '').replace(/[^0-9-]/g, ''),
    origin: (origin || '').trim(),
    updatedAt: serverTimestamp(),
  };
  await updateDoc(doc(db, 'schools', sid), data);
  return data;
}
