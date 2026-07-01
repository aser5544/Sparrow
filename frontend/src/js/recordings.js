let recordingsData = [];
let recordingsFilterAnchor = "";
let recordingsFilterFormat = "";

onWs("recording_status", (data) => {
  if (data.event === "completed" || data.event === "failed") {
    renderRecordings();
  }
});

async function renderRecordings() {
  const container = document.getElementById("page-recordings");

  let rooms = [];
  try {
    rooms = await api.rooms.list();
  } catch (e) { }

  const anchors = [...new Set(rooms.map((r) => r.name).filter(Boolean))];

  try {
    recordingsData = await api.recordings.listAll(recordingsFilterAnchor, recordingsFilterFormat);
    const data = recordingsData;
    const totalSize = data.reduce((s, r) => s + r.size, 0);
    const filteredTotal = data.length;

    container.innerHTML = `
      <div class="section-header">
        <h2>录制文件</h2>
      </div>
      <div class="filter-bar">
        <select id="filter-anchor">
          <option value="">全部主播</option>
          ${anchors.map((a) => `<option value="${a}" ${recordingsFilterAnchor === a ? "selected" : ""}>${a}</option>`).join("")}
        </select>
        <select id="filter-format">
          <option value="">全部格式</option>
          <option value="ts" ${recordingsFilterFormat === "ts" ? "selected" : ""}>TS</option>
          <option value="mp4" ${recordingsFilterFormat === "mp4" ? "selected" : ""}>MP4</option>
        </select>
        <button class="btn btn-ghost btn-sm" onclick="renderRecordings()">⟳ 刷新</button>
        <span style="margin-left:auto;color:#888;font-size:13px">
          共 ${filteredTotal} 个文件，总计 ${formatSize(totalSize)}
        </span>
      </div>
      <div id="rec-list" style="flex:1;overflow-y:auto"></div>
    `;

    renderRecordingCards(data);

    document.getElementById("filter-anchor").addEventListener("change", (e) => {
      recordingsFilterAnchor = e.target.value;
      renderRecordings();
    });
    document.getElementById("filter-format").addEventListener("change", (e) => {
      recordingsFilterFormat = e.target.value;
      renderRecordings();
    });
  } catch (e) {
    container.innerHTML = `<p style="color:#999">加载失败: ${e.message}</p>`;
  }
}

function renderRecordingCards(data) {
  const el = document.getElementById("rec-list");
  if (!el) return;
  if (!data.length) {
    el.innerHTML = `<div class="empty-state"><p>暂无录制文件</p></div>`;
    return;
  }
  el.innerHTML = `<div class="rec-grid">${data.map(r => renderRecordingCard(r)).join("")}</div>`;
}

function renderRecordingCard(r) {
  const name = r.name || "未命名";
  const sizeText = formatSize(r.size);
  const dateText = r.modified ? formatDate(r.modified) : "";
  const hasSub = r.has_subtitle;
  const rid = r.recording_id || "";
  const anchor = extractRecAnchor(r.name);

  const coverUrl = r.cover_url ? `${API_BASE}${r.cover_url}` : "";
  const coverHtml = coverUrl
    ? `<img src="${coverUrl}" alt="" loading="lazy" onerror="this.style.display='none'" onclick="showCoverPreview('${coverUrl}')" style="cursor:pointer">`
    : `<div class="rec-card-cover-placeholder"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg></div>`;

  return `
    <div class="rec-card" data-id="${rid}">
      <div class="rec-card-top">
        <div class="rec-card-cover">${coverHtml}</div>
        <div class="rec-card-info">
          <div class="rec-card-name" title="${escHtml(name)}">${escHtml(truncate(name, 50))}</div>
          <div class="rec-card-meta">
            <span>👤 ${escHtml(anchor)}</span>
            <span>💾 ${sizeText}</span>
            ${dateText ? `<span>📅 ${dateText}</span>` : ""}
          </div>
          <span class="rec-subtitle-badge ${hasSub ? 'on' : 'off'}">${hasSub ? '字幕已生成' : '无字幕'}</span>
        </div>
      </div>
      <div class="rec-card-actions">
        ${r.file_url ? `<button class="btn btn-sm btn-ghost" onclick="playRecording('${rid}')">播放</button>` : ""}
        <button class="btn btn-sm btn-ghost" onclick="openRecFolder('${rid}')">打开目录</button>
        ${rid && hasSub
          ? `<button class="btn btn-sm btn-ghost" onclick="viewRecSubtitle('${rid}')">查看字幕</button>`
          : rid && !hasSub
            ? `<span style="font-size:12px;color:var(--text-muted);margin-right:4px">未生成字幕</span><button class="btn btn-sm btn-primary" onclick="generateSubtitle('${rid}')">生成字幕</button>`
            : ""
        }
        <button class="btn btn-sm btn-danger" onclick="deleteFile('${rid}')">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        </button>
      </div>
    </div>
  `;
}

