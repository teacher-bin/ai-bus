// 관내 학교의 학사일정을 나이스(NEIS) 학사일정 API에서 받아 data/schedules/{학교코드}.json 으로 저장한다.
// (지난달 1일 ~ 13개월 뒤, data/schools.json 의 모든 학교)
//
// 실행: 학교 목록과 같은 나이스 인증키를 쓴다.
//   PowerShell:  $env:NEIS_API_KEY = "발급받은키"; node scripts/fetch-schedules.mjs
//   GitHub Actions: 저장소 Secrets 의 NEIS_API_KEY 를 사용
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const KEY = (process.env.NEIS_API_KEY || '').trim();
const OFFICE = 'S10'; // 경상남도교육청
const SKIP = /토요휴업일/;

const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

if (!KEY) {
  console.error('NEIS_API_KEY 환경변수가 없습니다. 나이스 인증키를 환경변수로 넣어 실행해 주세요.');
  process.exitCode = 1;
} else if (!/^[A-Za-z0-9]+$/.test(KEY)) {
  console.error('NEIS_API_KEY 값이 인증키 모양(영문·숫자)이 아닙니다. "발급받은키" 부분을 실제 인증키로 바꿔 넣어 주세요.');
  process.exitCode = 1;
} else {
  try {
    await main();
  } catch (err) {
    console.error(err.message);
    if (/인증키/.test(err.message)) console.error('→ 나이스 오픈API(open.neis.go.kr) 마이페이지에서 인증키를 다시 확인해 주세요.');
    process.exitCode = 1;
  }
}

async function schedule(code, from, to) {
  const url = new URL('https://open.neis.go.kr/hub/SchoolSchedule');
  url.search = new URLSearchParams({
    KEY, Type: 'json', pIndex: '1', pSize: '1000',
    ATPT_OFCDC_SC_CODE: OFFICE, SD_SCHUL_CODE: code, AA_FROM_YMD: from, AA_TO_YMD: to,
  });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`나이스 응답 오류: HTTP ${res.status}`);
  const data = await res.json();
  if (!data.SchoolSchedule) {
    if (data.RESULT?.CODE === 'INFO-200') return []; // 해당하는 데이터 없음
    throw new Error(`나이스 응답 오류: ${data.RESULT?.MESSAGE || JSON.stringify(data).slice(0, 200)}`);
  }
  return data.SchoolSchedule[1].row;
}

async function main() {
  const { schools } = JSON.parse(await readFile(new URL('../data/schools.json', import.meta.url), 'utf8'));
  const now = new Date();
  const from = ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const to = ymd(new Date(now.getFullYear(), now.getMonth() + 13, 0));
  const dir = new URL('../data/schedules/', import.meta.url);
  await mkdir(dir, { recursive: true });

  let total = 0;
  for (const s of schools) {
    const rows = await schedule(s.code, from, to);
    const items = rows
      .filter((r) => r.EVENT_NM && !SKIP.test(r.EVENT_NM))
      .map((r) => ({
        date: `${r.AA_YMD.slice(0, 4)}-${r.AA_YMD.slice(4, 6)}-${r.AA_YMD.slice(6, 8)}`,
        name: r.EVENT_NM.trim(),
        kind: (r.SBTR_DD_SC_NM || '').trim() === '해당없음' ? '행사' : (r.SBTR_DD_SC_NM || '').trim(),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
    await writeFile(new URL(`${s.code}.json`, dir), JSON.stringify({
      updated: new Date().toISOString().slice(0, 10), school: s.name, items,
    }, null, 2) + '\n');
    total += items.length;
    console.log(`${s.name}: ${items.length}건`);
  }
  console.log(`학교 ${schools.length}곳 학사일정 ${total}건 저장 → ${fileURLToPath(dir)}`);
}
