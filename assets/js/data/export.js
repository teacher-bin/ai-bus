// 엑셀 내려받기 (관리자·부관리자): 학년도의 배차 목록 + 월별 요약
// 변환 도구(SheetJS)는 내려받기를 누를 때만 불러온다 (평소 화면은 가볍게)
import { db } from '../firebase.js';
import {
  getDocs, collection, query, where,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { statusOf, STATUS_LABEL, addMonths } from './bookings.js';
import { listMembers } from './members.js';

const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');
const dt = (ts) => {
  const d = ts?.toDate?.();
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : '';
};
const dow = (date) => { const [y, m, d] = date.split('-').map(Number); return DOW[new Date(y, m - 1, d).getDay()]; };

// 학년도 y: y년 3월 1일 ~ y+1년 2월 말
export async function exportBookings(session, y) {
  const sid = session.school.id;
  const from = `${y}-03-01`;
  const to = `${y + 1}-02-31`; // 문자열 비교라 2월 말일까지 모두 들어간다
  const [snap, members, XLSX] = await Promise.all([
    getDocs(query(collection(db, 'schools', sid, 'bookings'), where('date', '>=', from), where('date', '<=', to))),
    listMembers(sid).catch(() => []),
    import(XLSX_URL),
  ]);
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  if (!list.length) return 0;
  const nameOf = new Map(members.map((m) => [m.uid, m.name]));

  const head = ['운행일', '요일', '출발', '복귀', '상태', '변경 요청', '구분', '차량', '인승', '대수', '목적지', '신청 목적',
    '인솔자', '교직원', '학생', '합계', '신청자', '배정 차량', '임차 메모', '기타 요청', '처리자', '처리 일시',
    '승인까지 걸린 시간(시간)', '반려·취소 사유', '관리자 답변', '신청 일시'];
  const rows = list.map((b) => {
    const st = statusOf({ st: b.status, d: b.date, e: b.end });
    const waitH = b.status !== 'pending' && b.handledAt && b.createdAt
      ? Math.round(((b.handledAt.toMillis() - b.createdAt.toMillis()) / 3600000) * 10) / 10 : '';
    return [b.date, dow(b.date), b.start, b.end, STATUS_LABEL[st] || st, b.req ? (b.req.type === 'edit' ? '수정 요청 중' : '취소 요청 중') : '',
      b.area, b.ownBus ? '본교차량' : '외부 임차', b.seats, b.count, b.destination, b.purpose,
      b.leader, b.staffCount, b.studentCount, b.total, b.applicantName, b.busText || '', b.hireMemo || '', b.note || '',
      b.handledBy ? (nameOf.get(b.handledBy) || '(삭제된 직원)') : '', dt(b.handledAt),
      waitH, b.reason || '', b.reqNote || '', dt(b.createdAt)];
  });

  // 월별 요약
  const sum = [['월', '운행(접수완료·운행완료)', '관내', '관외', '탑승 연인원', '승인대기', '반려', '취소', '평균 승인 시간(시간)']];
  for (let i = 0; i < 12; i += 1) {
    const ym = addMonths(`${y}-03`, i);
    const inM = list.filter((b) => b.date.startsWith(ym));
    const ok = inM.filter((b) => b.status === 'approved');
    const waits = inM.filter((b) => b.handledAt && b.createdAt && ['approved', 'rejected'].includes(b.status))
      .map((b) => (b.handledAt.toMillis() - b.createdAt.toMillis()) / 3600000);
    sum.push([`${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`, ok.length, ok.filter((b) => b.area === '관내').length,
      ok.filter((b) => b.area === '관외').length, ok.reduce((n, b) => n + (b.total || 0), 0),
      inM.filter((b) => b.status === 'pending').length, inM.filter((b) => b.status === 'rejected').length,
      inM.filter((b) => b.status === 'cancelled').length,
      waits.length ? Math.round((waits.reduce((a, b) => a + b, 0) / waits.length) * 10) / 10 : '']);
  }

  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.aoa_to_sheet([head, ...rows]);
  ws1['!cols'] = head.map((h) => ({ wch: ['목적지', '신청 목적', '기타 요청', '반려·취소 사유', '관리자 답변'].includes(h) ? 24 : Math.max(8, h.length * 2) }));
  ws1['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) };
  ws1['!freeze'] = { xSplit: 0, ySplit: 1 };
  XLSX.utils.book_append_sheet(wb, ws1, '배차 목록');
  const ws2 = XLSX.utils.aoa_to_sheet(sum);
  ws2['!cols'] = sum[0].map((h) => ({ wch: Math.max(10, h.length * 2) }));
  XLSX.utils.book_append_sheet(wb, ws2, '월별 요약');
  XLSX.writeFile(wb, `아이벗_배차_${session.school.name}_${y}학년도.xlsx`);
  return list.length;
}
