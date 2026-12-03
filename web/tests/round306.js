/* 第306轮：独立窗口与主窗的播放态同步（超时后也要同步） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第306轮 独立窗口同步回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const mini = fs.readFileSync(path.join(__dirname, '..', 'public', 'mini-window.js'), 'utf8');
  // 主窗推送
  ck.ok(/function miniState\(/.test(app), '有 miniState');
  ck.ok(/function desktopLyricState\(/.test(app), '有 desktopLyricState');
  ck.ok(/broadcastMini\(/.test(app), '有广播函数');
  // 切歌时清歌词快照并广播
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 2000);
  ck.ok(/lrcLines = \[\]/.test(seg), '切歌清空歌词');
  ck.ok(/broadcastDesktopLyric\(true\)/.test(seg), '切歌立即广播');
  // 播放态变化也要广播
  ck.ok(/audio\.onplay = \(\) => \{/.test(app) || /playerState = "playing"/.test(app), '播放态变化有处理');
  // 窗口侧只渲染收到的状态
  ck.ok(/state\.playing/.test(dl) && /state\.playing/.test(mini), '窗口渲染播放态');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
