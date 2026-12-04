/* 第47轮：备份恢复与持久化边界审计 */
'use strict';
const fs = require('fs');
const { attach, newTarget, closeTarget, waitFor, sleep, Checks, collectErrors, resetState, navigateReady } = require('./cdp-lib');
const SRC = fs.readFileSync(__dirname + '/../public/app.js', 'utf8');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080/';
const PATCH = `
window.__downloads = [];
const __ac = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function(){ if(this.download) window.__downloads.push({name:this.download, href:this.href}); return __ac.apply(this,arguments); };
`;
(async () => {
  const ck = new Checks('第47轮 备份恢复与持久化边界');
  // 静态
  for (const k of ['mf_dl_config', 'mf_list_view', 'mf_linked_lyrics', 'mf_local_view', 'mf_play_error', 'mf_auto_load_more'])
    ck.ok(SRC.includes('"' + k + '"'), `BACKUP_KEYS 含 ${k}`);
  ck.ok(/const entries = Object\.entries\(parsed\.data\)\.filter\(\(\[k\]\) => BACKUP_KEYS\.includes\(k\)\)/.test(SRC), '导入与导出共用白名单');
  ck.ok(/function saveJSON\(key, value\)[\s\S]{0,800}return true;[\s\S]{0,300}return false;/.test(SRC), 'saveJSON 返回写入结果');
  ck.ok(/favorites = loadArrJSON\("mf_favorites"\)/.test(SRC), '收藏写前重读 localStorage');

  const t = await newTarget('about:blank');
  const { cdp } = await attach(t);
  const errs = collectErrors(cdp);
  let t2 = null;
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PATCH });
    await cdp.navigate(BASE); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 准备一些用户数据 + 一个不应被备份的 API 缓存键
    await cdp.evaluate(`(() => {
      localStorage.setItem('mf_favorites', JSON.stringify([{platform:'Z·网易云',id:'x1',title:'测试收藏'}]));
      localStorage.setItem('mf_play_error','"skip"');
      localStorage.setItem('mf_api_index', JSON.stringify(['mf_api_/api/search?evil']));
      localStorage.setItem('mf_api_/api/search?evil', '"伪造缓存"');
      location.reload();
    })()`);
    await navigateReady(cdp, process.env.MF_URL || 'http://127.0.0.1:8080/');
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    // 导出：拦截 blob URL 读取实际 JSON
    await cdp.evaluate(`document.querySelector('.nav-item[data-view="settings"]').click()`);
    await sleep(300);
    const exported = await cdp.evaluate(`new Promise(async res => {
      const btn = [...document.querySelectorAll('#content button')].find(b=>/导出|备份/.test(b.textContent));
      if(!btn) return res({err:'no button'});
      btn.click();
      await new Promise(r=>setTimeout(r,200));
      const d = window.__downloads[window.__downloads.length-1];
      if(!d) return res({err:'no download'});
      try { res({name:d.name, payload: await fetch(d.href).then(r=>r.json())}); }
      catch(e){ res({err:e.message}); }
    })`, { timeout: 8000 });
    ck.ok(exported.payload && exported.payload.app === 'MusicFree Web', '导出备份文件可解析', JSON.stringify(exported).slice(0, 120));
    const keys = Object.keys(exported.payload?.data || {});
    ck.ok(keys.includes('mf_favorites') && keys.includes('mf_play_error'), '备份含用户数据');
    ck.ok(!keys.includes('mf_api_index') && !keys.some((k) => k.startsWith('mf_api_')), '备份不含 API 缓存', JSON.stringify(keys));

    // 损坏备份：不得崩溃、不得写入
    const bad = await cdp.evaluate(`new Promise(async res => {
      const input = [...document.querySelectorAll('#content input[type=file]')].find(i=>/backup|import/i.test(i.id||''));
      if(!input) return res('no input');
      const f = new File(['{ not json'], 'bad.json', {type:'application/json'});
      const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>setTimeout(r,400));
      res(document.querySelector('#toast').textContent);
    })`, { timeout: 8000 });
    ck.ok(/无效|失败/.test(String(bad)), '损坏备份给出明确错误', String(bad));

    // 合法备份导入：包含白名单外的 mf_evil，验证被忽略
    const good = await cdp.evaluate(`new Promise(async res => {
      const input = [...document.querySelectorAll('#content input[type=file]')].find(i=>/backup|import/i.test(i.id||''));
      if(!input) return res('no input');
      const payload = JSON.stringify({app:'MusicFree Web',version:1,data:{
        mf_play_error: JSON.stringify('pause'), mf_evil: 'SHOULD_NOT_APPEAR',
        mf_dl_config: JSON.stringify({size:'huge',locked:'yes'})
      }});
      const f = new File([payload], 'good.json', {type:'application/json'});
      const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>setTimeout(r,400));
      const confirm = [...document.querySelectorAll('#modalActions button')].find(b=>/确认恢复/.test(b.textContent));
      if(!confirm) return res('no confirm: '+document.querySelector('#toast').textContent);
      confirm.click();
      await new Promise(r=>setTimeout(r,300));
      res(JSON.stringify({evil:localStorage.getItem('mf_evil'), play:localStorage.getItem('mf_play_error'), dl:localStorage.getItem('mf_dl_config')}));
    })`, { timeout: 10000 });
    const g = typeof good === 'string' && good.startsWith('{') ? JSON.parse(good) : {};
    ck.ok(g.evil === null, '导入忽略白名单外键', String(good).slice(0, 150));
    ck.ok(JSON.parse(g.play || '""') === 'pause', '白名单内键被恢复', String(g.play));

    // 跨标签页 read-modify-write：两个标签各收藏一首，均不丢失
    t2 = await newTarget(BASE);
    const { cdp: c2 } = await attach(t2);
    await c2.waitReady(500);
    await waitFor(c2, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);
    await cdp.evaluate(`document.querySelector('#searchInput').value='晴天'; document.querySelector('#searchBtn').click()`);
    await waitFor(cdp, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await c2.evaluate(`document.querySelector('#searchInput').value='晴天'; document.querySelector('#searchBtn').click()`);
    await waitFor(c2, `document.querySelectorAll('#content .song-row').length > 0`, 20000);
    await cdp.evaluate(`(() => { const r=document.querySelectorAll('#content .song-row')[1]; if(r) r.querySelector('.row-fav')?.click(); })()`);
    await sleep(200);
    await c2.evaluate(`(() => { const r=document.querySelectorAll('#content .song-row')[2]; if(r) r.querySelector('.row-fav')?.click(); })()`);
    await sleep(300);
    const finalFav = await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_favorites')||'[]').map(x=>x.id).join(',')`);
    ck.ok(finalFav.split(',').filter(Boolean).length >= 2, '跨标签页收藏不互相覆盖', finalFav);
    c2.close();

    const real = errs.filter((e) => !/favicon\.ico|net::ERR/i.test(e));
    ck.ok(real.length === 0, '无 console 错误', real.slice(0, 3).join(' | '));
  } finally {
    ck.report();
    cdp.close(); await closeTarget(t.id);
    if (t2) await closeTarget(t2.id);
  }
})().catch((e) => { console.error('测试崩溃:', e); process.exitCode = 1; });
