let dashboardOrientation = "landscape";
let dashboardStreamUrl = null;
let dashboardHls = null;
let dashboardSubtitleTimer = null;
let dashboardRoomId = null;
let dashboardRoomRid = null;

let dashboardInitialized = false;

async function renderDashboard() {
  const container = document.getElementById("page-dashboard");

  if (dashboardInitialized) {
    if (dashboardHls) {
      const video = document.getElementById("dash-video");
      if (video && video.paused && dashboardStreamUrl) video.play().catch(() => {});
    }
    if (dashboardRoomId && !dashboardSubtitleTimer) {
      const subtitle = document.getElementById("dash-subtitle");
      if (subtitle) subtitle.style.display = "block";
      dashboardSubtitleTimer = setInterval(async () => {
        try {
          const res = await apiFetch(`/rooms/${dashboardRoomId}/subtitle`, { method: "POST" });
          if (res && res.text) {
            const el = document.getElementById("dash-subtitle");
            if (el) el.textContent = res.text;
          }
        } catch (e) { /* ignore */ }
    }, 5000);
    }
    return;
  }
  dashboardInitialized = true;

  const settings = await api.settings.get();

  container.innerHTML = `
    <div class="dash-bar">
      <input type="text" id="dash-url" placeholder="输入直播间 URL 或房间号..." class="dash-url-input">
      <div class="dash-orientation">
        <label class="orient-option ${dashboardOrientation === "landscape" ? "active" : ""}">
          <input type="radio" name="orient" value="landscape" ${dashboardOrientation === "landscape" ? "checked" : ""} onchange="setOrientation('landscape')"> 16:9
        </label>
        <label class="orient-option ${dashboardOrientation === "portrait" ? "active" : ""}">
          <input type="radio" name="orient" value="portrait" ${dashboardOrientation === "portrait" ? "checked" : ""} onchange="setOrientation('portrait')"> 9:16
        </label>
      </div>
      <button class="btn btn-primary btn-sm" id="dash-load-btn">加载直播间</button>
    </div>
    <div class="dash-main ${dashboardOrientation}">
      <div class="dash-player-wrap">
        <video id="dash-video" controls autoplay muted></video>
        <div id="dash-subtitle" class="dash-subtitle" style="display:none">等待字幕...</div>
        <div id="dash-placeholder" class="dash-placeholder">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.2">
            <rect x="2" y="2" width="20" height="15" rx="2"/>
            <polygon points="10 8 16 12 10 16 10 8" fill="currentColor" stroke="none"/>
          </svg>
          <p>输入直播间 URL 开始预览</p>
        </div>
      </div>
      <div class="dash-side" id="dash-side">
        <div class="dash-room-info" id="dash-room-info"></div>
        <div class="dash-divider"></div>
        <button class="dash-side-btn" id="dash-start-rec" disabled>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="8"/></svg>
          <span>开始录制</span>
        </button>
        <button class="dash-side-btn dash-side-btn-stop" id="dash-stop-rec" style="display:none">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
          <span>停止录制</span>
        </button>
        <div class="dash-divider"></div>
        <button class="dash-side-btn-sm" id="dash-stop-preview" style="display:none">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          <span>停止预览</span>
        </button>
        <div class="dash-product-info" id="dash-product-info" style="display:none">
          <div class="dash-product-label">当前讲解商品</div>
          <div class="dash-product-text" id="dash-product-text">加载中...</div>
        </div>
        <button class="dash-side-btn-sm" id="dash-add-room" title="同步到直播间列表">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
          <span>添加到列表</span>
        </button>
        <button class="dash-side-btn-sm" id="dash-set-default" title="设为启动时自动打开">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>设为默认</span>
        </button>
      </div>
    </div>
  `;

  document.getElementById("dash-load-btn").addEventListener("click", loadDashboardRoom);
  document.getElementById("dash-url").addEventListener("keydown", (e) => {
    if (e.key === "Enter") loadDashboardRoom();
  });
  document.getElementById("dash-add-room").addEventListener("click", addDashboardRoomToList);
  document.getElementById("dash-set-default").addEventListener("click", setDefaultRoom);
  document.getElementById("dash-start-rec").addEventListener("click", startDashboardRecord);
  document.getElementById("dash-stop-rec").addEventListener("click", stopDashboardRecord);
  document.getElementById("dash-stop-preview").addEventListener("click", stopPreview);

  // Auto-load default room
  if (settings.default_room_id && !dashboardRoomId) {
    const defId = settings.default_room_id;
    const isUuid = defId.includes("-") || defId.length > 20;
    if (isUuid) {
      // Old format (UUID) - look up and re-save as numeric
      try {
        const oldRoom = await api.rooms.get(defId);
        if (oldRoom && oldRoom.room_id) {
          await api.settings.save({ default_room_id: oldRoom.room_id });
          document.getElementById("dash-url").value = oldRoom.room_id;
          loadDashboardRoom();
        }
      } catch (e) { /* room deleted */ }
    } else {
      document.getElementById("dash-url").value = defId;
      loadDashboardRoom();
    }
  }
}

function setOrientation(orient) {
  dashboardOrientation = orient;
  const main = document.querySelector(".dash-main");
  if (main) main.className = `dash-main ${orient}`;
  document.querySelectorAll(".orient-option").forEach((el) => {
    el.classList.toggle("active", el.querySelector("input").value === orient);
  });
}

