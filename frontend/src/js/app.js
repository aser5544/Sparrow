function setLoadingStep(step) {
  const bar = document.getElementById("loading-bar");
  const text = document.getElementById("loading-text");
  const steps = document.querySelectorAll(".loading-step");
  const pct = [0, 20, 50, 75, 100];
  const labels = ["正在启动...", "引擎启动中...", "加载字幕模型...", "就绪"];

  if (bar) bar.style.width = pct[step] + "%";
  if (text && step <= 4) text.textContent = labels[Math.min(step - 1, 3)];

  steps.forEach((el, i) => {
    el.classList.toggle("done", i + 1 < step);
    el.classList.toggle("active", i + 1 === step);
  });
}

async function hideLoading() {
  const ls = document.getElementById("loading-screen");
  const app = document.getElementById("app");
  if (ls) ls.style.opacity = "0";
  await new Promise((r) => setTimeout(r, 300));
  if (ls) ls.style.display = "none";
  if (app) app.style.display = "flex";
}

document.addEventListener("DOMContentLoaded", async () => {
  await initApi();
  setLoadingStep(1);

  let healthOk = false;
  for (let i = 0; i < 40; i++) {
    try {
      const health = await apiFetch("/health");
      setLoadingStep(health.step || 2);
      healthOk = true;
      if (!health.ffmpeg) {
        showToast("FFmpeg 未安装，录制功能不可用", "warn");
      }
      break;
    } catch (e) {
      if (i === 0) setLoadingStep(2);
      if (i % 5 === 4) setLoadingStep(3);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  if (!healthOk) {
    const text = document.getElementById("loading-text");
    if (text) text.textContent = "启动超时，请检查日志";
  } else {
    setLoadingStep(4);
    await new Promise((r) => setTimeout(r, 500));
  }

  await hideLoading();
  navigate("dashboard");
});

function showToast(message, type = "info", duration = 5000) {
  const toast = document.getElementById("toast-el");
  if (toast) {
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
  } else {
    const el = document.createElement("div");
    el.id = "toast-el";
    el.className = `toast toast-${type}`;
    el.textContent = message;
    document.body.appendChild(el);
  }
  const el = document.getElementById("toast-el");
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
  if (window._toastTimer) clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, duration);
}

// Theme toggle
(function() {
  const saved = localStorage.getItem("theme");
  if (saved === "dark") document.documentElement.setAttribute("data-theme", "dark");

  document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("theme-toggle");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      if (isDark) {
        document.documentElement.removeAttribute("data-theme");
        localStorage.setItem("theme", "light");
      } else {
        document.documentElement.setAttribute("data-theme", "dark");
        localStorage.setItem("theme", "dark");
      }
    });
  });
})();

// ===== Player enhancements (speed, shortcuts, A-B loop) =====

let _abState = null; // { a: number | null, b: number | null, timer: number | null }
let _previewKeyHandler = null;

function initPlayerPreview(videoEl) {
  const overlay = videoEl.closest(".preview-overlay") || document;
  const speedSelect = overlay.querySelector(".preview-speed-select");
  const abBtn = overlay.querySelector(".preview-btn-ab, [class*='ab-btn']");
  if (speedSelect) {
    speedSelect.onchange = () => { videoEl.playbackRate = parseFloat(speedSelect.value); };
    videoEl.playbackRate = parseFloat(speedSelect.value);
  }
  if (abBtn) {
    abBtn.onclick = () => setABPoint(videoEl, abBtn);
    abBtn.title = "A-B 循环 (按 L 设置 A 点，再按设置 B 点)";
  }

  if (_previewKeyHandler) document.removeEventListener("keydown", _previewKeyHandler);
  _previewKeyHandler = (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
    switch (e.key) {
      case " ":
        e.preventDefault();
        if (videoEl.paused) videoEl.play(); else videoEl.pause();
        break;
      case "ArrowLeft":
        e.preventDefault();
        videoEl.currentTime = Math.max(0, videoEl.currentTime - 5);
        break;
      case "ArrowRight":
        e.preventDefault();
        videoEl.currentTime = Math.min(videoEl.duration || Infinity, videoEl.currentTime + 5);
        break;
      case "ArrowUp":
        e.preventDefault();
        videoEl.volume = Math.min(1, videoEl.volume + 0.1);
        break;
      case "ArrowDown":
        e.preventDefault();
        videoEl.volume = Math.max(0, videoEl.volume - 0.1);
        break;
      case "f":
      case "F":
        e.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen();
        else if (overlay && overlay.requestFullscreen) overlay.requestFullscreen();
        else document.getElementById("preview-overlay")?.requestFullscreen();
        break;
      case "m":
      case "M":
        e.preventDefault();
        videoEl.muted = !videoEl.muted;
        break;
      case "l":
      case "L":
        e.preventDefault();
        setABPoint(videoEl, overlay.querySelector(".preview-btn-ab, [class*='ab-btn']") || document.getElementById("preview-btn-ab"));
        break;
    }
  };
  document.addEventListener("keydown", _previewKeyHandler);
}

function clearPlayerPreview() {
  if (_previewKeyHandler) {
    document.removeEventListener("keydown", _previewKeyHandler);
    _previewKeyHandler = null;
  }
  if (_abState) {
    if (_abState.timer) clearInterval(_abState.timer);
    _abState = null;
  }
  document.querySelectorAll(".preview-btn-ab, [class*='ab-btn']").forEach(el => el.textContent = "AB");
  const abBtn = document.getElementById("preview-btn-ab");
  if (abBtn) abBtn.textContent = "AB";
}

