let videosData = [];
let videosRefreshTimer = null;

async function renderVideos() {
  const el = document.getElementById("page-videos");
  el.innerHTML = `
    <div class="section-header">
      <h2>视频解析</h2>
    </div>
    <div class="toolbar">
      <input type="text" id="video-import-input" placeholder="粘贴抖音分享链接..." style="flex:1;min-width:200px">
      <button class="btn btn-primary" id="video-import-btn">导入解析</button>
    </div>
    <div class="filter-bar">
      <input type="text" id="video-filter-author" placeholder="按账号筛选..." style="width:160px">
      <input type="text" id="video-filter-keyword" placeholder="按名称搜索..." style="width:160px">
      <span id="video-count"></span>
    </div>
    <div id="video-list"></div>
  `;

  document.getElementById("video-import-btn").onclick = importVideo;
  document.getElementById("video-import-input").onkeydown = (e) => {
    if (e.key === "Enter") importVideo();
  };
  document.getElementById("video-filter-author").oninput = filterVideos;
  document.getElementById("video-filter-keyword").oninput = filterVideos;

  await loadVideos();

  if (videosRefreshTimer) clearInterval(videosRefreshTimer);
  videosRefreshTimer = setInterval(() => {
    const page = document.getElementById("page-videos");
    if (page && page.classList.contains("active")) loadVideos();
  }, 3000);
}

async function loadVideos() {
  try {
    videosData = await api.videos.list();
  } catch (e) {
    console.error("Failed to load videos:", e);
    return;
  }
  filterVideos();
}

function filterVideos() {
  const authorFilter = (document.getElementById("video-filter-author")?.value || "").trim().toLowerCase();
  const keywordFilter = (document.getElementById("video-filter-keyword")?.value || "").trim().toLowerCase();

  let filtered = videosData;
  if (authorFilter) {
    filtered = filtered.filter(v => (v.author_name || "").toLowerCase().includes(authorFilter));
  }
  if (keywordFilter) {
    filtered = filtered.filter(v =>
      (v.title || "").toLowerCase().includes(keywordFilter) ||
      (v.author_name || "").toLowerCase().includes(keywordFilter)
    );
  }
  renderVideoList(filtered);
}

function renderVideoList(filtered) {
  const el = document.getElementById("video-list");
  if (!el) return;

  const data = filtered || videosData;

  if (!data.length) {
    el.innerHTML = `<div class="empty-state"><p>暂无视频，粘贴抖音分享链接开始解析</p></div>`;
    return;
  }

  const countEl = document.getElementById("video-count");
  if (countEl) {
    countEl.textContent = data.length < videosData.length ? `${data.length} / ${videosData.length}` : `${videosData.length} 个视频`;
  }

  el.innerHTML = `<div class="video-grid">${data.map(v => renderVideoCard(v)).join("")}</div>`;
}

