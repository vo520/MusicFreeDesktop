/* 第360轮：切歌时评论面板必须跟随新歌 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第360轮 评论面板切歌跟随');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // playIndex 里要触发重载
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 3000);
  ck.ok(/if \(commentState && commentPanelOpen\(\)\) reloadCommentsForSong\(song\);/.test(seg),
    '切歌时触发评论重载');
  ck.ok(/currentSong = song;/.test(seg), '在 currentSong 赋值之后');
  // 重载函数
  const r = app.indexOf('function reloadCommentsForSong(');
  ck.ok(r > 0, '有 reloadCommentsForSong');
  const rseg = app.slice(r, r + 900);
  ck.ok(/commentSong"\)\.textContent = song\.title/.test(rseg), '更新面板标题');
  ck.ok(/commentList"\)\.innerHTML = ""/.test(rseg), '清空旧评论');
  ck.ok(/commentFooter"\)\.innerHTML = ""/.test(rseg), '清空底部状态');
  ck.ok(/commentState = \{ song, page: 1, isEnd: false, loading: false, items: \[\] \}/.test(rseg), '重建状态');
  ck.ok(/loadComments\(\)/.test(rseg), '重新加载');
  // 面板开着的判断
  ck.ok(/function commentPanelOpen\(\)/.test(app), '有 commentPanelOpen');
  const p = app.slice(app.indexOf('function commentPanelOpen('), app.indexOf('function commentPanelOpen(') + 400);
  ck.ok(/classList\.contains\("open"\)/.test(p), '按 open 类判断');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
