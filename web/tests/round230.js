/* 第230轮：插件存储写失败不冒泡、内存与磁盘不分叉 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第230轮 插件存储写入健壮性');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const s = src.indexOf('function saveStorage(');
  const e = src.indexOf('\nconst pluginStorage', s);
  const seg = src.slice(s, e);
  ck.ok(/try \{/.test(seg), 'saveStorage 有 try/catch');
  ck.ok(/catch \(e\)/.test(seg), 'saveStorage 捕获异常');
  ck.ok(/return true/.test(seg) && /return false/.test(seg), '返回成功与否');
  ck.ok(/fs\.unlinkSync\(tmp\)/.test(seg), '失败时清理临时文件');

  // pluginStorage 的 setItem/removeItem 写失败要回滚内存
  const ps = src.slice(src.indexOf('const pluginStorage'), src.indexOf('packages["musicfree/storage"]'));
  ck.ok(/if \(!saveStorage\(s\)\)/.test(ps), 'setItem/removeItem 检查写入结果');
  ck.ok(/delete s\[key\]/.test(ps) && /s\[key\] = prev/.test(ps), '写失败回滚内存值');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
