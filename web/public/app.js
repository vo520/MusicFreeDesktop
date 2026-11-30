const $ = (id) => document.getElementById(id);
const audio = $("audio");
let plugins = [];
let enabledSources = new Set();
let playlist = [];
let currentIndex = -1;
let lrcLines = [];
let currentView = "search";

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), 2600);
}

function fmtTime(s) {
  if (!isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function proxy(url, referer) {
  return `/api/proxy?url=${encodeURIComponent(url)}${referer ? "&referer=" + encodeURIComponent(referer) : ""}`;
}

// 初始化
async function init() {
  try {
    const r = await fetch("/api/plugins").then((x) => x.json());
    plugins = r.plugins || [];
    const searchable = plugins.filter((p) => p.methods.includes("search"));
    enabledSources = new Set(searchable.map((p) => p.name));
    renderSources();
    fillToplistSources();
    fillRecommendSources();
    toast(`已加载 ${plugins.length} 个音源`);
  } catch (e) {
    toast("插件加载失败: " + e.message);
  }
}

function renderSources() {
  const box = $("sourceList");
  const searchable = plugins.filter((p) => p.methods.includes("search"));
  box.innerHTML = searchable
    .map(
      (p) => `<div class="source-item ${enabledSources.has(p.name) ? "" : "off"}" data-name="${esc(p.name)}">
        <span class="source-dot"></span><span class="source-name">${esc(p.name)}</span>
      </div>`,
    )
    .join("");
  box.querySelectorAll(".source-item").forEach((el) => {
    el.onclick = () => {
      const name = el.dataset.name;
      if (enabledSources.has(name)) enabledSources.delete(name);
      else enabledSources.add(name);
      el.classList.toggle("off");
    };
  });
}

function renderPluginList() {
  const content = $("content");
  content.innerHTML = `<div style="margin-bottom:14px;color:var(--muted);font-size:13px">共 ${plugins.length} 个音源插件，灰色表示该音源当前被筛选关闭</div>` +
    plugins
      .map(
        (p) => `<div class="plugin-card">
          <div class="plugin-icon">🎵</div>
          <div class="plugin-info">
            <div class="plugin-name">${esc(p.name)}</div>
            <div class="plugin-meta">版本 ${esc(p.version || "-")} · ${p.methods.length} 个能力</div>
          </div>
          <div class="plugin-methods">${p.methods.slice(0, 3).join(", ")}${p.methods.length > 3 ? "..." : ""}</div>
        </div>`,
      )
      .join("");
}

function fillToplistSources() {
  const sel = $("toplistSource");
  const withTop = plugins.filter((p) => p.methods.includes("getTopLists"));
  sel.innerHTML = `<option value="">全部音源</option>` +
    withTop.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("");
}

// 榜单广场缓存
let allToplistData = [];

function fillRecommendSources() {
  const sel = $("recommendSource");
  const withRec = plugins.filter((p) => p.methods.includes("getRecommendSheetsByTag"));
  sel.innerHTML = withRec.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("");
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// 导航
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentView = btn.dataset.view;
    $("searchBox").style.display = currentView === "search" ? "flex" : "none";
    $("toplistSource").style.display = currentView === "toplists" ? "block" : "none";
    $("recommendSource").style.display = currentView === "recommend" ? "block" : "none";
    $("viewTitle").textContent = {
      search: "搜索音乐", recommend: "推荐歌单", latest: "最新歌曲",
      toplists: "排行榜", plugins: "音源管理",
    }[currentView];
    if (currentView === "toplists") loadToplists();
    else if (currentView === "recommend") loadRecommendTags();
    else if (currentView === "latest") loadLatest();
    else if (currentView === "plugins") renderPluginList();
    else $("content").innerHTML = `<div class="empty-state"><div class="empty-icon">🎵</div><div>输入关键词开始搜索</div><div class="empty-hint">结果按音源分组，点击歌曲即可播放</div></div>`;
  };
});
$("recommendSource").onchange = () => { if (currentView === "recommend") loadRecommendTags(); };
$("toplistSource").onchange = () => { if (currentView === "toplists") loadToplists(); };

