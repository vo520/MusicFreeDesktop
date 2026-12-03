/* 第285轮：播放失败时「解析中」状态必须结束（不会永久卡住） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第285轮 解析中状态收敛');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('async function playIndex(');
  const seg = app.slice(s, s + 9000);
  // 进入解析前设 loading
  ck.ok(/setPlayLoading\(true\)/.test(seg), '解析前进入 loading 态');
  // 每条出口都要收尾
  const exits = seg.split(/setPlayLoading\(false\)/).length - 1;
  ck.ok(exits >= 4, 'loading 有多条收尾出口', String(exits));
  // token 守卫：过期结果不能改 UI
  ck.ok(/if \(token !== playToken\) return;/.test(seg), '过期结果直接返回');
  // 错误出口要显示错误态
  ck.ok(/showPlayError\(/.test(seg), '失败时显示错误提示');
  ck.ok(/setTrialPanelTitle\("failed"\)/.test(seg), '失败时面板标题改为失败');
  ck.ok(/trialPanel["']\)?\.style\.display = "block"/.test(seg) || /\$\("trialPanel"\)\.style\.display = "block"/.test(seg), '失败时显示面板');
  // 失败后要能换源
  ck.ok(/findAlternatives\(song, token, true\)/.test(seg), '失败后触发自动换源');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