function setABPoint(videoEl, btn) {
  if (!_abState) _abState = { a: null, b: null, timer: null };
  if (!btn) btn = document.getElementById("preview-btn-ab");

  if (_abState.a === null) {
    _abState.a = videoEl.currentTime;
    if (btn) btn.textContent = "A✓";
    showToast(`A 点已设置: ${formatTimeAB(_abState.a)}`, "info", 2000);
  } else if (_abState.b === null) {
    _abState.b = videoEl.currentTime;
    if (_abState.a > _abState.b) {
      [_abState.a, _abState.b] = [_abState.b, _abState.a];
    }
    if (btn) btn.textContent = "AB✓";
    showToast(`A-B 循环: ${formatTimeAB(_abState.a)} - ${formatTimeAB(_abState.b)}`, "info", 2000);
    if (_abState.timer) clearInterval(_abState.timer);
    _abState.timer = setInterval(() => {
      if (videoEl.currentTime >= _abState.b) {
        videoEl.currentTime = _abState.a;
      }
    }, 200);
  } else {
    if (_abState.timer) clearInterval(_abState.timer);
    _abState = { a: null, b: null, timer: null };
    if (btn) btn.textContent = "AB";
    showToast("A-B 循环已取消", "info", 2000);
  }
}

function toggleABLoop() {
  const videoEl = document.getElementById("preview-video");
  if (videoEl) setABPoint(videoEl, document.getElementById("preview-btn-ab"));
}

function formatTimeAB(secs) {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

// ===== Video subtitle overlay (SRT) =====

let _subtitleEntries = []; // [{ start, end, text }]
let _subtitleVisible = true;
let _subtitleFontSize = 16;

function parseSRT(text) {
  const entries = [];
  const blocks = text.trim().replace(/\r\n/g, "\n").split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.length < 2) continue;
    const timeMatch = lines.find(l => l.includes("-->"));
    if (!timeMatch) continue;
    const parts = timeMatch.split("-->");
    const start = parseSRTTime(parts[0].trim());
    const end = parseSRTTime(parts[1].trim());
    const textLines = lines.slice(lines.indexOf(timeMatch) + 1).filter(l => l.trim());
    if (textLines.length) {
      entries.push({ start, end, text: textLines.join("\n") });
    }
  }
  return entries;
}

function parseSRTTime(str) {
  const m = str.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseInt(m[3]) + parseInt(m[4]) / 1000;
}

function loadVideoSubtitle(srtUrl) {
  const subEl = document.getElementById("subtitle-display");
  const toggleBtn = document.getElementById("subtitle-toggle-btn");
  if (!subEl) return;

  // Reset
  _subtitleEntries = [];
  _subtitleVisible = true;
  _subtitleFontSize = 16;
  subEl.style.display = "none";
  subEl.style.fontSize = "16px";
  subEl.style.bottom = "60px";
  if (toggleBtn) toggleBtn.style.display = "none";

  fetch(srtUrl).then(r => {
    if (!r.ok) return;
    return r.text();
  }).then(text => {
    if (!text) return;
    _subtitleEntries = parseSRT(text);
    if (!_subtitleEntries.length) return;

    subEl.style.display = _subtitleVisible ? "block" : "none";
    if (toggleBtn) { toggleBtn.style.display = ""; toggleBtn.textContent = "字幕"; }

    const player = document.getElementById("video-preview-player");
    if (!player) return;

    const handler = () => {
      const t = player.currentTime;
      let found = null;
      for (const e of _subtitleEntries) {
        if (t >= e.start && t < e.end) { found = e.text; break; }
      }
      subEl.textContent = found || "";
      subEl.style.display = (found && _subtitleVisible) ? "block" : "none";
    };
    player.removeEventListener("timeupdate", player._subHandler);
    player._subHandler = handler;
    player.addEventListener("timeupdate", handler);

    // Drag
    subEl.onmousedown = (e) => {
      e.preventDefault();
      const startY = e.clientY;
      const startBottom = parseInt(subEl.style.bottom) || 60;
      const onMove = (ev) => {
        subEl.style.bottom = Math.max(10, startBottom - (ev.clientY - startY)) + "px";
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    };

    // Wheel resize
    subEl.onwheel = (e) => {
      e.preventDefault();
      _subtitleFontSize = Math.max(12, Math.min(48, _subtitleFontSize - Math.sign(e.deltaY)));
      subEl.style.fontSize = _subtitleFontSize + "px";
    };
  }).catch(() => {});
}

function toggleSubtitle() {
  _subtitleVisible = !_subtitleVisible;
  const subEl = document.getElementById("subtitle-display");
  const btn = document.getElementById("subtitle-toggle-btn");
  if (subEl) subEl.style.display = _subtitleVisible ? "block" : "none";
  if (btn) btn.textContent = _subtitleVisible ? "字幕" : "字幕关";
}

function clearVideoSubtitle() {
  _subtitleEntries = [];
  const player = document.getElementById("video-preview-player");
  if (player && player._subHandler) {
    player.removeEventListener("timeupdate", player._subHandler);
    player._subHandler = null;
  }
  const subEl = document.getElementById("subtitle-display");
  if (subEl) { subEl.textContent = ""; subEl.style.display = "none"; }
  const toggleBtn = document.getElementById("subtitle-toggle-btn");
  if (toggleBtn) toggleBtn.style.display = "none";
}
