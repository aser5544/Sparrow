let roomsData = [];
let roomsFilter = "";
let liveStatuses = {};
let recordingRooms = {};
let recordingTimers = {};
let recordingDurations = {};
let selectedRooms = new Set();

onWs("live_status", (data) => {
  const room = roomsData.find((r) => r.room_id === data.room_id);
  if (!room) return;
  liveStatuses[room.id] = data.is_live;
  updateStatusBadge(room.id, data.is_live);
  updateBatchButtons();
});

onWs("recording_status", (data) => {
  const room = roomsData.find((r) => r.room_id === data.room_id);
  if (!room) return;
  const uuid = room.id;
  if (data.event === "started") {
    recordingRooms[uuid] = true;
  } else if (data.event === "completed" || data.event === "failed") {
    recordingRooms[uuid] = false;
    stopDurationTimer(uuid);
  }
  updateRecordButton(uuid);
  updateBatchButtons();
});

function startDurationTimer(roomId, startedAt) {
  stopDurationTimer(roomId);
  recordingDurations[roomId] = Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000);
  updateDurationDisplay(roomId);
  recordingTimers[roomId] = setInterval(() => {
    recordingDurations[roomId]++;
    updateDurationDisplay(roomId);
  }, 1000);
}

function stopDurationTimer(roomId) {
  if (recordingTimers[roomId]) {
    clearInterval(recordingTimers[roomId]);
    delete recordingTimers[roomId];
  }
  delete recordingDurations[roomId];
}

