/* round501: 非歌曲搜索结果（专辑/歌手/歌单）底部分页状态渲染验证 */
'use strict';
const { openPage, closeTarget, collectErrors, Checks } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8099/';

(async () => {
  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  const ck = new Checks('round501 media search footer');

  const probe = await cdp.evaluate(`(() => {
    const out = {};
    // 专辑/歌手/歌单走同一个卡片分支；逐个构造一页有后续的结果
    for (const type of ['album', 'artist', 'sheet']) {
      const st = {
        kw: '测试', page: 1, type,
        sources: 'mock', allEnd: false, loading: false, error: null,
        groups: [{ platform: 'Mock', isEnd: false, error: null,
          data: [{ id: '1', title: 'Result A', name: 'Result A', artist: 'Artist X', artwork: '' }] }],
      };
      renderSearchResult(st);
      const html = document.querySelector('#content').innerHTML;
      out[type] = {
        hasFooter: !!document.querySelector('#content .load-more-wrap'),
        hasMoreBtn: !!document.querySelector('#content .load-more-btn'),
        hasEndState: !!document.querySelector('#content .bottom-loading-state.reached-end'),
        literalUndefined: /\\bundefined\\b/.test(document.querySelector('#content').textContent),
        hasCard: !!document.querySelector('#content .media-card'),
        htmlTail: html.slice(-80),
      };
    }
    return out;
  })()`);

  for (const type of ['album', 'artist', 'sheet']) {
    const r = probe[type];
    ck.ok(r.hasCard === true, `${type} 结果卡片已渲染`);
    ck.ok(r.literalUndefined === false, `${type} 页面不出现字面量 undefined`, r.htmlTail);
    ck.ok(r.hasFooter === true, `${type} 底部分页状态存在`, r.htmlTail);
    ck.ok(r.hasMoreBtn === true, `${type} 有下一页时显示「加载更多」按钮`, r.htmlTail);
  }

  // 有错误态时底部应显示重试按钮，而不是被吞掉
  const errState = await cdp.evaluate(`(() => {
    renderSearchResult({ kw: '测试', page: 1, type: 'album', sources: 'mock',
      allEnd: false, loading: false, error: '加载失败啦',
      groups: [{ platform: 'Mock', isEnd: false, error: null, data: [{ id: '1', title: 'A', artist: '' }] }] });
    return { retry: !!document.querySelector('#content .retry-btn'),
      errText: document.querySelector('#content .bottom-loading-state.error')?.textContent || '' };
  })()`);
  ck.ok(errState.retry === true, `错误态显示重试按钮（${errState.errText.trim()}）`);

  ck.ok(errs.length === 0, '无 JS 错误', errs.slice(0, 2).join(' | '));
  ck.report();
  await closeTarget(target.id);
  cdp.close();
  process.exit(ck.items.every((i) => i.pass) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
