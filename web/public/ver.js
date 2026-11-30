/**
 * 前端版本自检脚本（独立于 app.js）。
 *
 * 为什么需要它：Cloudflare 面板配置了 Cache Everything，HTML 与 JS 都会被缓存，
 * 源站的 Cache-Control / CDN-Cache-Control 全部被忽略 —— 用户可能长时间
 * 加载到旧前端，而 app.js 本身可能就是那个旧版本，无法自检。
 *
 * 本脚本走 /api/static/ 前缀（Cloudflare 侧为 DYNAMIC，永不缓存），
 * 因此即便 HTML 是旧的，本脚本也一定是新的，能可靠地发现问题并触发刷新。
 *
 * 逻辑：比对服务端 /api/version 与页面内记录的版本；不一致则强制刷新一次
 * （用 cache-busting 参数绕开 CDN 的旧缓存对象）。同一版本只刷一次，防循环。
 */
(function () {
  try {
    var KEY = "mf_ver_checked";
    var cur = window.__MF_VER__ || "";
    if (!cur) return; // 版本号未注入（如本地 file:// 打开）→ 跳过
    var already = sessionStorage.getItem(KEY);
    fetch("/api/version", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.version) return;
        if (v.version === cur) { sessionStorage.setItem(KEY, "1"); return; }
        if (already === v.version) return; // 已刷新过仍不一致 → 不再刷（防循环）
        sessionStorage.setItem(KEY, v.version);
        location.replace(location.pathname + "?_r=" + Date.now() + location.hash);
      })
      .catch(function () { /* 网络异常：忽略，继续用当前版本 */ });
  } catch (e) { /* ignore */ }
})();
