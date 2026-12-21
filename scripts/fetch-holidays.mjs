// 공휴일을 공공데이터포털 "한국천문연구원 특일 정보" API에서 받아 data/holidays.json 으로 저장한다.
// (대체공휴일·임시공휴일 포함, 올해와 내년)
//
// 실행: 인증키를 환경변수로 넘긴다 (키를 파일이나 채팅에 적지 않는다)
//   PowerShell:  $env:HOLIDAY_API_KEY = "발급받은키"; node scripts/fetch-holidays.mjs
//   GitHub Actions: 저장소 Secrets 의 HOLIDAY_API_KEY 를 사용
//
// 공공데이터포털은 "일반 인증키(Encoding)"와 "(Decoding)" 두 가지를 준다. 어느 쪽을 넣어도 된다.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

let KEY = (process.env.HOLIDAY_API_KEY || '').trim();
const API = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo';

if (!KEY) {
  console.error('HOLIDAY_API_KEY 환경변수가 없습니다. 공공데이터포털 인증키를 환경변수로 넣어 실행해 주세요.');
  process.exitCode = 1;
} else if (/[^\x21-\x7e]/.test(KEY)) {
  console.error('HOLIDAY_API_KEY 값이 인증키 모양이 아닙니다. "발급받은키" 부분을 실제 인증키로 바꿔 넣어 주세요.');
  process.exitCode = 1;
} else {
  if (KEY.includes('%')) KEY = decodeURIComponent(KEY); // Encoding 키 → 원래 키로 (주소에 넣을 때 다시 인코딩된다)
  try {
    await main();
  } catch (err) {
    console.error(err.message);
    if (/KEY|인증/i.test(err.message)) {
      console.error('→ 공공데이터포털(data.go.kr) 마이페이지에서 "특일 정보" 활용신청이 승인됐는지, 인증키가 맞는지 확인해 주세요.');
      console.error('  (승인 직후에는 키가 반영되기까지 1시간쯤 걸릴 수 있습니다.)');
    }
    process.exitCode = 1;
  }
}

async function month(year, m) {
  const url = new URL(API);
  url.search = new URLSearchParams({
    serviceKey: KEY, solYear: String(year), solMonth: String(m).padStart(2, '0'), _type: 'json', numOfRows: '50',
  });
  const res = await fetch(url);
  const text = await res.text();
  if (text.trim().startsWith('<')) {
    // 인증 오류 등은 json 을 요청해도 XML 로 온다
    const msg = text.match(/<returnAuthMsg>([^<]*)/)?.[1] || text.match(/<resultMsg>([^<]*)/)?.[1] || text.slice(0, 120);
    throw new Error(`공휴일 API 오류: ${msg}`);
  }
  const data = JSON.parse(text);
  const auth = data.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (auth) throw new Error(`공휴일 API 인증 오류: ${auth.returnAuthMsg || auth.errMsg}`);
  if (!res.ok) throw new Error(`공휴일 API 오류: HTTP ${res.status}`);
  const header = data.response?.header;
  if (header && header.resultCode !== '00') throw new Error(`공휴일 API 오류: ${header.resultMsg}`);
  const item = data.response?.body?.items?.item;
  if (!item) return [];
  return Array.isArray(item) ? item : [item];
}

async function main() {
  const year = new Date().getFullYear();
  const holidays = {};
  for (const y of [year, year + 1]) {
    for (let m = 1; m <= 12; m += 1) {
      for (const it of await month(y, m)) {
        if (it.isHoliday !== 'Y') continue;
        const s = String(it.locdate);
        const date = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
        holidays[date] = holidays[date] ? `${holidays[date]}·${it.dateName}` : it.dateName;
      }
    }
  }
  const count = Object.keys(holidays).length;
  if (count < 10) throw new Error(`공휴일이 ${count}건밖에 없습니다. API 응답을 확인해 주세요.`);

  const out = new URL('../data/holidays.json', import.meta.url);
  await mkdir(new URL('.', out), { recursive: true });
  await writeFile(out, JSON.stringify({
    updated: new Date().toISOString().slice(0, 10),
    source: '한국천문연구원 특일 정보',
    holidays: Object.fromEntries(Object.entries(holidays).sort()),
  }, null, 2) + '\n');
  console.log(`공휴일 ${count}일(${year}~${year + 1}년) 저장 → ${fileURLToPath(out)}`);
}
