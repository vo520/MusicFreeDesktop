/* 第275轮：两个独立窗口的跨窗口通信归属校验（不回归） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第275轮 跨窗口归属校验');
  const dl = fs.readFileSync(path.join(__dirname, '..', 'public', 'desktop-lyric.js'), 'utf8');
  const mini = fs.readFileSync(path.join(__dirname, '..', 'public', 'mini-window.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

  for (const [name, src] of [['desktop-lyric', dl], ['mini-window', mini]]) {
    ck.ok(/msg\.from !== FROM/.test(src), name + ' 过滤其他主窗口的消息');
    ck.ok(/postMessage\(\{ \.\.\.msg, from: FROM \}\)/.test(src), name + ' 发消息带 from 归属');
    ck.ok(/new URLSearchParams\(location\.search\)\.get\("from"\)/.test(src), name + ' 从 URL 取主窗 ID');
    ck.ok(/type === "bye"/.test(src), name + ' 处理主窗关闭通知');
    ck.ok(/send\(\{ type: "hello" \}\)/.test(src), name + ' 打开时主动打招呼');
  }
  // 主窗侧
  ck.ok(/msg\.from !== MINI_TAB_ID/.test(app), '主窗过滤非本实例消息');
  ck.ok(/if \(!dlWindow \|\| dlWindow\.closed\) return;/.test(app), '控制命令校验主窗持有弹窗引用');
  ck.ok(/if \(!miniWindow \|\| miniWindow\.closed\) return;/.test(app), '迷你命令同样校验引用');
  // 窗口不自己维护播放状态
  ck.ok(/type: "command"/.test(dl) && /type: "command"/.test(mini), '窗口只发控制命令');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
