/* 第356轮：音源能力标签与实测状态（回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第356轮 音源能力标签回归');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderSources(');
  const seg = app.slice(s, s + 4000);
  // 能力标签
  ck.ok(/methods\.includes\("getMediaSource"\)/.test(seg), '识别可播放源');
  ck.ok(/仅搜索\/歌词，无播放源/.test(seg), '有「无播放源」标签');
  ck.ok(/role="checkbox"/.test(seg), '音源项是 role=checkbox');
  ck.ok(/aria-checked="\$\{enabled\}"/.test(seg), '有 aria-checked');
  // 实测状态三态
  ck.ok(/dot-ok/.test(seg) && /dot-fail/.test(seg) && /dot-empty/.test(seg), '三种状态点');
  ck.ok(/实测有结果/.test(seg) && /实测失效/.test(seg) && /该关键词无结果/.test(seg), '三种状态文案');
  // 失败计数：累计 3 次才剔除
  ck.ok(/function markSourceFail\(/.test(app), '有失败计数函数');
  ck.ok(/< 3|>= 3/.test(app), '失败有次数阈值');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
