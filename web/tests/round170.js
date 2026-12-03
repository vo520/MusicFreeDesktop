/* 第170轮：评论加载更多按内容去重，重复页必须终止分页 */
'use strict';
const { Checks, openPage, closeTarget, sleep, resetState, text, waitFor } = require('./cdp-lib');

(async () => {
  const ck = new Checks('第170轮 评论分页去重');
  const { cdp, target } = await openPage('http://127.0.0.1:8080/');
  await resetState(cdp);

  await cdp.evaluate(`(() => {
    window.__origApi = api;
    window.api = async () => ({ data: [
      { id: '1', nickName: '甲', comment: '第一条', createAt: 1 },
      { id: '2', nickName: '乙', comment: '第二条', createAt: 2 },
    ], isEnd: false });
    openCommentPanel({ title: '去重测试', id: 'x1', platform: 'P' });
  })()`);
  await waitFor(cdp, `document.querySelectorAll('.comment-item').length === 2`, 6000);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.comment-item').length`) === 2, '首屏保留两条评论');
  ck.ok(await cdp.evaluate(`!!document.querySelector('#commentMore')`), 'isEnd=false 时显示加载更多');

  // 上游忽略 page、第二页重复返回同一批：不能追加，且必须判定结束
  await cdp.evaluate(`document.querySelector('#commentMore').click()`);
  await sleep(350);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.comment-item').length`) === 2, '重复页不追加重复评论');
  const footer = await text(cdp, '#commentFooter');
  ck.ok(footer.includes('已到底'), '零新增页判定为结束', footer.slice(0, 80));
  ck.ok(!(await cdp.evaluate(`!!document.querySelector('#commentMore')`)), '结束后不再显示加载更多');

  // 无 id 的评论不能像 favKey 那样被合并成一条
  await cdp.evaluate(`(() => {
    window.api = async () => ({ data: [
      { nickName: 'A', comment: '不同评论一', createAt: 1 },
      { nickName: 'B', comment: '不同评论二', createAt: 2 },
    ], isEnd: true });
    openCommentPanel({ title: '无ID测试', id: 'x2', platform: 'P' });
  })()`);
  await waitFor(cdp, `document.querySelectorAll('.comment-item').length === 2`, 6000);
  ck.ok(await cdp.evaluate(`document.querySelectorAll('.comment-item').length`) === 2, '两条无 id 评论都保留');

  await cdp.evaluate(`window.api = window.__origApi`);
  await closeTarget(target);
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