// 搜索
async function doSearch() {
  const kw = $("searchInput").value.trim();
  if (!kw) return toast("请输入关键词");
  $("content").innerHTML = `<div class="loading">搜索中...</div>`;
  const sources = [...enabledSources].map(encodeURIComponent).join(",");
  try {
    const r = await fetch(`/api/search?keyword=${encodeURIComponent(kw)}&page=1&platform=${sources}`).then((x) => x.json());
    const groups = r.data || [];
    if (!groups.length) {
      $("content").innerHTML = `<div class="empty-state"><div class="empty-icon">😔</div><div>没有找到结果</div><div class="empty-hint">试试其他关键词，或检查左侧音源筛选</div></div>`;
      return;
    }
    let globalIndex = 0;
    $("content").innerHTML = groups
      .map((g) => {
        if (g.error && !g.data.length) {
          return `<div class="source-group"><div class="source-group-header"><span>${esc(g.platform)}</span><span class="source-error">${esc(g.error)}</span></div></div>`;
        }
        return `<div class="source-group">
          <div class="source-group-header"><span>${esc(g.platform)}</span><span class="source-badge">${g.data.length} 首</span></div>
          <div class="song-list">${g.data
            .map((s) => {
              const idx = globalIndex++;
              return songRow(s, idx);
            })
            .join("")}</div>
        </div>`;
      })
      .join("");
    window.__songs = groups.flatMap((g) => g.data || []);
    bindSongRows();
  } catch (e) {
    $("content").innerHTML = `<div class="empty-state"><div>搜索失败</div><div class="empty-hint">${esc(e.message)}</div></div>`;
  }
}
$("searchBtn").onclick = doSearch;
$("searchInput").onkeydown = (e) => { if (e.key === "Enter") doSearch(); };

function songRow(s, i) {
  return `<div class="song-row" data-i="${i}">
    <div class="song-index">${String(i + 1).padStart(2, "0")}</div>
    ${s.artwork ? `<img class="song-art" src="${proxy(s.artwork)}" loading="lazy" onerror="this.style.visibility='hidden'">` : `<div class="song-art"></div>`}
    <div class="song-main">
      <div class="song-title">${esc(s.title)}</div>
      <div class="song-meta">${esc(s.artist)}${s.album ? " · " + esc(s.album) : ""}</div>
    </div>
    <div class="song-duration">${s.duration ? fmtTime(s.duration) : ""}</div>
    <div class="play-hint">▶ 播放</div>
  </div>`;
}

function bindSongRows() {
  document.querySelectorAll(".song-row").forEach((row) => {
    row.onclick = () => {
      playlist = window.__songs || [];
      playIndex(+row.dataset.i);
    };
  });
}

// 推荐歌单：分类标签 → 歌单网格 → 歌单歌曲
async function loadRecommendTags() {
  const platform = $("recommendSource").value;
  if (!platform) return;
  $("content").innerHTML = `<div class="loading">加载推荐分类...</div>`;
  try {
    const r = await fetch(`/api/recommend-tags?platform=${encodeURIComponent(platform)}`).then((x) => x.json());
    const entry = (r.data || []).find((e) => e.platform === platform);
    const groups = entry?.groups || [];
    if (!groups.length) {
      $("content").innerHTML = `<div class="empty-state"><div>该音源暂无推荐歌单</div><div class="empty-hint">${esc(entry?.error || "试试其它音源")}</div></div>`;
      return;
    }
    $("content").innerHTML = groups
      .map(
        (g, gi) => `<div class="source-group">
        <div class="source-group-header"><span>${esc(g.title)}</span><span class="source-badge">${g.data.length} 个分类</span></div>
        <div class="tag-grid">${g.data
          .map((t, ti) => `<button class="tag-chip" data-g="${gi}" data-t="${ti}">${esc(t.title)}</button>`)
          .join("")}</div>
      </div>`,
      )
      .join("");
    window.__tagGroups = groups;
    $("content").querySelectorAll(".tag-chip").forEach((chip) => {
      chip.onclick = () => {
        const tag = groups[+chip.dataset.g].data[+chip.dataset.t];
        loadRecommendSheets(tag);
      };
    });
  } catch (e) {
    $("content").innerHTML = `<div class="empty-state"><div>加载失败</div><div class="empty-hint">${esc(e.message)}</div></div>`;
  }
}

