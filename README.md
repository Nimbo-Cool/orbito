# 好友雷達（Zenly 風格好友定位）

Expo SDK 58 + Firebase（免費 Spark 方案即可）。Android 優先。

- 地圖：OpenFreeMap（免金鑰、免綁信用卡）
- 好友：邀請碼互加（24 小時、5 人），長按好友可移除
- 頭像（emoji＋顏色）、電量、充電中、最後更新時間
- 背景定位：省電（約 10 分鐘）／標準（約 3 分鐘）；開著 App 時約 20 秒
- 隱身模式、App 內刪除資料

## 1. 你要填的 Firebase 設定（約 10 分鐘）

1. https://console.firebase.google.com 新增專案（Analytics 可以關）
2. **Authentication** → 登入方式 → 開啟「匿名」
3. **Firestore Database** → 建立資料庫（地區選 asia-east1）
4. Firestore → 規則 → 貼上本資料夾的 `firestore.rules` → 發布
5. 專案設定 → 一般 → 新增「網頁」應用程式 → 把 `firebaseConfig` 貼進 `src/firebaseConfig.ts`
6. 隱私權頁：`web/privacy.html` 最下面填聯絡信箱，放到 Firebase Hosting 或 GitHub Pages，拿到網址

> 匿名帳號存在手機裡，App 被刪掉重裝會變成新帳號，要重新加好友。

## 2. 打包

### A. GitHub 雲端打包（不用自己編譯）

1. 把整個資料夾推到私人 repo
2. GitHub → Actions → 「打包 Android」→ Run workflow
3. 跑完到該次執行頁面最下面下載 `friendradar-android`，裡面有 APK 和 AAB

沒設金鑰時用 debug 簽章，APK 可以直接裝；要上 Google Play 請先做「3. 上傳金鑰」。

### B. 本機編譯（跟神奇寶帳一樣）

```
npm install
npx expo prebuild -p android
cd android
gradlew assembleRelease
```

APK 在 `android/app/build/outputs/apk/release/`，AAB 用 `gradlew bundleRelease`。

## 3. 上傳金鑰（只做一次，檔案和密碼自己保管好）

```
keytool -genkeypair -v -keystore friendradar-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

- 雲端打包：repo → Settings → Secrets and variables → Actions，新增
  `FR_UPLOAD_KEYSTORE_B64`（jks 檔轉 base64）、`FR_UPLOAD_STORE_PASSWORD`、`FR_UPLOAD_KEY_ALIAS`（upload）、`FR_UPLOAD_KEY_PASSWORD`
- 本機：同樣四個名稱寫進 `%USERPROFILE%\.gradle\gradle.properties`（STORE_FILE 寫 jks 的完整路徑）

## 4. 上架 Google Play 內部測試

1. Play Console → 建立應用程式（名稱、免費）
2. **應用程式內容**要填完：
   - 隱私權政策：貼第 1 步的網址
   - 資料安全性：收集「精確位置」和「使用者 ID」，用途都選「應用程式功能」；傳輸有加密；可在 App 內刪除資料
   - **位置權限聲明（背景定位）**：
     - 核心功能說明：讓使用者把即時位置分享給自己用邀請碼加入的好友，App 關閉時也能更新
     - 示範影片（30 秒內，上傳 YouTube 不公開）：開 App → 跳出「背景位置分享」說明 → 按同意 → 系統權限選「一律允許」→ 關掉 App → 另一支手機地圖上的位置有更新
   - **前景服務聲明**：類型選「位置」，用同一支影片，說明通知列會一直顯示「好友雷達分享中」
3. 測試 → 內部測試 → 建立版本 → 上傳 AAB → 加入測試人員 Email 名單
4. 把「加入測試」連結傳給朋友

App 裡的「背景位置分享」說明畫面就是 Google 要求的明確揭露，不要拿掉。
每次更新記得把 `app.json` 的 `versionCode` 加 1。

## 5. 免費額度

Firestore 免費每天 2 萬次寫入。標準模式一人一天約 480 次，開著 App 再多一些，10 個朋友以內很夠。

## 測安全規則（選用）

```
cd rules-test
npm i firebase-tools @firebase/rules-unit-testing firebase
npx firebase emulators:exec --only firestore --project demo-fr "node rules.test.mjs"
```
