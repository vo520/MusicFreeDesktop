/* 第347轮：主题与强调色的应用（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第347轮 主题回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/let themeMode = loadJSON\(THEME_KEY, "auto"\)/.test(app), '主题加载');
  ck.ok(/applyTheme|data-theme/.test(app), '主题应用到 DOM');
  ck.ok(/matchMedia\("\(prefers-color-scheme: dark\)"\)/.test(app), '跟随系统');
  ck.ok(/let accent = loadJSON\("mf_accent", "orange"\)/.test(app), '强调色加载');
  ck.ok(/ACCENTS\.some/.test(app), '强调色校验');
  ck.ok(/saveJSON\("mf_accent", accent\)/.test(app), '强调色保存');
  // 主题切换要持久化
  ck.ok(/saveJSON\(THEME_KEY/.test(app), '主题保存');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