function updateDurationDisplay(roomId) {
  const el = document.getElementById(`rec-dur-${roomId}`);
  if (!el) return;
  const secs = recordingDurations[roomId] || 0;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) el.textContent = `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
  else el.textContent = `${m}:${String(s).padStart(2,"0")}`;
}

async function renderRooms() {
  const container = document.getElementById("page-rooms");
  try {
    roomsData = await api.rooms.list(roomsFilter);
  } catch (e) {
    container.innerHTML = `<p style="color:#999">加载失败: ${e.message}</p>`;
    return;
  }
  roomsData.forEach((r) => { liveStatuses[r.id] = r.is_live; });

  container.innerHTML = `
    <div class="toolbar">
      <input type="text" id="room-search" placeholder="搜索账号名称..." value="${roomsFilter}">
      <button class="btn btn-ghost" id="btn-refresh" title="刷新所有直播间状态">⟳ 刷新</button>
      <button class="btn btn-primary" id="btn-add-room">+ 新增</button>
      <button class="btn btn-primary btn-sm" id="btn-batch-record" disabled>批量录制</button>
      <button class="btn btn-danger btn-sm" id="btn-batch-stop" disabled>批量停止</button>
    </div>
    <div class="room-grid">
      ${roomsData.length === 0 ? '<div class="empty-state" style="grid-column:1/-1"><p>暂无保存的直播间，请点击上方新增按钮</p></div>' : ""}
      ${roomsData.map((r) => {
        const isRecording = recordingRooms[r.id];
        const checked = selectedRooms.has(r.id) ? "checked" : "";
        const live = liveStatuses[r.id] !== undefined ? liveStatuses[r.id] : r.is_live;
        return `
        <div class="room-card" data-room-id="${r.id}">
          <div class="room-card-cover" onclick="openPreview('${r.id}')">
            <div class="preview-placeholder" id="preview-pl-${r.id}" style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#999;gap:4px;font-size:11px">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
                <rect x="2" y="2" width="20" height="15" rx="2"/>
                <polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/>
              </svg>
              <span>点击预览</span>
            </div>
            <div class="room-card-overlay">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2">
                <circle cx="12" cy="12" r="10"/>
                <polygon points="10 8 16 12 10 16" fill="#fff" stroke="none"/>
              </svg>
            </div>
          </div>
          <div class="room-card-body">
            <div style="display:flex;align-items:flex-start;gap:8px">
              <input type="checkbox" class="room-check" value="${r.id}" ${checked} onchange="toggleSelectRoom('${r.id}', this.checked)" style="margin-top:2px">
              <div style="flex:1;min-width:0">
                <div class="room-card-name">${r.name || r.room_id}</div>
                <div class="room-card-meta">
                  <span class="status-badge">
                    <span class="status-dot ${live ? "live" : "offline"}"></span>
                    <span class="status-text" style="font-size:12px;color:${live ? "#00b894" : "#bbb"}">${live ? "直播中" : "未开播"}</span>
                  </span>
                  <span class="status-cached" style="display:none" data-room-id="${r.id}"></span>
                </div>
                <div class="room-card-url" title="${r.url}">${r.url}</div>
              </div>
            </div>
            <div class="room-card-actions">
              ${isRecording
                ? `<button class="btn btn-danger btn-sm btn-recording" onclick="stopRecord('${r.id}')">● 停止录制</button>
                   <span class="rec-duration" id="rec-dur-${r.id}" style="align-self:center">${recordingDurations[r.id] ? formatDuration(recordingDurations[r.id]) : "00:00"}</span>`
                : `<button class="btn btn-primary btn-sm" onclick="startRecord('${r.id}')" ${!live ? 'disabled' : ''}><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6"/></svg> 开始录制</button>`
              }
              <button class="btn btn-ghost btn-sm" onclick="copyUrl('${r.id}')" title="复制链接">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
              </button>
              <button class="btn btn-ghost btn-sm" onclick="showRecordings('${r.id}')" title="已录列表">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
              </button>
              <button class="btn btn-danger btn-sm btn-icon" onclick="deleteRoom('${r.id}')" title="删除" style="margin-left:auto">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            </div>
            <div class="room-card-schedule">
              <button class="btn btn-ghost btn-sm schedule-toggle" onclick="toggleSchedulePanel('${r.id}')">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                ${r.schedule_enabled ? "定时中" : "定时"}
              </button>
              <div class="schedule-panel" id="schedule-panel-${r.id}" style="display:none">
                <label class="toggle-label">
                  <span class="toggle ${r.schedule_enabled ? "active" : ""}" data-schedule-toggle="${r.id}"></span>
                  启用定时
                </label>
                <div class="schedule-times">
                  <input type="time" class="schedule-time" id="schedule-start-${r.id}" value="${r.schedule_start || ""}" data-schedule-start="${r.id}">
                  <span>至</span>
                  <input type="time" class="schedule-time" id="schedule-end-${r.id}" value="${r.schedule_end || ""}" data-schedule-end="${r.id}">
                </div>
              </div>
            </div>
          </div>
        </div>`;
      }).join("")}
    </div>
  `;

  document.getElementById("room-search").addEventListener("input", (e) => {
    roomsFilter = e.target.value;
    renderRooms();
  });
  document.getElementById("btn-add-room").addEventListener("click", showAddRoomModal);
  document.getElementById("btn-refresh").addEventListener("click", refreshAllStatus);
  document.getElementById("btn-batch-record").addEventListener("click", batchRecord);
  document.getElementById("btn-batch-stop").addEventListener("click", batchStop);

  roomsData.forEach((r) => { fetchCover(r.id); bindScheduleEvents(r.id); });
  updateBatchButtons();
}

function formatDuration(secs) {
  if (!secs) return "";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
  return `${m}:${String(s).padStart(2,"0")}`;
}

let coverCache = {};

function applyCover(roomId, url) {
  const pl = document.getElementById(`preview-pl-${roomId}`);
  if (!pl) return;
  const img = document.createElement("img");
  img.className = "preview-cover";
  img.src = url;
  img.onerror = () => img.remove();
  img.onload = () => { pl.style.display = "none"; };
  pl.parentNode.insertBefore(img, pl);
}

async function fetchCover(roomId) {
  if (coverCache[roomId]) {
    applyCover(roomId, coverCache[roomId]);
    return;
  }
  try {
    const cover = await api.rooms.cover(roomId);
    if (!cover || !cover.cover_url) return;
    coverCache[roomId] = cover.cover_url;
    applyCover(roomId, cover.cover_url);
  } catch (e) { /* ignore */ }
}

function updateStatusBadge(roomId, isLive) {
  const card = document.querySelector(`.room-card[data-room-id="${roomId}"]`);
  if (!card) return;
  const dot = card.querySelector(".status-dot");
  const text = card.querySelector(".status-text");
  if (dot && text) {
    dot.className = `status-dot ${isLive ? "live" : "offline"}`;
    text.textContent = isLive ? "直播中" : "未开播";
    text.style.color = isLive ? "#00b894" : "#bbb";
  }
}

function updateRecordButton(roomId) {
  const card = document.querySelector(`.room-card[data-room-id="${roomId}"]`);
  if (!card) return;
  const actions = card.querySelector(".room-card-actions");
  if (!actions) return;
  const isRecording = recordingRooms[roomId];
  const isLive = liveStatuses[roomId];

  actions.querySelectorAll(".btn-primary, .btn-danger, .rec-duration").forEach((el) => el.remove());

  const newBtn = document.createElement("button");
  if (isRecording) {
    newBtn.className = "btn btn-danger btn-sm btn-recording";
    newBtn.textContent = "● 停止录制";
    newBtn.onclick = () => stopRecord(roomId);
    actions.insertBefore(newBtn, actions.firstChild);
    const dur = document.createElement("span");
    dur.className = "rec-duration";
    dur.id = `rec-dur-${roomId}`;
    dur.style.alignSelf = "center";
    dur.textContent = formatDuration(recordingDurations[roomId]);
    actions.insertBefore(dur, actions.firstChild.nextSibling);
  } else {
    newBtn.className = "btn btn-primary btn-sm";
    newBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6"/></svg> 开始录制`;
    if (!isLive) newBtn.disabled = true;
    newBtn.onclick = () => startRecord(roomId);
    actions.insertBefore(newBtn, actions.firstChild);
  }
}

async function checkLiveStatus(roomId) {
  try {
    const [status, cover] = await Promise.all([
      api.rooms.checkLive(roomId),
      api.rooms.cover(roomId).catch(() => ({ cover_url: "" })),
    ]);
    liveStatuses[roomId] = status.is_live;
    updateStatusBadge(roomId, status.is_live);
    updateRecordButton(roomId);
    if (cover.cover_url) {
      const pl = document.getElementById(`preview-pl-${roomId}`);
      if (!pl) return;
      const img = document.createElement("img");
      img.className = "preview-cover";
      img.src = cover.cover_url;
      img.onerror = () => img.remove();
      img.onload = () => { pl.style.display = "none"; };
      pl.parentNode.insertBefore(img, pl);
    }
  } catch {
    updateStatusBadge(roomId, false);
  }
}

async function showAddRoomModal() {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal">
      <h3>新增直播间</h3>
      <p style="color:#888;font-size:13px;margin-bottom:12px">输入抖音直播间 URL 或分享链接</p>
      <input type="url" id="new-room-url" placeholder="https://live.douyin.com/xxx 或 https://v.douyin.com/xxx" style="margin-bottom:16px">
      <p id="add-status" style="font-size:12px;color:#888;margin-bottom:8px"></p>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost" id="btn-cancel-add">取消</button>
        <button class="btn btn-primary" id="btn-confirm-add">添加</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const input = document.getElementById("new-room-url");
  const status = document.getElementById("add-status");
  input.focus();

  document.getElementById("btn-cancel-add").addEventListener("click", () => overlay.remove());
  document.getElementById("btn-confirm-add").addEventListener("click", async () => {
    const url = input.value.trim();
    if (!url) return;
    const btn = document.getElementById("btn-confirm-add");
    btn.disabled = true;
    btn.textContent = "添加中...";
    status.textContent = "正在获取直播间信息...";
    try {
      const room = await api.rooms.add(url);
      status.textContent = `已添加: ${room.name || room.room_id}`;
      setTimeout(() => { overlay.remove(); renderRooms(); }, 500);
    } catch (e) {
      status.textContent = `错误: ${e.message}`;
      status.style.color = "#e53935";
      btn.disabled = false;
      btn.textContent = "添加";
    }
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("btn-confirm-add").click();
  });
}

async function startRecord(roomId) {
  try {
    const rec = await api.recordings.start(roomId);
    recordingRooms[roomId] = true;
    recordingDurations[roomId] = 0;
    startDurationTimer(roomId, rec.started_at);
    updateRecordButton(roomId);
  } catch (e) {
    alert(e.message);
  }
}

async function stopRecord(roomId) {
  try {
    await api.recordings.stop(roomId);
    recordingRooms[roomId] = false;
    stopDurationTimer(roomId);
    updateRecordButton(roomId);
  } catch (e) {
    alert(e.message);
  }
}

async function deleteRoom(roomId) {
  if (!confirm("确定删除该房间及其录制记录？")) return;
  delete coverCache[roomId];
  try {
    await api.rooms.remove(roomId);
    renderRooms();
  } catch (e) {
    alert(e.message);
  }
}

function copyUrl(roomId) {
  const room = roomsData.find((r) => r.id === roomId);
  if (!room) return;
  const doCopy = () => {
    const btn = document.querySelector(`tr[data-room-id="${roomId}"] .url-cell .btn`);
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = "已复制";
      setTimeout(() => (btn.textContent = orig), 1500);
    }
  };
  navigator.clipboard.writeText(room.url).then(doCopy).catch(() => {
    const ta = document.createElement("textarea");
    ta.value = room.url;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    doCopy();
  });
}

