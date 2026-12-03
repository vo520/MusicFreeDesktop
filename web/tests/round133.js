/* 第137轮：加载更多的空页/重复数据/双击竞态 */
'use strict';
const fs = require('fs');
const path = require('path');
const { openPage, closeTarget, collectErrors, Checks, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

(async () => {
  const ck = new Checks('第137轮 加载更多边界');
  ck.ok(/freshPagedItems/.test(APP), '分页追加有统一的去重函数');
  ck.ok(/function pagedEnd\(r, freshCount\) \{ return r\.isEnd === true \|\| freshCount === 0; \}/.test(APP), '空页被判定为结束');

  const { cdp, target } = await openPage(URL);
  const errs = collectErrors(cdp);
  try {
    await resetState(cdp);
    await cdp.evaluate(`switchView('search')`);

    const setup = async (pageData, isEnd) => {
      await cdp.evaluate(`(() => {
        window.__apiCalls = 0;
        window.__origApi = api;
        api = async (url) => {
          window.__apiCalls++;
          const u = new URL(url, location.href);
          if (u.searchParams.get('page') === '2') return { data: ${JSON.stringify(pageData)}, isEnd: ${JSON.stringify(isEnd)} };
          return { data: [], isEnd: true };
        };
        albumPaging = {
          item: { platform:'p', id:'1', title:'测试专辑' }, page:1, isEnd:false, loading:false,
          songs: [{ title:'甲', id:'a', artist:'x', platform:'p' }],
        };
        renderAlbumDetail({ title:'测试专辑' }, albumPaging.songs, albumPaging);
      })()`);
      await sleep(80);
    };
    const cleanup = async () => {
      await cdp.evaluate(`(() => { api = window.__origApi; albumPaging = null; })()`);
    };

    // 空页 + isEnd:false 不能留一个永远点不完的按钮
    await setup([], false);
    await cdp.evaluate(`loadMoreAlbum()`);
    await sleep(150);
    ck.ok(await cdp.evaluate(`albumPaging.isEnd`) === true, '空页触发后结束分页', String(await cdp.evaluate(`albumPaging.isEnd`)));
    ck.ok(await cdp.evaluate(`!!document.querySelector('#albumMore')`) === false, '空页后不再显示加载更多');
    ck.ok((await cdp.evaluate(`document.querySelector('.bottom-loading-state') && document.querySelector('.bottom-loading-state').textContent`)) || '', '空页后给出到底提示');
    await cleanup();

    // 第二页含第一页已有的歌：必须去重
    await setup([{ title:'甲', id:'a', artist:'x', platform:'p' }, { title:'乙', id:'b', artist:'x', platform:'p' }], true);
    await cdp.evaluate(`loadMoreAlbum()`);
    await sleep(150);
    const titles = await cdp.evaluate(`albumPaging.songs.map(s=>s.title).join('')`);
    ck.ok(titles === '甲乙', '重复曲目被过滤', titles);
    ck.ok(await cdp.evaluate(`setCurrentList`) !== undefined, '列表状态仍可用');
    await cleanup();

    // 双击按钮只发一次请求
    await setup([{ title:'乙', id:'b', artist:'x', platform:'p' }], false);
    await cdp.evaluate(`(() => { const b=document.querySelector('#albumMore'); b.click(); b.click(); })()`);
    await sleep(180);
    ck.ok(await cdp.evaluate(`window.__apiCalls`) === 1, '并发点击只请求一次', String(await cdp.evaluate(`window.__apiCalls`)));
    ck.ok(await cdp.evaluate(`albumPaging.page`) === 2, '页码只前进一次');
    await cleanup();

    // 请求失败后按钮恢复可用
    await cdp.evaluate(`(() => {
      window.__origApi = api;
      api = async () => { throw new Error('模拟故障'); };
      albumPaging = { item:{platform:'p',id:'1'}, page:1, isEnd:false, loading:false, songs:[{title:'甲',id:'a',platform:'p'}] };
      renderAlbumDetail({ title:'测试专辑' }, albumPaging.songs, albumPaging);
    })()`);
    await cdp.evaluate(`loadMoreAlbum()`);
    await sleep(150);
    const btn = await cdp.evaluate(`(() => { const b=document.querySelector('#albumMore'); return b ? JSON.stringify({ disabled:b.disabled, text:b.textContent }) : 'NONE'; })()`);
    ck.ok(JSON.parse(btn).disabled === false, '失败后按钮恢复可点', btn);
    await cdp.evaluate(`api = window.__origApi`);

    const jsErrs = errs.filter((x) => /exception/.test(x));
    ck.ok(jsErrs.length === 0, '无页面 JS 异常', jsErrs.slice(0, 3).join(' | '));
  } finally {
    await closeTarget(target);
  }
  process.exit(ck.report() ? 0 : 1);
})();
