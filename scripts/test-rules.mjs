// 보안 규칙 테스트 실행기
// Firestore 에뮬레이터(Java)는 임시 폴더 경로에 한글 등 영문 외 문자가 있으면
// 내부 연결을 열지 못하고 멈춘다(Windows 사용자 이름이 한글인 경우).
// 그래서 영문 경로의 임시 폴더를 Java에 알려 준 뒤 테스트를 실행한다.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = { ...process.env };

if (!/^[\x20-\x7e]*$/.test(tmpdir())) {
  const base = process.platform === 'win32' ? 'C:\\Users\\Public' : '/tmp';
  const dir = join(base, 'hadong-bus-tmp');
  mkdirSync(dir, { recursive: true });
  const opt = `-Djdk.net.unixdomain.tmpdir=${dir}`;
  env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, opt].filter(Boolean).join(' ');
}

const cmd =
  'firebase emulators:exec --only firestore --project demo-hadong-bus "node --test --test-concurrency=1 tests/rules/*.test.mjs"';

const child = spawn(cmd, { stdio: 'inherit', shell: true, env });
child.on('exit', (code) => process.exit(code ?? 1));
