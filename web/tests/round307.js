/* 第307轮：加载更多 / 分页请求也走 api()（有超时） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第307轮 分页请求超时');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 分页加载用 api() 而非裸 fetch
  const rawFetch = [...app.matchAll(/await fetch\(/g)];
  for (const m of rawFetch) {
    const ctx = app.slice(Math.max(0, m.index - 100), m.index + 60);
    ck.ok(!/\/api\/(search|comment|toplist|recommend|latest)/.test(ctx) || /signal|AbortController/.test(ctx),
      '分页接口不裸用 fetch');
  }
  ck.ok(/await api\(/.test(app), '有 api() 调用');
  // 分页的 isEnd 信号
  ck.ok(/isEnd/.test(app), '分页有 isEnd 信号');
  ck.ok(/allEnd/.test(app), '搜索有 allEnd 分页信号');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
