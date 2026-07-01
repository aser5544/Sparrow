let logVisible = true;
let logCount = 0;

function toggleLog() {
  logVisible = !logVisible;
  const body = document.getElementById("log-body");
  const toggle = document.getElementById("log-toggle");
  if (body) body.style.display = logVisible ? "block" : "none";
  if (toggle) toggle.textContent = logVisible ? "▼" : "▲";
}

function appendLog(level, text) {
  logCount++;
  const targets = [
    { content: "log-content", badge: "log-badge" },
    { content: "log-content-loading", badge: "log-badge-loading" },
  ];
  targets.forEach(({ content: cId, badge: bId }) => {
    const content = document.getElementById(cId);
    if (!content) return;
    const line = document.createElement("div");
    line.className = `log-line log-${level}`;
    line.textContent = text;
    content.appendChild(line);
    content.scrollTop = content.scrollHeight;
    const badge = document.getElementById(bId);
    if (badge) badge.textContent = logCount;
  });
}

function clearLog(suffix) {
  const isLoading = suffix === 'loading';
  const el = document.getElementById(isLoading ? 'log-content-loading' : 'log-content');
  if (el) el.innerHTML = '';
  const badge = document.getElementById(isLoading ? 'log-badge-loading' : 'log-badge');
  if (badge) badge.textContent = '0';
  if (!isLoading) logCount = 0;
}

function copyLog(suffix) {
  const id = suffix === 'loading' ? 'log-content-loading' : 'log-content';
  const el = document.getElementById(id);
  if (!el) return;
  const text = el.textContent || '';
  navigator.clipboard.writeText(text).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  });
}

if (window.electronAPI) {
  window.electronAPI.onBackendLog((data) => {
    appendLog(data.level, data.text);
  });
}