function extractRecAnchor(name) {
  if (!name) return "未知";
  const parts = name.split("/");
  return parts.length > 1 ? parts[0] : name.split("_")[0] || "未知";
}

function formatDate(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  } catch { return iso; }
}

async function generateSubtitle(recordingId) {
  try {
    await apiFetch(`/recordings/${recordingId}/subtitle`, { method: "POST" });
    showToast("字幕生成成功");
    renderRecordings();
  } catch (e) {
    showToast("字幕生成失败: " + e.message, "error");
  }
}

async function viewRecSubtitle(recordingId) {
  try {
    const resp = await fetch(`${API_BASE}/recordings/${recordingId}/subtitle`);
    if (!resp.ok) { showToast("字幕文件不存在", "error"); return; }
    const text = await resp.text();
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
  } catch (e) {
    showToast("加载字幕失败: " + e.message, "error");
  }
}

function copySubtitle(btn) {
  const textarea = btn.closest(".modal").querySelector("textarea");
  if (!textarea) return;
  textarea.select();
  navigator.clipboard.writeText(textarea.value).then(() => {
    const orig = btn.textContent;
    btn.textContent = "已复制";
    setTimeout(() => btn.textContent = orig, 1500);
  });
}

function playRecording(recordingId) {
  const r = recordingsData.find(x => x.recording_id === recordingId);
  if (!r || !r.file_url) { showToast("无法播放该文件", "error"); return; }
  const backendBase = API_BASE.replace("/api", "");
  const videoUrl = `${backendBase}${r.file_url}`;
  const player = document.getElementById("video-preview-player");
  const title = document.getElementById("video-preview-title");
  if (player) { player.src = videoUrl; player.load(); }
  if (title) { title.textContent = r.name || "录制回放"; }
  document.getElementById("video-preview-overlay").style.display = "flex";
  if (player) initPlayerPreview(player);

  // Load subtitles
  const srtUrl = r.file_url.replace(/\.(mp4|ts|mkv)$/, ".srt");
  loadVideoSubtitle(`${backendBase}${srtUrl}`);
}

function showCoverPreview(url) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.style.cursor = "zoom-out";
  overlay.onclick = () => overlay.remove();
  const img = document.createElement("img");
  img.src = url;
  img.style.cssText = "max-width:90vw;max-height:90vh;border-radius:8px;box-shadow:0 4px 24px rgba(0,0,0,.5)";
  img.onclick = (e) => e.stopPropagation();
  overlay.appendChild(img);
  document.body.appendChild(overlay);
}

function openRecFolder(recordingId) {
  const r = recordingsData.find(x => x.recording_id === recordingId);
  if (!r || !window.electronAPI) return;
  const folder = r.path.substring(0, r.path.lastIndexOf("\\"));
  window.electronAPI.openFolder(folder);
}

async function deleteFile(recordingId) {
  const r = recordingsData.find(x => x.recording_id === recordingId);
  if (!r) return;
  if (!confirm("确定删除该文件？")) return;
  try {
    await apiFetch(`/recordings/${recordingId}`, { method: "DELETE" });
    renderRecordings();
  } catch (e) {
    alert("删除失败: " + e.message);
  }
}
