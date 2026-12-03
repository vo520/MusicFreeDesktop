/* 第231轮：插件存储写失败的回滚行为（vm 实测） */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

(async () => {
  const ck = new Checks('第231轮 存储回退实测');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const s = src.indexOf('// 简易 plugin storage');
  const e = src.indexOf('packages["musicfree/storage"]', s);
  const block = src.slice(s, e);

  // 构造一个写盘必失败的沙箱
  function makeCtx(writeFails) {
    const ctx = {
      // server.js 里 storageFile = path.join(__dirname, "data", "plugin-storage.json")
      // vm 沙箱必须自己提供 __dirname，否则 path.join 收到 undefined 直接抛
      __dirname: '/tmp/mf-storage-test',
      path: { dirname: () => '/tmp', join: (...a) => a.join('/') },
      fs: {
        mkdirSync() {}, readFileSync() { return '{}'; },
        writeFileSync() { if (writeFails) throw new Error('ENOSPC: 磁盘满'); },
        renameSync() { if (writeFails) throw new Error('EPERM'); },
        unlinkSync() {},
      },
      console: { error() {}, warn() {} },
    };
    // 直接暴露沙箱内的 storageCache（loadStorage 的权威副本），并允许预置初值
    vm.runInNewContext(
      block + '\nthis.pluginStorage = pluginStorage;this.__cache = () => storageCache;this.__seed = (v) => { storageCache = v; };',
      ctx,
    );
    return ctx;
  }

  // 写失败：setItem 不抛异常，内存回滚到旧值
  const ctx1 = makeCtx(true);
  await ctx1.pluginStorage.setItem('k', 'newValue');
  ck.ok(ctx1.__cache().k === undefined, '写失败后新增键被回滚（内存未留脏值）', JSON.stringify(ctx1.__cache()));

  const ctx2 = makeCtx(true);
  ctx2.__seed({ pre: 'old' });
  await ctx2.pluginStorage.setItem('pre', 'changed');
  ck.ok(ctx2.__cache().pre === 'old', '写失败后已有键恢复原值', JSON.stringify(ctx2.__cache()));

  // removeItem 写失败也要回滚
  const ctx3 = makeCtx(true);
  ctx3.__seed({ pre: 'old' });
  await ctx3.pluginStorage.removeItem('pre');
  ck.ok(ctx3.__cache().pre === 'old', 'removeItem 写失败恢复原值', JSON.stringify(ctx3.__cache()));

  // 写成功：正常保存
  const ctx4 = makeCtx(false);
  await ctx4.pluginStorage.setItem('k', 'v');
  ck.ok(ctx4.__cache().k === 'v', '写成功时值被保存', JSON.stringify(ctx4.__cache()));
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
