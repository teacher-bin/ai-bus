# 아이·벗(AI·BUS) — 하동 통학버스 배차정보시스템

경상남도하동교육지원청 관내 학교 교직원이 현장체험학습 등 외부 활동에 통학버스를 신청하고,
운전주무관이 신청을 승인·관리하며, 모두가 같은 운행 현황을 공유하는 웹 서비스입니다.

- 화면: GitHub Pages (HTML/CSS/JavaScript, 빌드 도구 없음)
- 로그인·데이터: Firebase Authentication(구글) + Cloud Firestore(서울 리전)

## 폴더 구성

| 경로 | 내용 |
|---|---|
| `index.html` | 진입점 |
| `assets/css/` | 디자인 토큰, 기본·컴포넌트·배치·화면별 스타일 |
| `assets/js/` | 앱 시작(`app.js`), Firebase 초기화, 로그인, 화면 틀, 화면별 코드 |
| `firestore.rules` | Firestore 보안 규칙 (권한 검사의 핵심) |
| `tests/rules/` | 보안 규칙 자동 테스트 |
| `scripts/` | 로컬 개발 서버, 데이터 수집 스크립트 |

## 내 PC에서 실행

필요한 것: Node.js 20 이상

```powershell
npm install
npm run dev
```

- 브라우저에서 `http://localhost:5173` 접속 (구글 로그인은 `localhost` 주소에서만 동작, `127.0.0.1` 사용 안 함)
- 로그인 없이 화면 뼈대만 보려면 `http://localhost:5173/?preview` (내 PC에서만 동작)

## 보안 규칙 테스트·배포

필요한 것: Firebase CLI, Java(JDK) 25 이상

```powershell
npm run test:rules     # 에뮬레이터에서 규칙 테스트 (실제 데이터에 영향 없음)
                       # Windows 사용자 이름이 한글이어도 동작하도록 영문 임시 폴더를 자동 지정함
npm run deploy:rules   # 테스트 통과 후 실제 프로젝트에 규칙 배포
```

## 보안 참고

- `assets/js/firebase.js`의 Firebase 설정값은 브라우저에 공개되는 값입니다. 데이터 보호는 보안 규칙이 담당합니다.
- 공휴일·나이스 API 인증키 같은 비밀 값은 저장소에 넣지 않고 GitHub Secrets에만 둡니다.