async function loadRecommendSheets(tag) {
  const platform = $("recommendSource").value;
  $("content").innerHTML = `<div class="loading">加载「${esc(tag.title)}」歌单...</div>`;
  try {
    const r = await fetch(
      `/api/recommend-sheets?platform=${encodeURIComponent(platform)}&tag=${encodeURIComponent(JSON.stringify(tag))}&page=1`,
    ).then((x) => x.json());
    const sheets = r.data || [];
    if (!sheets.length) {
      $("content").innerHTML = `<div class="empty-state"><div>暂无歌单</div><div class="empty-hint">${esc(r.error || "换个分类试试")}</div></div>`;
      return;
    }
    $("content").innerHTML = `<div style="margin-bottom:14px"><button class="text-btn" onclick="loadRecommendTags()">← 返回分类</button></div>
      <div class="sheet-grid">${sheets
        .map(
          (s, i) => `<div class="sheet-card" data-i="${i}">
            ${s.artwork ? `<img class="sheet-cover" src="${proxy(s.artwork)}" loading="lazy" onerror="this.style.visibility='hidden'">` : `<div class="sheet-cover sheet-cover-ph">🎵</div>`}
            <div class="sheet-title">${esc(s.title)}</div>
            ${s.songCount ? `<div class="sheet-count">${s.songCount} 首</div>` : ""}
          </div>`,
        )
        .join("")}</div>`;
    window.__recommendSheets = sheets;
    $("content").querySelectorAll(".sheet-card").forEach((card) => {
      card.onclick = () => loadSheetSongs(sheets[+card.dataset.i]);
    });
  } catch (e) {
    toast("加载歌单失败: " + e.message);
  }
}

async function loadSheetSongs(sheet) {
  const platform = $("recommendSource").value;
  $("content").innerHTML = `<div class="loading">加载歌单歌曲...</div>`;
  try {
    const r = await fetch(
      `/api/sheet?platform=${encodeURIComponent(platform)}&id=${encodeURIComponent(sheet.id)}&sheet=${encodeURIComponent(JSON.stringify(sheet))}&page=1`,
    ).then((x) => x.json());
    const songs = r.data || [];
    playlist = songs;
    $("content").innerHTML = `<div style="margin-bottom:14px"><button class="text-btn" onclick="loadRecommendTags()">← 返回推荐</button></div>
      <div class="source-group"><div class="source-group-header"><span>${esc(sheet.title)}</span><span class="source-badge">${songs.length} 首</span></div>
      <div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div></div>`;
    window.__songs = songs;
    bindSongRows();
  } catch (e) {
    toast("加载失败: " + e.message);
  }
}

// 最新歌曲：聚合各音源新歌榜
async function loadLatest() {
  $("content").innerHTML = `<div class="loading">加载最新歌曲...</div>`;
  try {
    const r = await fetch("/api/latest").then((x) => x.json());
    const groups = r.data || [];
    if (!groups.length) {
      $("content").innerHTML = `<div class="empty-state"><div>暂无最新歌曲</div><div class="empty-hint">音源榜单接口可能失效</div></div>`;
      return;
    }
    let globalIndex = 0;
    const flat = [];
    $("content").innerHTML = groups
      .map((g) => {
        const header = `<div class="source-group-header"><span>${esc(g.platform)} · ${esc(g.listTitle)}</span><span class="source-badge">${g.data.length} 首</span></div>`;
        const rows = g.data
          .map((s) => {
            const idx = globalIndex++;
            flat.push(s);
            return songRow(s, idx);
          })
          .join("");
        return `<div class="source-group">${header}<div class="song-list">${rows}</div></div>`;
      })
      .join("");
    window.__songs = flat;
    bindSongRows();
  } catch (e) {
    $("content").innerHTML = `<div class="empty-state"><div>加载失败</div><div class="empty-hint">${esc(e.message)}</div></div>`;
  }
}

