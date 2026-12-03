/* 第168轮：评论面板对源站错误的呈现与过期响应丢弃 */
'use strict';
const { Checks, openPage, closeTarget, sleep, resetState, text } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第168轮 评论错误呈现');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  // 1) 404：面板显示人话错误 + 重试按钮，无内部堆栈
  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async () => { const e = new Error('该音源不支持评论'); e.status = 404; throw e; };
    openCommentPanel({ title:'测试', id:'x1', platform:'不支持的源' });
  })()`);
  await sleep(300);
  const body = await text(cdp, '#commentList');
  ck.ok(body.includes('该音源不支持评论'), '404 显示源站人话错误', body.slice(0, 100));
  ck.ok(!/Cannot read|undefined|at .*\.js/.test(body), '错误文案无内部堆栈', body.slice(0, 100));
  ck.ok(await cdp.evaluate(`!!document.querySelector('#commentRetry')`), '提供重试入口');

  // 2) 期间换歌：旧响应不应写进新面板
  await cdp.evaluate(`(() => {
    window.api = (url) => new Promise((r) => setTimeout(() => {
      const isOld = url.includes('id%3Da%26') || url.includes('id=a&');
      r({ data:[{ nickName: isOld ? '旧歌评论' : '新歌评论', comment: isOld ? '过期' : '正常' }], isEnd:true });
    }, 300));
    openCommentPanel({ title:'歌甲', id:'a', platform:'P' });
  })()`);
  await sleep(80);
  await cdp.evaluate(`openCommentPanel({ title:'歌乙', id:'b', platform:'P' })`);
  await sleep(500);
  const after = await text(cdp, '#commentList');
  ck.ok(!after.includes('旧歌评论'), '过期响应不落入新歌面板', after.slice(0, 100));
  ck.ok(await cdp.evaluate(`document.querySelector('#commentSong').textContent`) === '歌乙', '面板标题是新歌');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

