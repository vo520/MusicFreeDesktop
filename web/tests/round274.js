/* 第274轮：桌面歌词窗解锁后面板恢复，且不顶开用户主动关闭的面板 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第274轮 锁定面板状态');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const s = dl.indexOf('function applyCfg()');
  const seg = dl.slice(s, s + 1600);
  ck.ok(/dataset\.hiddenByLock = "1"/.test(seg), '锁定时打「被锁定藏起」标记');
  ck.ok(/dataset\.hiddenByLock === "1"/.test(seg), '解锁时检查该标记');
  ck.ok(/delete panel\.dataset\.hiddenByLock/.test(seg), '恢复后清掉标记');
  ck.ok(/if \(cfg\.locked\) \{ panel\.style\.display = "none"/.test(seg), '锁定时隐藏面板');
  // 用户主动关闭的面板不被顶开：解锁分支必须要求 hiddenByLock 标记
  const unlockBranch = seg.slice(seg.indexOf('else if (panel.dataset.hiddenByLock'));
  ck.ok(unlockBranch.indexOf('hiddenByLock === "1"') >= 0, '解锁恢复有条件');
  ck.ok(!/else\s*\{\s*panel\.style\.display = "flex"/.test(seg), '没有无条件恢复显示');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