// 排行榜广场：一次展示所有音源的榜单
async function loadToplists() {
  const filter = $("toplistSource").value; // 空 = 全部音源
  $("content").innerHTML = `<div class="loading">加载榜单广场...</div>`;
  try {
    if (!allToplistData.length) {
      const r = await fetch("/api/all-toplists").then((x) => x.json());
      allToplistData = r.data || [];
    }
    const sources = filter ? allToplistData.filter((s) => s.platform === filter) : allToplistData;
    if (!sources.length) {
      $("content").innerHTML = `<div class="empty-state"><div>暂无榜单数据</div><div class="empty-hint">该音源榜单接口可能失效</div></div>`;
      return;
    }
    const total = sources.reduce((n, s) => n + s.total, 0);
    const usable = sources.reduce((n, s) => n + (s.usable || 0), 0);
    const icons = ["🔥", "🎵", "🌟", "📈", "🌏", "🇨🇳", "🎧", "💿"];
    const refs = [];
    let gi = 0;
    $("content").innerHTML =
      `<div class="toplist-summary">共 <b>${total}</b> 个榜单 · ${sources.length} 个音源 · <span class="usable-count">${usable} 个可播放</span></div>` +
      sources
        .map((s) => {
          const groupsHtml = s.groups
            .map((g) => {
              const cards = g.sheets
                .map((t) => {
                  const ref = { platform: s.platform, sheet: t };
                  const idx = gi++;
                  refs[idx] = ref;
                  const off = t.available === false;
                  const desc = off
                    ? `<span class="toplist-off">接口失效</span>`
                    : t.songCount
                      ? `${t.songCount} 首 · 点击查看`
                      : esc((t.description || "点击查看歌曲").slice(0, 24));
                  return `<div class="toplist-card ${off ? "toplist-card-off" : ""}" data-i="${idx}">
                    <div class="toplist-card-icon">${off ? "🚫" : icons[idx % icons.length]}</div>
                    <div class="toplist-card-title">${esc(t.title)}</div>
                    <div class="toplist-card-desc">${desc}</div>
                  </div>`;
                })
                .join("");
              return `<div class="toplist-subgroup"><div class="toplist-subgroup-title">${esc(g.title)} · ${g.sheets.length} 榜</div><div class="toplist-grid">${cards}</div></div>`;
            })
            .join("");
          return `<div class="toplist-source-group">
            <div class="source-group-header"><span>${esc(s.platform)}</span><span class="source-badge">${s.total} 榜</span></div>
            ${groupsHtml}
          </div>`;
        })
        .join("");
    $("content").querySelectorAll(".toplist-card").forEach((card) => {
      card.onclick = () => {
        const ref = refs[+card.dataset.i];
        if (!ref) return;
        if (ref.sheet.available === false) {
          return toast("该榜单的音源接口已失效，换个榜单试试");
        }
        loadToplistDetail(ref.sheet, ref.platform);
      };
    });
  } catch (e) {
    $("content").innerHTML = `<div class="empty-state"><div>加载失败</div><div class="empty-hint">${esc(e.message)}</div></div>`;
  }
}

async function loadToplistDetail(list, platform) {
  $("content").innerHTML = `<div class="loading">加载榜单内容...</div>`;
  try {
    const r = await fetch(`/api/toplist?platform=${encodeURIComponent(platform)}&id=${encodeURIComponent(JSON.stringify(list))}&page=1`).then((x) => x.json());
    const songs = r.data || [];
    playlist = songs;
    $("content").innerHTML = `<div style="margin-bottom:14px"><button class="text-btn" onclick="loadToplists()">← 返回榜单广场</button></div>
      <div class="source-group"><div class="source-group-header"><span>${esc(platform)} · ${esc(list.title || list.name || "榜单")}</span><span class="source-badge">${songs.length} 首</span></div>
      <div class="song-list">${songs.map((s, i) => songRow(s, i)).join("")}</div></div>`;
    window.__songs = songs;
    bindSongRows();
  } catch (e) {
    toast("加载失败: " + e.message);
  }
}

