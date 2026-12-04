/* 第311轮：openLocalDb 必须处理 onblocked 与 versionchange */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第311轮 IndexedDB 阻塞处理');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function openLocalDb(');
  const seg = app.slice(s, s + 1800);
  // onblocked：不处理的话 Promise 永不 resolve
  ck.ok(/req\.onblocked = \(\) => resolve\(null\)/.test(seg), '处理 onblocked（升级被挡时快速失败）');
  ck.ok(/req\.onerror = \(\) => resolve\(null\)/.test(seg), '处理 onerror');
  // versionchange：别的标签页升级时本连接失效
  ck.ok(/onversionchange/.test(seg), '处理 versionchange');
  ck.ok(/localDb\.close\(\)/.test(seg), '失效时关闭连接');
  ck.ok(/localDb = null/.test(seg), '失效后清空缓存引用');
  // 不能有永挂的分支
  ck.ok(!/req\.onupgradeneeded[\s\S]{0,400}resolve\(localDb\)/.test(seg), 'upgrade 不提前 resolve');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
