/* 第310轮：删除本地音乐时必须复位当前播放状态 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第310轮 删除本地音乐复位播放');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function deleteLocalTrack(');
  const seg = app.slice(s, s + 2600);
  // 识别「正在播的就是被删的这首」
  ck.ok(/currentSong && currentSong\._local/.test(seg), '识别当前播放的是本地歌');
  ck.ok(/playingKey === key/.test(seg), '判断是否就是被删的那首');
  // 复位动作
  ck.ok(/audio\.pause\(\)/.test(seg), '停止播放');
  ck.ok(/stopMse\(\)/.test(seg) && /stopHls\(\)/.test(seg), '清理 MSE/HLS');
  ck.ok(/audio\.removeAttribute\("src"\)/.test(seg), '移除 src');
  ck.ok(/currentSong = null/.test(seg), '清空 currentSong');
  ck.ok(/currentIndex = -1/.test(seg), '清空 currentIndex');
  ck.ok(/resetPlayerUI\(\)/.test(seg), '复位播放条');
  ck.ok(/playlist = playlist\.filter/.test(seg), '从队列移除该曲');
  ck.ok(/window\.__songs = playlist/.test(seg), '同步窗口歌曲');
  ck.ok(/broadcastDesktopLyric\(true\)/.test(seg), '广播歌词清空');
  // 非当前播放的歌不应影响播放
  ck.ok(/if \(playingKey && playingKey === key\)/.test(seg), '只处理当前播放的那首');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
