/**
 * 迷你播放器窗口（对齐桌面端 renderer-minimode）。
 * 独立 popup + BroadcastChannel 与主窗口同步：主窗口推歌名/封面/当前歌词/进度/播放态，
 * 本窗口只回传控制命令，不自己维护播放状态，避免双向同步互相覆盖。
 */
(function () {
  "use strict";
  const CHANNEL = "musicfree-mini";
  // 打开本窗口的主窗口实例 ID。BroadcastChannel 会把所有本站标签页的消息都广播过来，
  // 只认自己所属主窗口的 state，避免两个标签页同时播歌时显示来回跳。
  const FROM = new URLSearchParams(location.search).get("from") || "";
  const $ = (id) => document.getElementById(id);
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;
  let state = { title: "", artist: "", artwork: "", line: "", playing: false, progress: 0 };
  let lastArt = "";

  function send(msg) { if (channel) channel.postMessage({ ...msg, from: FROM }); }
  function proxy(url) {
    if (!url) return "";
    if (/^(data:|blob:|\/api\/)/i.test(url)) return url;
    return "/api/proxy?url=" + encodeURIComponent(url);
  }
  function render() {
    const label = state.line || state.title || "♪";
    $("miniLine").textContent = label + (state.line ? "" : (state.artist ? " - " + state.artist : ""));
    $("miniPlay").textContent = state.playing ? "⏸" : "▶";
    $("miniProgressFill").style.width = Math.max(0, Math.min(100, Number(state.progress) || 0)) + "%";
    const art = proxy(state.artwork);
    if (art !== lastArt) {
      lastArt = art;
      $("miniArt").src = art;
      $("miniBg").style.backgroundImage = art ? `url("${art.replace(/"/g, "%22")}")` : "none";
    }
    document.title = state.title ? "迷你播放器 · " + state.title : "迷你播放器";
  }

  if (channel) {
    channel.onmessage = (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.from !== FROM) return; // 忽略其他标签页主窗口推来的状态
      if (msg.type === "state") {
        state = {
          title: msg.title || "", artist: msg.artist || "", artwork: msg.artwork || "",
          line: msg.line || "", playing: !!msg.playing, progress: Number(msg.progress) || 0,
        };
        render();
      } else if (msg.type === "bye") {
        try { window.close(); } catch {}
      }
    };
  } else {
    $("miniLine").textContent = "当前浏览器不支持跨窗口同步";
  }

  $("miniPrev").onclick = () => send({ type: "command", action: "prev" });
  $("miniPlay").onclick = () => send({ type: "command", action: "toggle" });
  $("miniNext").onclick = () => send({ type: "command", action: "next" });
  $("miniClose").onclick = () => { send({ type: "command", action: "close" }); try { window.close(); } catch {} };
  $("miniArt").ondblclick = () => { send({ type: "command", action: "focus" }); };
  // 双击背景也回主窗口（对齐桌面端封面双击 showMainWindow）
  $("miniBg").ondblclick = () => { send({ type: "command", action: "focus" }); };

  window.addEventListener("beforeunload", () => send({ type: "bye" }));
  send({ type: "hello" });
  render();
})();