function showRecordings(roomId) {
  const room = roomsData.find((r) => r.id === roomId);
  if (room) recordingsFilterAnchor = room.name;
  navigate("recordings");
}

let _previewSubtitleTimer = null;

async function openPreview(roomId) {
  const overlay = document.getElementById("preview-overlay");
  const video = document.getElementById("preview-video");
  const title = document.getElementById("preview-title");
  const subtitle = document.getElementById("preview-subtitle");

  video.src = "";
  title.textContent = "正在获取直播流...";
  subtitle.style.display = "none";
  overlay.style.display = "flex";

  try {
    const data = await api.rooms.stream(roomId);
    title.textContent = `${data.anchor_name} - 直播预览`;
    const streamUrl = data.stream_url;

    if (streamUrl.includes(".m3u8") && typeof Hls !== "undefined" && Hls.isSupported()) {
      const hls = new Hls({ liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 6 });
      hls.loadSource(streamUrl);
      hls.attachMedia(video);
    } else {
      video.src = streamUrl;
    }
  video.play().catch(() => {});
  initPlayerPreview(video);
  subtitle.style.display = "block";
    subtitle.textContent = "字幕加载中...";
    _previewSubtitleTimer = setInterval(async () => {
      try {
        const res = await apiFetch(`/rooms/${roomId}/subtitle`, { method: "POST" });
        if (res && res.text) subtitle.textContent = res.text;
      } catch (e) {
        subtitle.textContent = "字幕暂不可用";
      }
    }, 5000);
  } catch (e) {
    title.textContent = "预览失败: " + e.message;
  }
}

