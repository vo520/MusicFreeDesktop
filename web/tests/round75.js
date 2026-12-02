/* 第75轮：搜索大小写敏感设置对齐桌面端 caseSensitiveInSearch */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, waitFor, collectErrors, Checks, sleep, resetState} = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第75轮 搜索大小写');
  ck.ok(/mf_case_sensitive/.test(APP), '设置键存在');
  ck.ok(/caseSensitiveSearch\s*\?\s*st\.groups/.test(APP), '结果渲染按开关过滤');
  ck.ok(/item\.title, item\.name, item\.artist/.test(APP), '歌曲与媒体结果都参与过滤');
  ck.ok(/"mf_case_sensitive"/.test(APP), '设置进入备份白名单');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    // 归零跨轮次残留的用户偏好（详见 cdp-lib.resetState）
    await resetState(cdp);
    await cdp.evaluate(`localStorage.setItem('mf_case_sensitive', JSON.stringify(false))`);
    await cdp.navigate(URL); await cdp.waitReady(500);
    await waitFor(cdp, `document.querySelectorAll('#sourceList .source-item').length > 0`, 12000);

    await cdp.evaluate(`(() => {
      window.__testState = {kw:'Apple',page:1,type:'music',groups:[{platform:'test',data:[
        {title:'Apple',artist:'one',platform:'test',id:'1'},
        {title:'apple',artist:'two',platform:'test',id:'2'},
        {title:'Apple Pie',artist:'three',platform:'test',id:'3'},
        {title:'banana',artist:'four',platform:'test',id:'4'}
      ]}]};
      searchMoreState = window.__testState;
      renderSearchResult(window.__testState);
    })()`);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 4, '关闭时保留全部大小写结果');

    await cdp.evaluate(`(() => { caseSensitiveSearch = true; renderSearchResult(window.__testState); })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 2, '开启后只保留大小写完全匹配结果');
    ck.ok(await cdp.evaluate(`[...document.querySelectorAll('#content .song-row .song-title')].map(x=>x.textContent).join(',')`) === 'Apple,Apple Pie', '保留的是正确大小写项');

    // 媒体卡片（专辑）同样走过滤，不能只过滤歌曲
    await cdp.evaluate(`(() => {
      window.__mediaState = {kw:'Apple',page:1,type:'album',groups:[{platform:'test',data:[
        {title:'Apple Album',artist:'a',id:'1'}, {title:'apple album',artist:'b',id:'2'}
      ]}]};
      renderSearchResult(window.__mediaState);
    })()`);
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .media-card').length`) === 1, '专辑结果也按大小写过滤');

    // 设置开关持久化并即时重绘当前结果
    await cdp.evaluate(`(() => {
      renderSettings();
      const sw = document.querySelector('#setCaseSensitive');
      sw.click();
    })()`);
    await sleep(100);
    ck.ok(await cdp.evaluate(`JSON.parse(localStorage.getItem('mf_case_sensitive'))`) === false, '开关关闭写入 localStorage');
    ck.ok(await cdp.evaluate(`document.querySelectorAll('#content .song-row').length`) === 4, '关闭大小写敏感后当前结果即时恢复为 4 首');

    const real = errs.filter((e) => !/favicon|net::ERR|502|该歌曲暂无音源/i.test(e));
    ck.ok(real.length === 0, '无真实 console 错误', real.slice(0, 3).join(' | '));
    ck.report();
  } finally {
    cdp.close();
    await closeTarget(target.id);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