// 播放
async function playIndex(i) {
  if (i < 0 || i >= playlist.length) return;
  currentIndex = i;
  const song = playlist[i];
  $("trackTitle").textContent = song.title;
  $("trackArtist").textContent = `${song.artist} — ${song.platform}`;
  if (song.artwork) $("trackArt").src = proxy(song.artwork);
  else $("trackArt").src = "";
  document.querySelectorAll(".song-row").forEach((r, idx) => r.classList.toggle("playing", idx === i));
  toast(`解析音源: ${song.platform}...`);
  try {
    const r = await fetch("/api/url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: song.platform, song, quality: $("quality").value }),
    }).then((x) => x.json());
    if (r.error || !r.url) return toast(r.error || "无法播放");
    audio.src = proxy(r.url, (r.headers && r.headers.Referer) || "https://music.163.com/");
    audio.play().catch(() => toast("浏览器阻止自动播放，请点播放按钮"));
    loadLyric(song);
  } catch (e) {
    toast("播放失败: " + e.message);
  }
}

$("playBtn").onclick = () => {
  if (!audio.src) return toast("请先选择歌曲");
  if (audio.paused) audio.play();
  else audio.pause();
};
$("prevBtn").onclick = () => playIndex((currentIndex - 1 + playlist.length) % playlist.length);
$("nextBtn").onclick = () => playIndex((currentIndex + 1) % playlist.length);
audio.onplay = () => ($("playBtn").textContent = "⏸");
audio.onpause = () => ($("playBtn").textContent = "▶");
audio.onended = () => playIndex((currentIndex + 1) % playlist.length);
audio.onloadedmetadata = () => updateTime();
audio.ontimeupdate = () => {
  updateTime();
  highlightLyric(audio.currentTime);
};
function updateTime() {
  $("timeInfo").textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(audio.duration)}`;
  $("progressFill").style.width = audio.duration ? (audio.currentTime / audio.duration) * 100 + "%" : "0";
}
$("progressWrap").onclick = (e) => {
  if (!audio.duration) return;
  const rect = $("progressWrap").getBoundingClientRect();
  audio.currentTime = ((e.clientX - rect.left) / rect.width) * audio.duration;
};
$("volume").oninput = (e) => (audio.volume = parseFloat(e.target.value));
$("quality").onchange = () => { if (currentIndex >= 0) playIndex(currentIndex); };

// 歌词
async function loadLyric(song) {
  $("lyricContent").innerHTML = `<div class="loading">加载歌词...</div>`;
  try {
    const r = await fetch("/api/lyric", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: song.platform, song }),
    }).then((x) => x.json());
    parseLyric(r.lyric || "");
  } catch (e) {
    $("lyricContent").innerHTML = `<div class="loading">暂无歌词</div>`;
  }
}
function parseLyric(text) {
  lrcLines = [];
  const regex = /\[(\d{2}):(\d{2}(?:\.\d+)?)\](.*)/g;
  let m;
  while ((m = regex.exec(text)) !== null) {
    const time = parseInt(m[1]) * 60 + parseFloat(m[2]);
    const content = m[3].trim();
    if (content) lrcLines.push({ time, content });
  }
  lrcLines.sort((a, b) => a.time - b.time);
  if (!lrcLines.length) {
    $("lyricContent").innerHTML = `<div class="loading">暂无歌词</div>`;
    return;
  }
  $("lyricContent").innerHTML = lrcLines
    .map((l, i) => `<div class="lyric-line" data-i="${i}">${esc(l.content)}</div>`)
    .join("");
}
function highlightLyric(t) {
  let active = -1;
  for (let i = 0; i < lrcLines.length; i++) {
    if (lrcLines[i].time <= t) active = i;
    else break;
  }
  document.querySelectorAll(".lyric-line").forEach((el, i) => el.classList.toggle("active", i === active));
  if (active >= 0) {
    const el = document.querySelector(`.lyric-line[data-i="${active}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}
$("lyricBtn").onclick = () => $("lyricPanel").classList.toggle("open");
$("lyricClose").onclick = () => $("lyricPanel").classList.remove("open");

init();

// 支持 #toplists / #recommend / #latest 直达（便于验证与分享）
(function routeFromHash() {
  const view = location.hash.replace("#", "");
  if (!view) return;
  const btn = document.querySelector(`.nav-item[data-view="${view}"]`);
  if (btn) setTimeout(() => btn.click(), 300);
})();
