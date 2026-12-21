// Firebase 초기화
// 아래 설정값은 모든 사용자의 브라우저로 전달되는 공개 정보다.
// 데이터 보호는 Firestore 보안 규칙(firestore.rules)이 담당한다.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  connectFirestoreEmulator,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyC8v209_49igA1mIsEai093-AT_Kz4ME2o',
  authDomain: 'ai-bus-8635c.firebaseapp.com',
  projectId: 'ai-bus-8635c',
  storageBucket: 'ai-bus-8635c.firebasestorage.app',
  messagingSenderId: '110820747926',
  appId: '1:110820747926:web:40c22a1c6a271df3b870b7',
};

// 내 PC에서 주소에 ?emu 를 붙이면 실제 Firebase 대신 에뮬레이터(npm run emu)에 연결한다.
// 실제 데이터·계정에는 전혀 영향이 없다. 배포 주소에서는 동작하지 않는다.
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
export const isEmu = isLocal && new URLSearchParams(location.search).has('emu');

const emuConfig = {
  apiKey: 'demo-key',
  authDomain: 'demo-hadong-bus.firebaseapp.com',
  projectId: 'demo-hadong-bus',
  appId: 'demo-app',
};

export const app = initializeApp(isEmu ? emuConfig : firebaseConfig);

export const auth = getAuth(app);
auth.languageCode = 'ko';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// 브라우저 캐시를 켜서 같은 데이터를 다시 읽을 때 무료 읽기 한도를 아낀다.
export const db = initializeFirestore(app, {
  localCache: isEmu
    ? memoryLocalCache()
    : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

if (isEmu) {
  connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, 'localhost', 8080);
}

// 현재 주소 체계를 유지한 채 앱 주소를 만든다 (?emu 유지)
export function appUrl(hash = '') {
  return `${location.origin}${location.pathname}${isEmu ? '?emu' : ''}${hash}`;
}
