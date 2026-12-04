/* 第370轮：歌单详情的返回按钮要按来源区分
 * 第388轮起从两分（收藏/推荐）扩展为三分（收藏/搜索/推荐）：
 * 从搜索结果点开的歌单详情，返回应回到搜索结果，而不是被扔到推荐页。 */
'use strict';
const { Checks } = require('./cdp-lib');
const fs = require('fs');
const path = require('path');

(async () => {
  const ck = new Checks('第370轮 详情返回导航');
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const s = app.indexOf('function renderSheetDetailPage(');
  const seg = app.slice(s, s + 2600);
  // 文案与动作抽到 sheetBackLabel / sheetBackExpr（第391轮），断言落在那两个函数上
  const expr = app.slice(app.indexOf('function sheetBackExpr('), app.indexOf('function sheetBackExpr(') + 800);
  ck.ok(/← 返回我的收藏/.test(expr), '按来源区分返回文案（收藏）');
  ck.ok(/← 返回搜索/.test(expr), '按来源区分返回文案（搜索）');
  ck.ok(/← 返回推荐/.test(expr), '按来源区分返回文案（推荐）');
  ck.ok(/from === "starred" \? "switchView\('favorites'\)" : from === "search" \? "backToSearch\(\)" : "loadRecommendTags\(\)"/.test(expr),
    '按来源区分返回动作');
  ck.ok(/const backAction = sheetBackExpr\(from\);/.test(seg), '渲染函数用 sheetBackExpr');
  // onclick 属性里不能用双引号（会提前闭合属性）
  ck.ok(!/onclick="switchView\("/.test(seg), 'onclick 属性内无双引号');
  ck.ok(/onclick="\$\{backAction\}"/.test(seg), '用 backAction 变量注入');
  process.exit(ck.report() ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
