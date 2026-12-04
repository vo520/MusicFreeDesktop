/* 第342轮：快捷键清单与实际实现的一致性 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第342轮 快捷键表一致性');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  // 清单里的每一项都要有实现
  const sg = app.slice(app.indexOf('const SHORTCUT_GROUPS = ['), app.indexOf('/**\n * 快捷键速查页'));
  ck.ok(/空格.*播放 \/ 暂停/.test(sg), '清单含空格播放/暂停');
  ck.ok(/聚焦搜索框/.test(sg), '清单含 / 聚焦搜索');
  ck.ok(/关闭弹窗 \/ 面板 \/ 历史下拉/.test(sg), '清单含 Esc');
  ck.ok(/上一首/.test(sg) && /下一首/.test(sg), '清单含上/下一首');
  // 实现里确实有对应处理
  const kd = app.slice(app.indexOf('// ── 键盘快捷键'));
  ck.ok(/e\.key === "\/"/.test(kd), '实现了 /');
  ck.ok(/e\.key === "Escape"/.test(kd), '实现了 Escape');
  ck.ok(/e\.repeat\) return/.test(kd), '防长按重复');
  // 弹窗/菜单打开时让位
  ck.ok(/\$\("modal"\)[\s\S]{0,40}display !== "none"[\s\S]{0,20}return;/.test(kd), '弹窗打开时不响应');
  ck.ok(/ctxOpen/.test(kd), '右键菜单打开时不响应');
  // 快捷键页可筛选
  ck.ok(/shortcutSearch/.test(app), '有筛选框');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
