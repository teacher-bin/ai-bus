// 하동 관내 학교 목록을 나이스(NEIS) 학교기본정보 API에서 받아 data/schools.json 으로 저장한다.
//
// 실행: 인증키를 환경변수로 넘긴다 (키를 파일이나 채팅에 적지 않는다)
//   PowerShell:  $env:NEIS_API_KEY = "발급받은키"; node scripts/fetch-schools.mjs
//   GitHub Actions: 저장소 Secrets 의 NEIS_API_KEY 를 사용 (.github/workflows/update-data.yml)
//
// 경상남도교육청(S10) 전체 학교를 받은 뒤, 관할조직명이 "하동교육지원청"인 학교만 남긴다.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const KEY = (process.env.NEIS_API_KEY || '').trim();
const OFFICE = 'S10'; // 경상남도교육청
const ORG = '하동교육지원청';
const PAGE = 1000;

if (!KEY) {
  console.error('NEIS_API_KEY 환경변수가 없습니다. 나이스 인증키를 환경변수로 넣어 실행해 주세요.');
  process.exit(1);
}
// 나이스 인증키는 영문·숫자로만 되어 있다. 안내 예시("여기에_본인_키")를 그대로 넣은 경우를 미리 잡는다.
if (!/^[A-Za-z0-9]+$/.test(KEY)) {
  console.error('NEIS_API_KEY 값이 인증키 모양(영문·숫자)이 아닙니다.');
  console.error('따옴표 안의 "여기에_본인_키" 부분을 나이스 오픈API에서 받은 실제 인증키로 바꿔 넣어 주세요.');
  process.exit(1);
}

async function page(index) {
  const url = new URL('https://open.neis.go.kr/hub/schoolInfo');
  url.search = new URLSearchParams({
    KEY, Type: 'json', pIndex: String(index), pSize: String(PAGE), ATPT_OFCDC_SC_CODE: OFFICE,
  });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`나이스 응답 오류: HTTP ${res.status}`);
  const data = await res.json();
  if (!data.schoolInfo) {
    const msg = data.RESULT?.MESSAGE || JSON.stringify(data).slice(0, 200);
    throw new Error(`나이스 응답 오류: ${msg}`);
  }
  const total = data.schoolInfo[0].head[0].list_total_count;
  return { total, rows: data.schoolInfo[1].row };
}

const KIND_ORDER = ['유치원', '초등학교', '중학교', '고등학교', '특수학교', '각종학교'];

// 네트워크를 쓴 뒤 process.exit() 를 부르면 Windows 의 Node 24 에서 "Assertion failed" 가 찍힌다.
// 그래서 오류가 나도 exitCode 만 정하고 스크립트가 스스로 끝나게 한다.
async function main() {
  const first = await page(1);
  let rows = first.rows;
  for (let i = 2; (i - 1) * PAGE < first.total; i += 1) {
    rows = rows.concat((await page(i)).rows);
  }

  const schools = rows
    .filter((r) => (r.JU_ORG_NM || '').trim() === ORG)
    .map((r) => ({
      code: r.SD_SCHUL_CODE,
      name: r.SCHUL_NM,
      kind: r.SCHUL_KND_SC_NM,
      address: (r.ORG_RDNMA || '').trim(),
      tel: (r.ORG_TELNO || '').trim(),
    }))
    .sort((a, b) => {
      const k = (KIND_ORDER.indexOf(a.kind) + 99) % 99 - (KIND_ORDER.indexOf(b.kind) + 99) % 99;
      return k || a.name.localeCompare(b.name, 'ko');
    });

  if (schools.length === 0) {
    throw new Error(`"${ORG}" 소속 학교를 찾지 못했습니다. 관할조직명 표기가 바뀌었는지 확인해 주세요.`);
  }

  const out = new URL('../data/schools.json', import.meta.url);
  await mkdir(new URL('.', out), { recursive: true });
  await writeFile(
    out,
    JSON.stringify({ updated: new Date().toISOString().slice(0, 10), source: 'NEIS schoolInfo', schools }, null, 2) + '\n',
  );
  console.log(`${ORG} 학교 ${schools.length}곳 저장 → ${fileURLToPath(out)}`);
}

try {
  await main();
} catch (err) {
  console.error(err.message);
  if (/인증키/.test(err.message)) console.error('→ 나이스 오픈API(open.neis.go.kr) 마이페이지에서 인증키를 다시 확인해 주세요.');
  process.exitCode = 1;
}
