/* 第318轮：本地音乐播放失败时的降级路径 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第318轮 本地播放失败降级');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 12000);
  const local = seg.slice(seg.indexOf('if (song._local) {'));
  ck.ok(/localPlayUrl\(song\)/.test(local), '本地歌走 localPlayUrl');
  ck.ok(/setAudioSource\(blobUrl\)/.test(local), 'blob URL 作为音源');
  ck.ok(/safePlay\(\)/.test(local), '本地歌直接播放');
  ck.ok(/catch \(err\)/.test(local), '本地读取失败被捕获');
  ck.ok(/setPlayLoading\(false\)/.test(local), '失败时结束 loading');
  ck.ok(/showPlayError\("本地文件读取失败/.test(local), '失败文案说清是本地文件');
  // 不能走插件解析
  // 本地歌必须在 resolveMediaUrl 之前 return（提前返回，不走插件解析）
  const localEnd = local.indexOf('const r = await resolveMediaUrl(song);');
  ck.ok(localEnd > 0, '找到 resolveMediaUrl 调用点');
  ck.ok(!/resolveMediaUrl\(song\)/.test(local.slice(0, localEnd)), '本地歌在插件解析前就 return');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
