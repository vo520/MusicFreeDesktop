/* 第303轮：超时后旧请求的结果不能污染当前播放 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第303轮 超时后令牌守卫');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // playToken 在切歌时递增
  ck.ok(/const token = \+\+playToken/.test(app), '切歌递增 playToken');
  // 超时抛错后，playIndex 的 catch 里要校验 token
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 9000);
  ck.ok(/catch \(e\) \{[\s\S]{0,120}if \(token !== playToken\) return;/.test(seg), '超时抛错后校验 token');
  // 本地播放的 catch：读 Blob 失败时 token 已校验过（await 之后），失败路径直接收尾
  ck.ok(/catch \(err\)/.test(seg), '本地播放有 catch');
  ck.ok(/setPlayLoading\(false\)[\s\S]{0,120}showPlayError/.test(seg), '本地失败先收尾再提示');
  // 超时错误不会把 UI 留在 loading
  ck.ok(/setPlayLoading\(false\)/.test(seg), '异常路径结束 loading');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