function closePreview(e) {
  if (e && e.target !== e.currentTarget) return;
  if (_previewSubtitleTimer) { clearInterval(_previewSubtitleTimer); _previewSubtitleTimer = null; }
  clearPlayerPreview();
  const overlay = document.getElementById("preview-overlay");
  const video = document.getElementById("preview-video");
  const subtitle = document.getElementById("preview-subtitle");
  subtitle.style.display = "none";
  video.pause();
  video.src = "";
  video.innerHTML = "";
  overlay.style.display = "none";
}

function toggleSelectRoom(roomId, checked) {
  if (checked) selectedRooms.add(roomId);
  else selectedRooms.delete(roomId);
  const allCheckbox = document.getElementById("select-all");
  if (allCheckbox) {
    allCheckbox.checked = selectedRooms.size === roomsData.length;
  }
  updateBatchButtons();
}

function toggleSelectAll(checked) {
  selectedRooms.clear();
  if (checked) roomsData.forEach((r) => selectedRooms.add(r.id));
  document.querySelectorAll(".room-check").forEach((cb) => (cb.checked = checked));
  updateBatchButtons();
}

function updateBatchButtons() {
  const recordBtn = document.getElementById("btn-batch-record");
  const stopBtn = document.getElementById("btn-batch-stop");
  if (!recordBtn || !stopBtn) return;
  const selected = [...selectedRooms];
  const canRecord = selected.some((id) => liveStatuses[id] && !recordingRooms[id]);
  const canStop = selected.some((id) => recordingRooms[id]);
  recordBtn.disabled = !canRecord;
  stopBtn.disabled = !canStop;
}

