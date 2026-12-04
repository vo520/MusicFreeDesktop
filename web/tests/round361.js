/* 第361轮：实测——切歌后评论面板标题与内容都换成新歌 */
'use strict';
const { Checks } = require('./cdp-lib');
const { openPage, sleep, resetState } = require('./cdp-lib');
const URL = process.env.MF_URL || 'http://127.0.0.1:8080/';

(async () => {
  const ck = new Checks('第361轮 评论跟随实测');
  const { cdp } = await openPage(URL);
  try {
    await resetState(cdp);
    await cdp.navigate(URL); await cdp.waitReady(600);
    await sleep(500);
    const r = JSON.parse(await cdp.evaluate(`(async () => {
      window.__commentCalls = [];
      const orig = window.api;
      window.api = async function(u) {
        if (String(u).includes('/api/comment')) {
          const id = String(u).match(/id=([^&]*)/)[1];
          window.__commentCalls.push(id);
          return { data: [{ id:'c1', nickName:'N', comment:'评论-'+id, createAt:'2026-01-01' }], isEnd:true };
        }
        return orig.apply(this, arguments);
      };
      openCommentPanel({ title:'歌曲A', artist:'甲', platform:'test', id:'A' });
      await new Promise(r=>setTimeout(r,400));
      const beforeTitle = document.querySelector('#commentSong').textContent;
      playlist = [{title:'歌曲B',artist:'乙',platform:'test',id:'B'}];
      playIndex(0);
      await new Promise(r=>setTimeout(r,700));
      return JSON.stringify({
        beforeTitle,
        afterTitle: document.querySelector('#commentSong').textContent,
        calls: [...window.__commentCalls],
        comment: (document.querySelector('#commentList .comment-body')||{}).textContent || '',
      });
    })()`));
    ck.ok(r.beforeTitle === '歌曲A', '初始标题是歌曲A', r.beforeTitle);
    ck.ok(r.afterTitle === '歌曲B', '切歌后标题变成歌曲B', r.afterTitle);
    ck.ok(r.calls.includes('B'), '切歌后请求了新歌的评论', r.calls.join(','));
    ck.ok(/评论-B/.test(r.comment), '评论内容换成新歌的', r.comment);
    ck.ok(!/评论-A/.test(r.comment), '旧歌评论已清掉', r.comment);
  } finally {
    process.exit(ck.report() ? 0 : 1);
  }
})().catch((e) => { console.error(e); process.exit(1); });
