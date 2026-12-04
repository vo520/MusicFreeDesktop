/* 第373轮：榜单详情的分页（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第373轮 榜单分页回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function loadMoreToplist(');
  const seg = app.slice(s, s + 2200);
  ck.ok(/if \(!paging \|\| paging\.loading \|\| paging\.isEnd\) return;/.test(seg), '并发与到底守卫');
  ck.ok(/isViewStale\(vt\) \|\| toplistPaging !== paging/.test(seg), '竞态守卫');
  ck.ok(/freshPagedItems\(paging\.songs, r\.data\)/.test(seg), '去重追加');
  ck.ok(/paging\.isEnd = pagedEnd\(r, more\.length\)/.test(seg), '到底判定');
  ck.ok(/setCurrentList\(paging\.songs\)/.test(seg), '同步播放队列');
  ck.ok(/renderToplistDetail\(paging\.list/.test(seg), '重绘详情');
  ck.ok(/finally[\s\S]{0,80}paging\.loading = false/.test(seg), 'finally 解锁');
  // 详情页的返回按钮指向榜单广场
  const d = app.slice(app.indexOf('function renderToplistDetail('), app.indexOf('function renderToplistDetail(') + 1500);
  ck.ok(/onclick="loadToplists\(\)"/.test(d), '返回榜单广场');
  ck.ok(/← 返回榜单广场/.test(d), '返回文案');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
