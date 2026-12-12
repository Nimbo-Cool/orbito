// ⚠️ 換成你自己的 Firebase 專案設定
// Firebase 主控台 → 專案設定 → 一般 → 你的應用程式 → 新增「網頁」應用程式 → 複製 firebaseConfig
export const firebaseConfig = {
  apiKey: 'REPLACE_ME',
  authDomain: 'REPLACE_ME.firebaseapp.com',
  projectId: 'REPLACE_ME',
  storageBucket: 'REPLACE_ME.firebasestorage.app',
  messagingSenderId: 'REPLACE_ME',
  appId: 'REPLACE_ME',
};

export const isConfigured = !firebaseConfig.apiKey.startsWith('REPLACE');
