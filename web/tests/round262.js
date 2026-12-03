/* 第262轮：队列清空与播放条复位 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第262轮 队列清空复位');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('$("queueClear").onclick');
  const seg = app.slice(s, s + 900);
  ck.ok(/playlist = \[\]/.test(seg), '队列清空');
  ck.ok(/window\.__songs = \[\]/.test(seg), '窗口歌曲同步清空');
  ck.ok(/currentIndex = -1/.test(seg), '当前索引复位');
  ck.ok(/currentSong = null/.test(seg), '当前歌曲复位');
  ck.ok(/shuffleHistory = \[\]/.test(seg), '随机历史复位');
  ck.ok(/clearQueueSelection\(\)/.test(seg), '多选复位');
  ck.ok(/resetPlayerUI\(\)/.test(seg), '播放条复位');
  ck.ok(/audio\.pause\(\)/.test(seg), '停止播放');
  ck.ok(/stopMse\(\)/.test(seg) && /stopHls\(\)/.test(seg), '停止 MSE/HLS');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
