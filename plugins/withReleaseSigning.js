// 正式簽章：有設定上傳金鑰就用它簽 release；沒設定就沿用 debug 簽章（可直接安裝測試）
// 金鑰資訊從環境變數或 ~/.gradle/gradle.properties 讀：
//   FR_UPLOAD_STORE_FILE / FR_UPLOAD_STORE_PASSWORD / FR_UPLOAD_KEY_ALIAS / FR_UPLOAD_KEY_PASSWORD
const { withAppBuildGradle } = require('expo/config-plugins');

const BLOCK = `
    def frProp = { String k -> System.getenv(k) ?: (project.findProperty(k) ?: null) }
    if (frProp('FR_UPLOAD_STORE_FILE')) {
        signingConfigs {
            upload {
                storeFile file(frProp('FR_UPLOAD_STORE_FILE'))
                storePassword frProp('FR_UPLOAD_STORE_PASSWORD')
                keyAlias frProp('FR_UPLOAD_KEY_ALIAS')
                keyPassword frProp('FR_UPLOAD_KEY_PASSWORD')
            }
        }
        buildTypes.release.signingConfig = signingConfigs.upload
    }
`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.contents.includes('FR_UPLOAD_STORE_FILE')) return c;
    // 插在 android { ... } 區塊結尾，讓它蓋過模板裡 release 用 debug 簽章的設定
    const src = c.modResults.contents;
    const start = src.indexOf('\nandroid {');
    if (start < 0) throw new Error('withReleaseSigning: 找不到 android 區塊');
    let depth = 0;
    for (let i = src.indexOf('{', start); i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) {
        c.modResults.contents = src.slice(0, i) + BLOCK + src.slice(i);
        return c;
      }
    }
    throw new Error('withReleaseSigning: android 區塊沒有結尾');
  });
};
