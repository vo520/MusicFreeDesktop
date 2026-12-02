/* 第65轮：备份恢复完整往返——导出→清空→导入→刷新 */
'use strict';
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const PATCH = `
window.__exported = null;
const __cbo = URL.createObjectURL;
URL.createObjectURL = function(blob) {
  try { blob.text().then(t => window.__exported = t); } catch(e) {}
  return __cbo.call(URL, blob);
};
window.__origSetItem = Storage.prototype.setItem;
`;

(async () => {
  const ck = new Checks('第65轮 备份往返');
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.navigate(URL); await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 1. 构造一组用户数据（包含第51轮新增的两个键）
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_favorites', JSON.stringify([{title:'备份歌',artist:'A',platform:'猫耳FM',id:'bak-1'}]));
      localStorage.setItem('mf_history', JSON.stringify(['备份搜索词']));
      localStorage.setItem('mf_sheets', JSON.stringify([{id:'bak-sheet',title:'备份歌单',songs:[]}]));
      localStorage.setItem('mf_quality', JSON.stringify('high'));
      localStorage.setItem('mf_theme', JSON.stringify('dark'));
      localStorage.setItem('mf_history_max', JSON.stringify(100));
      localStorage.setItem('mf_hidden_cols', JSON.stringify(['duration']));
      localStorage.setItem('mf_api_search_cached', JSON.stringify({stale:true}));
      localStorage.setItem('unrelated_key', 'keep-me');
    })()`);

    // 2. 导出并捕获 payload
    await cdp.evaluate(`exportBackup()`);
    await waitFor(cdp, `!!window.__exported`, 5000);
    const payload = JSON.parse(await cdp.evaluate(`window.__exported`));
    const data = payload.data || {};
    ck.ok(payload.app === 'MusicFree Web' && payload.version === 1, '备份头信息正确', JSON.stringify({app:payload.app,version:payload.version}));
    for (const k of ['mf_favorites','mf_history','mf_sheets','mf_quality','mf_theme','mf_history_max','mf_hidden_cols']) {
      ck.ok(Object.prototype.hasOwnProperty.call(data, k), `导出包含 ${k}`);
    }
    ck.ok(!('mf_api_search_cached' in data) && !('unrelated_key' in data), '导出排除非白名单键', JSON.stringify(Object.keys(data)));

    // 3. 清空所有白名单键，仅保留无关键
    await cdp.evaluate(`(() => {
      for (const k of Object.keys(localStorage)) if (/^mf_/.test(k)) localStorage.removeItem(k);
    })()`);
    ck.ok(await cdp.evaluate(`localStorage.getItem('mf_favorites')`) === null, '收藏已清空');

    // 4. 导入（payload 混入白名单外的键，验证不恢复）
    payload.data.mf_api_evil = JSON.stringify({evil:true});
    await cdp.evaluate(`(() => {
      const f = new File([${JSON.stringify(JSON.stringify(payload))}], 'backup.json', {type:'application/json'});
      importBackupFile(f);
    })()`);
    await waitFor(cdp, `!!document.querySelector('#modalActions .primary') || /恢复备份/.test(document.querySelector('#modalTitle')?.textContent||'')`, 5000);
    await cdp.evaluate(`(() => { const b=document.querySelector('#modalActions .primary')||[...document.querySelectorAll('button')].find(x=>x.textContent.includes('确认恢复')); if(b)b.click(); })()`);
    await sleep(1200);
    await cdp.waitReady(600);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 5. 验证恢复结果
    const restored = JSON.parse(await cdp.evaluate(`JSON.stringify({
      fav: JSON.parse(localStorage.getItem('mf_favorites')||'[]'),
      hist: JSON.parse(localStorage.getItem('mf_history')||'[]'),
      sheets: JSON.parse(localStorage.getItem('mf_sheets')||'[]'),
      quality: JSON.parse(localStorage.getItem('mf_quality')||'""'),
      hmax: JSON.parse(localStorage.getItem('mf_history_max')||'0'),
      hidden: JSON.parse(localStorage.getItem('mf_hidden_cols')||'[]'),
      evil: localStorage.getItem('mf_api_evil'),
      unrelated: localStorage.getItem('unrelated_key')
    })`));
    ck.ok(restored.fav.length === 1 && restored.fav[0].title === '备份歌', '收藏恢复', JSON.stringify(restored.fav));
    ck.ok(restored.hist[0] === '备份搜索词', '搜索历史恢复', JSON.stringify(restored.hist));
    ck.ok(restored.sheets.length === 1 && restored.sheets[0].title === '备份歌单', '歌单恢复', JSON.stringify(restored.sheets));
    ck.ok(restored.quality === 'high', '音质恢复');
    ck.ok(restored.hmax === 100 && restored.hidden.includes('duration'), '第51轮新增设置项恢复', JSON.stringify({hmax:restored.hmax,hidden:restored.hidden}));
    ck.ok(restored.evil === null, '备份里的非白名单键不恢复', String(restored.evil));
    ck.ok(restored.unrelated === 'keep-me', '无关键不被覆盖');

    // 6. 界面层验证：恢复的设置真的生效
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await waitFor(cdp, `!!document.querySelector('#setHistoryMax')`, 8000);
    ck.ok(await cdp.evaluate(`document.querySelector('#setHistoryMax').value`) === '100', '历史条数设置界面生效');
    ck.ok(await cdp.evaluate(`document.querySelector('#setHiddenCols .col-chip[data-col="duration"]').getAttribute('aria-pressed')`) === 'true', '隐藏列多选组界面生效');

    // 7. 坏备份：data 非对象被拒绝，不覆盖现有数据
    const before = await cdp.evaluate(`localStorage.getItem('mf_favorites')`);
    await cdp.evaluate(`(() => { const f=new File([JSON.stringify({app:'MusicFree Web',data:[]})],'bad.json',{type:'application/json'}); importBackupFile(f); })()`);
    await sleep(400);
    ck.ok(await cdp.evaluate(`localStorage.getItem('mf_favorites')`) === before, '坏备份不覆盖现有数据');

    // 8. 备份里的坏设置值在恢复后被自愈（第64轮修复）
    await cdp.evaluate(`(() => { const f=new File([JSON.stringify({app:'MusicFree Web',data:{mf_quality:JSON.stringify('hacker'),mf_source_status:JSON.stringify(['ok'])}})],'bad2.json',{type:'application/json'}); importBackupFile(f); })()`);
    await sleep(300);
    await cdp.evaluate(`(() => { const b=document.querySelector('#modalActions .primary')||[...document.querySelectorAll('button')].find(x=>x.textContent.includes('确认恢复')); if(b)b.click(); })()`);
    await sleep(1300); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    ck.ok(await cdp.evaluate(`document.querySelector('#quality').value`) === 'standard', '备份中的坏音质被自愈', await cdp.evaluate(`document.querySelector('#quality').value`));
    ck.ok(await cdp.evaluate(`localStorage.getItem('mf_source_status')`) === null, '备份中的坏状态表被清除');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0,3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