function renderVideoCard(v) {
  const isCompleted = v.status === "completed";
  const isFailed = v.status === "failed";
  const isDownloading = v.status === "downloading";

  const coverSrc = v.cover_url || "";
  const statusText = isCompleted ? "已完成" : isFailed ? "失败" : "下载中";
  const statusClass = isCompleted ? "video-status-ok" : isFailed ? "video-status-fail" : "video-status-progress";
  const sizeText = v.file_size ? formatSize(v.file_size) : (isDownloading ? `${v.progress}%` : "-");

  return `
    <div class="video-card" data-id="${v.id}">
      <div class="video-card-cover" onclick="${isCompleted ? `playVideo('${v.id}')` : ''}" style="${isCompleted ? 'cursor:pointer' : ''}">
        ${coverSrc ? `<img src="${coverSrc}" alt="" loading="lazy">` : `<div class="video-card-cover-placeholder"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg></div>`}
        ${isCompleted ? `<div class="video-card-play-icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="10" fill="rgba(0,0,0,0.5)"/><polygon points="10,7 10,17 18,12" fill="white"/></svg></div>` : ""}
        ${isDownloading ? `<div class="video-card-progress"><div class="video-card-progress-bar" style="width:${v.progress}%"></div></div>` : ""}
        <span class="video-status ${statusClass}">${statusText}</span>
      </div>
      <div class="video-card-body">
        <div class="video-card-title" title="${escHtml(v.title || "")}">${escHtml(truncate(v.title || "无标题", 40))}</div>
        <div class="video-card-author">${escHtml(v.author_name || "未知作者")}</div>
        <div class="video-card-meta">
          <span>${sizeText}</span>
          <span>${v.duration ? formatDuration(v.duration) : ""}</span>
        </div>
        <div class="video-card-actions">
          ${isCompleted ? `<button class="btn btn-sm btn-ghost" onclick="playVideo('${v.id}')">播放</button>` : ""}
          ${isCompleted ? `<button class="btn btn-sm btn-ghost" onclick="openVideoFolder('${v.id}')">打开目录</button>` : ""}
          <button class="btn btn-sm btn-ghost" onclick="videoSubtitleAction('${v.id}')">${v.has_subtitle ? "查看字幕" : "生成字幕"}</button>
          <button class="btn btn-sm btn-ghost" onclick="openVideoWeb('${v.aweme_id}')">跳转网页</button>
          <button class="btn btn-sm btn-danger" onclick="deleteVideo('${v.id}')">删除</button>
        </div>
      </div>
    </div>
  `;
}

function playVideo(videoId) {
  const v = videosData.find(x => x.id === videoId);
  if (!v || !v.file_url) return;

  const backendBase = API_BASE.replace("/api", "");
  const videoUrl = `${backendBase}${v.file_url}`;

  const player = document.getElementById("video-preview-player");
  const title = document.getElementById("video-preview-title");
  if (player) {
    player.src = videoUrl;
    player.load();
  }
  if (title) {
    title.textContent = v.title || v.author_name || "视频播放";
  }
  document.getElementById("video-preview-overlay").style.display = "flex";
  if (player) initPlayerPreview(player);

  // Load subtitles
  const srtUrl = v.file_url.replace(/\.(mp4|ts|mkv)$/, ".srt");
  loadVideoSubtitle(`${backendBase}${srtUrl}`);
}

function closeVideoPreview(e) {
  if (e && e.target !== e.currentTarget) return;
  clearPlayerPreview();
  clearVideoSubtitle();
  const overlay = document.getElementById("video-preview-overlay");
  overlay.style.display = "none";
  const player = document.getElementById("video-preview-player");
  if (player) {
    player.pause();
    player.src = "";
  }
}

function openVideoFolder(videoId) {
  const v = videosData.find(x => x.id === videoId);
  if (!v || !v.file_path) return;
  if (window.electronAPI) {
    const folder = v.file_path.substring(0, v.file_path.lastIndexOf("\\"));
    window.electronAPI.openFolder(folder);
  }
}

async function importVideo() {
  const input = document.getElementById("video-import-input");
  const text = input.value.trim();
  if (!text) return;

  const btn = document.getElementById("video-import-btn");
  btn.disabled = true;
  btn.textContent = "解析中...";

  try {
    await api.videos.import(text);
    input.value = "";
    await loadVideos();
    showToast("导入成功，正在下载");
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "导入解析";
  }
}

async function videoSubtitleAction(videoId) {
  const v = videosData.find(x => x.id === videoId);
  if (!v) return;

  if (v.has_subtitle) {
    viewVideoSubtitle(videoId);
    return;
  }

  try {
    const result = await api.videos.subtitle(videoId);
    if (result.ok) {
      showToast("字幕生成成功");
      await loadVideos();
    } else {
      showToast(result.error || "字幕生成失败", "error");
    }
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function viewVideoSubtitle(videoId) {
  const v = videosData.find(x => x.id === videoId);
  if (!v || !v.file_url) return;

  try {
    const srtUrl = API_BASE.replace("/api", "") + v.file_url.replace(/\.(mp4|ts|mkv)$/, ".srt");
    const resp = await fetch(srtUrl);
    if (!resp.ok) { showToast("字幕文件不存在", "error"); return; }
    const text = await resp.text();
    showSubtitleModal(text);
  } catch (e) {
    showToast("加载字幕失败: " + e.message, "error");
  }
}

function showSubtitleModal(text) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal" style="width:700px;max-height:80vh;display:flex;flex-direction:column">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
        <h3>字幕内容</h3>
        <button class="preview-close-btn" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <textarea readonly style="flex:1;min-height:200px;padding:12px;border:1px solid var(--border);border-radius:6px;font-size:12px;line-height:1.6;font-family:monospace;background:var(--card-bg);color:var(--text);outline:none;resize:none">${escHtml(text)}</textarea>
      <div style="display:flex;justify-content:flex-end;margin-top:12px">
        <button class="btn btn-primary btn-sm" onclick="copySubtitle(this)">复制</button>
      </div>
    </div>
  `;
  overlay.addEventListener("click", (e) => {
    if (!e.target.closest(".modal")) overlay.remove();
  });
  document.body.appendChild(overlay);
}

function openVideoWeb(awemeId) {
  const url = `https://www.douyin.com/video/${awemeId}`;
  if (window.electronAPI) {
    window.electronAPI.openExternal(url);
  } else {
    window.open(url, "_blank");
  }
}

async function deleteVideo(videoId) {
  if (!confirm("确定删除该视频？")) return;
  try {
    await api.videos.remove(videoId);
    await loadVideos();
    showToast("已删除");
  } catch (e) {
    showToast(e.message, "error");
  }
}


