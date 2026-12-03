/* 第166轮：媒体搜索（专辑/歌手/歌单）失败分组应消费源站错误文案 */
'use strict';
const fs = require('fs');
const path = require('path');
const { Checks, openPage, closeTarget, sleep, resetState } = require('./cdp-lib');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第166轮 媒体搜索错误文案消费');
  const src = APP.slice(APP.indexOf('function renderSearchResult('), APP.indexOf('function renderSearchResult(') + 4200);
  const failLine = src.split('\n').find((l) => /g\.error && !g\.data\.length/.test(l) && /media-group-title|source-group-failed/.test(l));
  ck.ok(!!failLine, '媒体搜索存在失败分组分支');
  if (failLine) {
    ck.ok(/source-error|g\.error/.test(failLine), '媒体搜索失败分组显示具体错误文案', failLine.trim().slice(0, 160));
  }

  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);
  await cdp.evaluate(`switchView('search')`);
  await sleep(150);

  for (const type of ['album', 'artist', 'sheet']) {
    await cdp.evaluate(`(() => {
      searchMoreState = {
        kw: '测试', page: 1, loading: false, error: null, type: '${type}', sources: 'P',
        groups: [
          { platform: '音源甲', error: '该音源暂时不可用', data: [] },
          { platform: '音源乙', isEnd: true, data: [{ title: '正常结果', id: 'ok1', artist: 'x' }] },
        ],
      };
      renderSearchResult(searchMoreState);
    })()`);
    await sleep(120);
    const html = await cdp.evaluate(`document.querySelector('#content').innerHTML`);
    ck.ok(String(html).includes('该音源暂时不可用'), `${type} 搜索显示源站错误文案`, String(html).slice(0, 120));
  }
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

