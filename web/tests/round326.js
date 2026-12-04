/* 第326轮：滚动位置按视图保存与恢复（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第326轮 滚动位置回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 按视图记录
  ck.ok(/nav\.scrollByView = \{ \.\.\.\(nav\.scrollByView \|\| \{\}\), \[currentView\]: window\.scrollY \}/.test(app),
    '按视图记录滚动位置');
  // 恢复
  ck.ok(/nav\.scrollByView && nav\.scrollByView\[nav\.view\] != null/.test(app), '按视图取回位置');
  ck.ok(/window\.scrollTo\(0, targetY\)/.test(app), '恢复到原位置');
  // 用户操作中断回滚
  ck.ok(/const EVENTS = \["wheel", "touchstart", "pointerdown"\]/.test(app), '监听用户操作');
  ck.ok(/if \(aborted\) return;/.test(app), '中断后不再回滚');
  // 等加载完成
  ck.ok(/stillLoading && tries\+\+ < 40/.test(app), '等列表加载完再回滚');
  // 刷新时不恢复（恢复的是持久化的视图状态）
  ck.ok(/navRestoring/.test(app), '有恢复中标记');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
