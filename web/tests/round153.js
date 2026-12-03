/* 第157轮：推荐与歌单接口的参数校验与契约 */
'use strict';
const { Checks } = require('./cdp-lib');
const BASE = process.env.MF_URL || 'http://127.0.0.1:8080';

async function get(path) {
  const r = await fetch(BASE + path);
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, text, data };
}

(async () => {
  const ck = new Checks('第157轮 推荐歌单接口');

  // 1) 推荐标签：每组要有 platform / groups 数组
  const tags = await get('/api/recommend-tags');
  ck.ok(tags.status === 200, '推荐标签返回 200', `${tags.status} ${tags.text.slice(0, 60)}`);
  ck.ok(Array.isArray(tags.data?.data), '推荐标签返回数组', tags.text.slice(0, 100));
  const badGroup = (tags.data?.data || []).filter((g) => !g.platform || !Array.isArray(g.groups));
  ck.ok(badGroup.length === 0, '每个标签组都有 platform/groups', JSON.stringify(badGroup).slice(0, 150));

  // 2) 未知平台的推荐标签 → 404 而不是空数组
  const badTag = await get('/api/recommend-tags?platform=NotExist');
  ck.ok(badTag.status === 404, '未知平台的推荐标签返回 404', `${badTag.status} ${badTag.text.slice(0, 80)}`);
  ck.ok(/不存在|不支持/.test(badTag.data?.error || ''), '404 有可读文案', badTag.text.slice(0, 120));

  // 3) 推荐歌单：缺 tag → 400
  const noTag = await get('/api/recommend-sheets?platform=猫耳FM');
  ck.ok(noTag.status === 400, '缺 tag 返回 400', `${noTag.status} ${noTag.text.slice(0, 80)}`);

  // 4) 推荐歌单：未知平台 → 404
  const badSheet = await get('/api/recommend-sheets?platform=NotExist&tag=' + encodeURIComponent(JSON.stringify({ title: 'x', platform: 'NotExist' })));
  ck.ok(badSheet.status === 404, '未知平台的推荐歌单返回 404', `${badSheet.status} ${badSheet.text.slice(0, 80)}`);

  // 5) 歌单详情：缺 id → 400
  const noSheetId = await get('/api/sheet?platform=猫耳FM');
  ck.ok(noSheetId.status === 400, '缺 id 的歌单返回 400', `${noSheetId.status} ${noSheetId.text.slice(0, 80)}`);

  // 6) 歌单详情：未知平台 → 404
  const badSheetDetail = await get('/api/sheet?platform=NotExist&id=1');
  ck.ok(badSheetDetail.status === 404, '未知平台的歌单详情返回 404', `${badSheetDetail.status} ${badSheetDetail.text.slice(0, 80)}`);

  // 7) 有效请求：结构完整
  const tags2 = await get('/api/recommend-tags?platform=猫耳FM');
  const firstTag = (tags2.data?.data || [])[0]?.groups?.[0];
  if (firstTag) {
    const sheets = await get('/api/recommend-sheets?platform=' + encodeURIComponent('猫耳FM')
      + '&tag=' + encodeURIComponent(JSON.stringify(firstTag)));
    ck.ok(sheets.status === 200, '有效 tag 的推荐歌单返回 200', `${sheets.status} ${sheets.text.slice(0, 80)}`);
    ck.ok(Array.isArray(sheets.data?.data), '推荐歌单返回数组', sheets.text.slice(0, 100));
    ck.ok(typeof sheets.data?.isEnd === 'boolean', '推荐歌单带 isEnd', sheets.text.slice(0, 120));
    const badItem = (sheets.data?.data || []).filter((x) => !x.platform || x.id === undefined);
    ck.ok(badItem.length === 0, '每个歌单项都有 platform/id', JSON.stringify(badItem).slice(0, 150));
  } else {
    ck.ok(true, '猫耳FM 无推荐分类（跳过推荐歌单断言）');
  }

  process.exit(ck.report() ? 0 : 1);
})();
