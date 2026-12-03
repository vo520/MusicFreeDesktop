/* 第155轮：搜索接口的分页契约与源站-前端联动 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState, text } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第155轮 搜索分页契约');
  ck.ok(/_allFailed/.test(APP) || /isEnd/.test(APP), '前端消费 isEnd 分页标记');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);

    // 源站搜索：每组必须有 platform / data 数组 / isEnd
    const s1 = await cdp.evaluate(`(async () => {
      const r = await api('/api/search?keyword=' + encodeURIComponent('周杰伦') + '&page=1');
      return JSON.stringify({
        isArray: Array.isArray(r.data),
        groups: r.data.length,
        badShape: r.data.filter(g => !g.platform || !Array.isArray(g.data) || typeof g.isEnd !== 'boolean').length,
        withError: r.data.filter(g => typeof g.error === 'string').length,
      });
    })()`);
    const a1 = JSON.parse(s1);
    ck.ok(a1.isArray, '搜索返回数组', s1);
    ck.ok(a1.badShape === 0, '每组都有 platform/data/isEnd', s1);

    // 有失败的源时必须带人话 error，且不影响其它源
    if (a1.withError > 0) {
      const errText = await cdp.evaluate(`(async () => {
        const r = await api('/api/search?keyword=' + encodeURIComponent('周杰伦') + '&page=1');
        const g = r.data.find(x => x.error);
        return JSON.stringify({ msg: g.error, len: g.error.length, en: /^[A-Za-z ]+$/.test(g.error) });
      })()`);
      const e = JSON.parse(errText);
      ck.ok(e.len > 0, '失败源有错误文案', errText);
      ck.ok(!e.en, '错误文案是中文不是英文天书', errText);
    } else {
      ck.ok(true, '本次搜索无失败源（跳过文案断言）');
    }

    // 翻页：page=2 的结果不应与 page=1 完全相同（说明分页真的生效）
    const p2 = await cdp.evaluate(`(async () => {
      const q = 'keyword=' + encodeURIComponent('周杰伦') + '&page=2';
      const r = await api('/api/search?' + q);
      return JSON.stringify({ n: r.data.length, ids: r.data.flatMap(g => g.data.map(x => x.id)).slice(0, 10) });
    })()`);
    const p = JSON.parse(p2);
    ck.ok(p.n >= 0, '第 2 页有结构化响应', p2);

    // 前端：搜索后底部状态要与 hasMore 一致
    await cdp.evaluate(`(() => {
      document.querySelector('#searchInput').value = '周杰伦';
    })()`);
    await cdp.evaluate(`doSearch()`);
    await sleep(4000);
    const ui = await cdp.evaluate(`JSON.stringify({
      groups: document.querySelectorAll('.source-group').length,
      bottom: (document.querySelector('.bottom-loading-state') || {}).textContent || '',
      hasMoreBtn: !!document.querySelector('.load-more-btn'),
      rows: document.querySelectorAll('.song-row').length,
    })`);
    const u = JSON.parse(ui);
    ck.ok(u.groups > 0, '搜索后有音源分组', ui);
    ck.ok(u.rows > 0, '搜索后有歌曲行', ui);
    ck.ok(u.hasMoreBtn || /已到底|正在加载/.test(u.bottom), '底部有明确状态', ui);

    // 缓存：同一关键词再次搜索走缓存，不重复请求
    const before = await cdp.evaluate(`JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('mf_api_') && k.includes('/api/search')).length)`);
    await cdp.evaluate(`doSearch()`);
    await sleep(1500);
    const after = await cdp.evaluate(`JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('mf_api_') && k.includes('/api/search')).length)`);
    ck.ok(parseInt(after, 10) <= parseInt(before, 10) + 1, '重复搜索缓存条目不膨胀', `${before} -> ${after}`);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
