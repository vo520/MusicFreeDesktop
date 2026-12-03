/* 第133轮：备份导入的坏数据 shape 与部分写入失败 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, waitFor, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第133轮 备份导入边界');
  // 窗口要够长：第24批给导入加了形状校验代码，failed.push 已后移到偏移 ~2500
  const block = APP.slice(APP.indexOf('function importBackupFile('), APP.indexOf('function importBackupFile(') + 3200);
  ck.ok(/Array\.isArray\(parsed\.data\)/.test(block), '拒绝数组型 data');
  ck.ok(/parsed\.app/.test(block), '校验备份来源标识');
  ck.ok(/failed\.push/.test(block), '收集写入失败的键');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('settings')`);
    await sleep(120);

    const importFile = async (payload) => {
      await cdp.evaluate(`(() => {
        const p = ${JSON.stringify(JSON.stringify(payload))};
        importBackupFile(new File([p], 'backup.json', { type:'application/json' }));
      })()`);
      await sleep(180);
    };
    const confirm = async () => {
      await cdp.evaluate(`(() => {
        const b = document.querySelector('#modalActions button.primary');
        if (b) b.click();
      })()`);
      await sleep(80);
    };

    // 非本应用的备份被拒绝
    await importFile({ app: 'Other Tool', data: { mf_history: '["坏数据"]' } });
    ck.ok((await text(cdp, '#toast')).includes('不是'), '拒绝其他工具的备份文件', await text(cdp, '#toast'));
    ck.ok(await cdp.evaluate(`document.querySelector('#modal').style.display`) === 'none', '拒绝后不弹确认框');

    // 数组型 data 被拒绝
    await importFile(['mf_history', '["x"]']);
    ck.ok((await text(cdp, '#toast')).includes('格式'), '拒绝数组型备份数据', await text(cdp, '#toast'));

    // 正常备份：确认后写入并提示
    await importFile({ app: 'MusicFree Web', version: 1, data: { mf_history: '["甲乙"]', mf_theme: '"dark"', mf_sheets: '[]' } });
    ck.ok(await cdp.evaluate(`document.querySelector('#modal').style.display`) === 'flex', '正常备份弹出确认框');
    ck.ok((await text(cdp, '#modalMsg')).includes('3 项'), '确认框显示恢复项数');

    // 部分键写入失败：必须明确告知失败项，而不是报「已恢复 N 项」
    await cdp.evaluate(`(() => {
      localStorage.removeItem('mf_history');
      window.__origSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k, v) {
        if (k === 'mf_sheets') throw new Error('QuotaExceeded');
        return window.__origSet.call(this, k, v);
      };
    })()`);
    await confirm();
    const msg = await text(cdp, '#toast');
    ck.ok(/失败|未能/.test(msg), '部分写入失败时给出失败提示', msg);
    ck.ok(/mf_sheets/.test(msg), '失败提示列出具体键', msg);
    ck.ok(await cdp.evaluate(`localStorage.getItem('mf_history')`) !== null, '成功的键仍被写入');

    await cdp.evaluate(`Storage.prototype.setItem = window.__origSet`);
    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
