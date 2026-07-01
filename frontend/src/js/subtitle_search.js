let searchResults = [];

async function renderSubtitleSearch() {
  const el = document.getElementById("page-subtitle-search");
  el.innerHTML = `
    <div class="section-header">
      <h2>字幕搜索</h2>
    </div>
    <div class="filter-bar">
      <input type="text" id="sub-search-input" placeholder="输入关键词搜索字幕..." style="flex:1;max-width:400px" onkeydown="if(event.key==='Enter') doSubSearch()">
      <select id="sub-search-type" style="width:110px">
        <option value="">全部类型</option>
        <option value="video">视频</option>
        <option value="recording">录屏</option>
      </select>
      <button class="btn btn-primary" onclick="doSubSearch()">搜索</button>
    </div>
    <div id="sub-search-results" style="flex:1;overflow-y:auto;margin-top:8px">
      <div class="empty-state"><p>输入关键词搜索字幕内容</p></div>
    </div>
  `;
}

async function doSubSearch() {
  const q = document.getElementById("sub-search-input")?.value?.trim();
  if (!q) { showToast("请输入搜索关键词", "error"); return; }
  const type = document.getElementById("sub-search-type")?.value || "";
  const container = document.getElementById("sub-search-results");
  if (!container) return;

  container.innerHTML = `<div class="empty-state"><p>搜索中...</p></div>`;

  try {
    const params = new URLSearchParams({ q });
    if (type) params.set("source_type", type);
    const results = await apiFetch(`/subtitles/search?${params}`);
    searchResults = results;
    renderSearchResults(container);
  } catch (e) {
    container.innerHTML = `<div class="empty-state"><p style="color:var(--danger)">搜索失败: ${e.message}</p></div>`;
  }
}

function renderSearchResults(container) {
  if (!searchResults.length) {
    container.innerHTML = `<div class="empty-state"><p>未找到匹配结果</p></div>`;
    return;
  }

  const total = searchResults.reduce((s, r) => s + r.total_matches, 0);
  container.innerHTML = `
    <div style="font-size:13px;color:var(--text-secondary);margin-bottom:10px">找到 ${searchResults.length} 个来源，共 ${total} 处匹配</div>
    <div class="sub-search-grid">
      ${searchResults.map(r => renderSearchResult(r)).join("")}
    </div>
  `;
}

function renderSearchResult(r) {
  const typeLabel = r.source_type === "video" ? "视频" : "录屏";
  return `
    <div class="sub-search-card">
      <div class="sub-search-header">
        <span class="sum-type-tag ${r.source_type === 'video' ? 'sum-type-video' : 'sum-type-rec'}">${typeLabel}</span>
        <strong>${escHtml(r.source_name)}</strong>
        <span style="margin-left:auto;font-size:12px;color:var(--text-muted)">${r.author_name ? escHtml(r.author_name) : ""}</span>
      </div>
      <div style="font-size:12px;color:var(--text-secondary);margin:4px 0 8px">共 ${r.total_matches} 处匹配</div>
      ${r.matches.map(m => `
        <div class="sub-match">
          <span class="sub-match-time">${m.start_time}</span>
          <span class="sub-match-text">${highlightText(escHtml(m.text), escHtml(document.getElementById('sub-search-input')?.value || ''))}</span>
        </div>
      `).join("")}
    </div>
  `;
}

function highlightText(text, keyword) {
  if (!keyword) return text;
  const re = new RegExp(`(${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, "gi");
  return text.replace(re, '<mark style="background:#6c5ce7;color:#fff;border-radius:2px;padding:0 2px">$1</mark>');
}


