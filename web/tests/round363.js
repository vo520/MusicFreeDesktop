/* 第363轮：评论的竞态守卫（切歌后旧响应不落盘） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第363轮 评论竞态守卫');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadComments(');
  const seg = app.slice(s, s + 3000);
  ck.ok(/const st = commentState;/.test(seg), '捕获发起时的状态对象');
  ck.ok(/if \(!st \|\| st\.loading\) return;/.test(seg), '并发守卫');
  ck.ok(/if \(commentState !== st\) return;/.test(seg), '过期响应不落盘');
  ck.ok(/finally[\s\S]{0,140}st\.loading = false/.test(seg), 'finally 解锁');
  // 切歌后 st 是新对象，旧请求的 st !== commentState → 被丢弃
  ck.ok(/commentState = \{ song, page: 1/.test(app), '切歌时重建状态对象');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
