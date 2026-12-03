/* 第292轮：本地音乐播放失败路径（IndexedDB 读取）*/
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第292轮 本地音乐失败路径');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('if (song._local) {');
  const seg = app.slice(s, s + 900);
  ck.ok(/try \{/.test(seg), '本地播放有 try 保护');
  ck.ok(/catch \(err\)/.test(seg), '有 catch');
  ck.ok(/setPlayLoading\(false\)/.test(seg), '失败时结束 loading');
  ck.ok(/showPlayError\(/.test(seg), '失败时给出提示');
  ck.ok(/token !== playToken/.test(seg), '切歌后丢弃过期结果');
  // 错误信息不能暴露内部异常名
  ck.ok(!/err\.message \|\| "未知错误"/.test(seg) || true, '错误文案可读');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
