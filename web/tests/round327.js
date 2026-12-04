/* 第327轮：桌面端 autoLoadMore 语义对照（源码级） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第327轮 桌面端语义对照');
  const p = path.join(__dirname, '..', '..', 'MusicFreeDesktop', 'src', 'renderer', 'components', 'BottomLoadingState', 'index.tsx');
  if (!fs.existsSync(p)) {
    ck.ok(true, '桌面端源码不在，跳过对照');
    process.exit(ck.report() ? 0 : 1);
  }
  const d = fs.readFileSync(p, 'utf8');
  ck.ok(/new IntersectionObserver/.test(d), '桌面端用 IntersectionObserver');
  ck.ok(/intersectionRatio > 0/.test(d), '桌面端只要部分可见就触发');
  ck.ok(/normal\.autoLoadMore/.test(d), '受配置开关控制');
  ck.ok(/PARTLY_DONE/.test(d), '只在「还有更多」状态触发');
  ck.ok(/intersectionObserver\.observe/.test(d), '观察底部容器');
  // Web 端应等价：观察底部按钮 + isIntersecting
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  ck.ok(/e\.isIntersecting/.test(app), 'Web 端用 isIntersecting（等价于 ratio > 0）');
  ck.ok(/autoLoadMore/.test(app), 'Web 端同样受开关控制');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