async function loadDashboardRoom() {
  const input = document.getElementById("dash-url");
  const placeholder = document.getElementById("dash-placeholder");
  const video = document.getElementById("dash-video");
  const subtitle = document.getElementById("dash-subtitle");
  const info = document.getElementById("dash-room-info");

  let raw = input.value.trim();
  if (!raw) return;

  // Extract room ID
  const match = raw.match(/(\d{5,})/);
  const roomId = match ? match[1] : raw;

  // Try to find or add the room
  let rooms;
  try { rooms = await api.rooms.list(); } catch (e) { rooms = []; }
  let room = rooms.find((r) => r.room_id === roomId || r.id === roomId);

  if (!room) {
    try {
      const url = raw.startsWith("http") ? raw : `https://live.douyin.com/${roomId}`;
      room = await api.rooms.add(url);
      rooms = await api.rooms.list();
    } catch (e) {
      alert("添加房间失败: " + e.message);
      return;
    }
  }

  dashboardRoomId = room.id;
  dashboardRoomRid = room.room_id;
  if (placeholder) placeholder.style.display = "none";
  info.textContent = room.name || room.room_id;

  // Load stream
  try {
    const stream = await api.rooms.stream(room.id);
    dashboardStreamUrl = stream.stream_url;
    video.style.display = "block";

    // Product info
    const productEl = document.getElementById("dash-product-info");
    const productText = document.getElementById("dash-product-text");
    if (productEl && productText) {
      productEl.style.display = "flex";
      if (stream.has_commerce) {
        productText.textContent = "直播间有商品（详情需登录查看）";
      } else {
        productText.textContent = "未获取到商品信息";
      }
    }

    if (dashboardStreamUrl.includes(".m3u8") && typeof Hls !== "undefined" && Hls.isSupported()) {
      if (dashboardHls) dashboardHls.destroy();
      dashboardHls = new Hls({ liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 6 });
      dashboardHls.loadSource(dashboardStreamUrl);
      dashboardHls.attachMedia(video);
    } else {
      video.src = dashboardStreamUrl;
    }
    video.play().catch(() => {});

    // Subtitle polling
    subtitle.style.display = "block";
    subtitle.textContent = "字幕加载中...";
    if (dashboardSubtitleTimer) clearInterval(dashboardSubtitleTimer);
    dashboardSubtitleTimer = setInterval(async () => {
      try {
        const res = await apiFetch(`/rooms/${room.id}/subtitle`, { method: "POST" });
        if (res && res.text) subtitle.textContent = res.text;
      } catch (e) { /* ignore */ }
    }, 5000);

    // Enable buttons
    document.getElementById("dash-start-rec").disabled = false;
    document.getElementById("dash-set-default").style.display = "inline-flex";
    document.getElementById("dash-stop-preview").style.display = "inline-flex";

  } catch (e) {
    info.textContent = "预览失败: " + e.message;
  }
}

async function addDashboardRoomToList() {
  if (!dashboardRoomId) return;
  try {
    await api.rooms.get(dashboardRoomId);
    showToast("已在列表中");
  } catch (e) {
    showToast("添加失败: " + e.message, "error");
  }
}

async function setDefaultRoom() {
  if (!dashboardRoomRid) return;
  try {
    await api.settings.save({ default_room_id: dashboardRoomRid });
    showToast("已设为默认直播间");
  } catch (e) {
    showToast("设置失败: " + e.message, "error");
  }
}

async function startDashboardRecord() {
  if (!dashboardRoomId) return;
  try {
    const rec = await api.recordings.start(dashboardRoomId);
    document.getElementById("dash-start-rec").style.display = "none";
    document.getElementById("dash-stop-rec").style.display = "inline-flex";
  } catch (e) {
    alert(e.message);
  }
}

function stopPreview() {
  if (dashboardHls) { dashboardHls.destroy(); dashboardHls = null; }
  if (dashboardSubtitleTimer) { clearInterval(dashboardSubtitleTimer); dashboardSubtitleTimer = null; }
  const video = document.getElementById("dash-video");
  const subtitle = document.getElementById("dash-subtitle");
  const placeholder = document.getElementById("dash-placeholder");
  const info = document.getElementById("dash-room-info");
  const stopBtn = document.getElementById("dash-stop-preview");
  if (video) { video.pause(); video.src = ""; video.style.display = "none"; }
  if (subtitle) subtitle.style.display = "none";
  if (placeholder) placeholder.style.display = "flex";
  if (info) info.textContent = "";
  if (stopBtn) stopBtn.style.display = "none";
  document.getElementById("dash-start-rec").disabled = true;
  document.getElementById("dash-set-default").style.display = "none";
  dashboardRoomId = null;
  dashboardStreamUrl = null;
}

async function stopDashboardRecord() {
  if (!dashboardRoomId) return;
  try {
    await api.recordings.stop(dashboardRoomId);
    document.getElementById("dash-start-rec").style.display = "inline-flex";
    document.getElementById("dash-stop-rec").style.display = "none";
  } catch (e) {
    alert(e.message);
  }
}

// Clean up on page leave
document.addEventListener("DOMContentLoaded", () => {
  const origNavigate = navigate;
  navigate = function(page) {
    if (page !== "dashboard" && dashboardSubtitleTimer) {
      clearInterval(dashboardSubtitleTimer);
      dashboardSubtitleTimer = null;
    }
    origNavigate(page);
  };
});
