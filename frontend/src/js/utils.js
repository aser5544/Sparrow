function escHtml(str) {
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML.replace(/'/g, "&#39;").replace(/\n/g, "\\n");
}

function truncate(str, max) {
  return str.length > max ? str.substring(0, max) + "..." : str;
}

function formatSize(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + " MB";
  return (bytes / 1073741824).toFixed(2) + " GB";
}

function formatDuration(ms) {
  if (!ms) return "";
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}