async function refreshAllStatus() {
  const btn = document.getElementById("btn-refresh");
  if (btn) btn.textContent = "⟳ 刷新中...";
  try {
    const results = await api.rooms.refresh();
    results.forEach((r) => {
      liveStatuses[r.room_id] = r.is_live;
      updateStatusBadge(r.room_id, r.is_live);
      updateRecordButton(r.room_id);
    });
  } catch (e) {
    console.warn("Refresh failed:", e);
  }
  if (btn) btn.textContent = "⟳ 刷新";
}

async function batchRecord() {
  const ids = [...selectedRooms].filter((id) => liveStatuses[id] && !recordingRooms[id]);
  if (!ids.length) return;
  try {
    const results = await api.rooms.batchRecord(ids);
    results.forEach((r) => {
      if (r.ok) {
        recordingRooms[r.room_id] = true;
        updateRecordButton(r.room_id);
      }
    });
    selectedRooms.clear();
    document.querySelectorAll(".room-check").forEach((cb) => (cb.checked = false));
    updateBatchButtons();
  } catch (e) {
    alert("批量录制失败: " + e.message);
  }
}

function toggleSchedulePanel(roomId) {
  const panel = document.getElementById(`schedule-panel-${roomId}`);
  if (panel) panel.style.display = panel.style.display === "none" ? "flex" : "none";
}

function bindScheduleEvents(roomId) {
  const toggle = document.querySelector(`[data-schedule-toggle="${roomId}"]`);
  const start = document.getElementById(`schedule-start-${roomId}`);
  const end = document.getElementById(`schedule-end-${roomId}`);
  if (toggle) {
    toggle.addEventListener("click", () => {
      toggle.classList.toggle("active");
      saveSchedule(roomId);
    });
  }
  if (start) start.addEventListener("change", () => saveSchedule(roomId));
  if (end) end.addEventListener("change", () => saveSchedule(roomId));
}

async function saveSchedule(roomId) {
  const toggle = document.querySelector(`[data-schedule-toggle="${roomId}"]`);
  const start = document.getElementById(`schedule-start-${roomId}`);
  const end = document.getElementById(`schedule-end-${roomId}`);
  const data = {
    schedule_enabled: toggle ? toggle.classList.contains("active") : false,
    schedule_start: start ? start.value : "",
    schedule_end: end ? end.value : "",
  };
  try {
    await api.rooms.updateSchedule(roomId, data);
    const btn = document.querySelector(`.room-card[data-room-id="${roomId}"] .schedule-toggle`);
    if (btn) btn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${data.schedule_enabled ? "定时中" : "定时"}`;
  } catch (e) {
    showToast("保存定时失败: " + e.message, "error");
  }
}

async function batchStop() {
  const ids = [...selectedRooms].filter((id) => recordingRooms[id]);
  if (!ids.length) return;
  try {
    const results = await api.rooms.batchStop(ids);
    results.forEach((r) => {
      if (r.ok) {
        recordingRooms[r.room_id] = false;
        stopDurationTimer(r.room_id);
        updateRecordButton(r.room_id);
      }
    });
    selectedRooms.clear();
    document.querySelectorAll(".room-check").forEach((cb) => (cb.checked = false));
    updateBatchButtons();
  } catch (e) {
    alert("批量停止失败: " + e.message);
  }
}
