let sourcesData = [];
let currentSummary = null;
let editDirty = false;
let selectedSumSources = new Set();

async function renderSummaries() {
  const el = document.getElementById("page-summaries");
  el.innerHTML = `
    <div class="section-header">
      <h2>AI 总结</h2>
    </div>
    <div class="filter-bar">
      <select id="sum-src-type" style="width:120px">
        <option value="">全部类型</option>
        <option value="video">视频</option>
        <option value="recording">录屏</option>
      </select>
      <input type="text" id="sum-filter-author" placeholder="按账号..." style="width:150px">
      <input type="text" id="sum-filter-keyword" placeholder="按名称搜索..." style="width:150px">
      <button class="btn btn-primary btn-sm" id="btn-batch-summary" disabled style="margin-left:12px">批量总结</button>
      <span style="margin-left:auto;font-size:13px;color:var(--text-secondary)" id="sum-count"></span>
    </div>
    <div id="sum-sources-grid" style="flex:1;overflow-y:auto"></div>
    <div id="sum-editor-overlay" class="preview-overlay" style="display:none" onclick="closeSummaryEditor(event)">
      <div class="sum-editor-modal" onclick="event.stopPropagation()">
        <div class="sum-editor-header">
          <span id="sum-editor-title">编辑总结</span>
          <div class="sum-editor-actions">
            <button class="btn btn-sm btn-primary" onclick="saveSummaryEdit()">保存</button>
            <button class="preview-close-btn" onclick="closeSummaryEditor()">&times;</button>
          </div>
        </div>
        <div class="sum-editor-body">
          <textarea id="sum-editor-textarea" spellcheck="false"></textarea>
          <div id="sum-editor-preview" class="sum-editor-preview"></div>
        </div>
      </div>
    </div>
  `;

  document.getElementById("sum-src-type").onchange = filterSources;
  document.getElementById("sum-filter-author").oninput = filterSources;
  document.getElementById("sum-filter-keyword").oninput = filterSources;
  document.getElementById("btn-batch-summary").onclick = showBatchSummaryDialog;

  await loadSources();
}

async function loadSources() {
  try {
    sourcesData = await api.summaries.sources();
  } catch (e) {
    console.error("Failed to load sources:", e);
    return;
  }
  filterSources();
}

function filterSources() {
  const typeFilter = document.getElementById("sum-src-type")?.value || "";
  const authorFilter = (document.getElementById("sum-filter-author")?.value || "").trim().toLowerCase();
  const keywordFilter = (document.getElementById("sum-filter-keyword")?.value || "").trim().toLowerCase();

  let filtered = sourcesData;
  if (typeFilter) filtered = filtered.filter(s => s.type === typeFilter);
  if (authorFilter) filtered = filtered.filter(s => (s.author_name || "").toLowerCase().includes(authorFilter));
  if (keywordFilter) filtered = filtered.filter(s =>
    (s.name || "").toLowerCase().includes(keywordFilter) ||
    (s.author_name || "").toLowerCase().includes(keywordFilter)
  );

  const countEl = document.getElementById("sum-count");
  if (countEl) countEl.textContent = `${filtered.length} / ${sourcesData.length} 个可总结内容`;

  renderSourceCards(filtered);
}

function renderSourceCards(sources) {
  const grid = document.getElementById("sum-sources-grid");
  if (!grid) return;
  if (!sources.length) {
    grid.innerHTML = `<div class="empty-state"><p>无可总结的内容，请先创建录屏或视频后点击生成字幕</p></div>`;
    return;
  }
  grid.innerHTML = `<div class="sum-grid">${sources.map(s => renderSourceCard(s)).join("")}</div>`;
}

function renderSourceCard(s) {
  const isVideo = s.type === "video";
  const typeLabel = isVideo ? "视频" : "录屏";
  const typeClass = isVideo ? "sum-type-video" : "sum-type-rec";

  const sizeText = formatSize(s.file_size);
  const durText = formatDuration(s.duration);
  const name = s.name || "未命名";
  const author = s.author_name || "未知";

  const summaries = s.summaries || [];
  const tags = s.tags || [];
  const hasSubtitle = s.has_subtitle;
  const isDownloaded = s.status === "completed";

  const timeText = formatTimeSum(s.created_at);

  const tagHtml = tags.length > 0
    ? `<div class="sum-tags">${tags.map(t => `<span class="sum-tag">${escHtml(t)}</span>`).join("")}</div>`
    : "";

  let actionBtns = summaries.map(sm =>
    `<button class="btn btn-sm btn-ghost" onclick="openSummaryEditor('${sm.id}')">📄 ${sm.direction}</button>`
  ).join("");

  if (hasSubtitle && isDownloaded) {
    actionBtns += `<button class="btn btn-sm btn-primary" onclick="showGenerateDialog('${s.type}','${s.id}','${escHtml(name)}')">+ 生成总结</button>`;
    actionBtns += `<button class="btn btn-sm btn-ghost" onclick="autoTagSource('${s.type}','${s.id}')">🏷 智能标签</button>`;
  } else if (!hasSubtitle && isDownloaded && s.id) {
    actionBtns += `<span style="font-size:12px;color:var(--text-muted);margin-right:4px">${typeLabel}没有生成字幕</span>`;
    actionBtns += `<button class="btn btn-sm btn-primary" onclick="generateSubtitleSum('${s.type}','${s.id}')">生成字幕</button>`;
  }

  const coverHtml = isVideo && s.cover_url
    ? `<img src="${escHtml(s.cover_url)}" alt="" loading="lazy" onerror="this.style.display='none'">`
    : `<div class="sum-card-cover-placeholder"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg></div>`;

  const isSelected = selectedSumSources.has(s.id);
  return `
    <div class="sum-card ${isSelected ? 'selected' : ''}" data-id="${s.id}">
      <div class="sum-card-top">
        <input type="checkbox" class="sum-card-check" ${isSelected ? 'checked' : ''} onchange="selectSumSource('${s.id}', this.checked)" style="position:absolute;top:8px;left:8px;z-index:2">
        <div class="sum-card-cover">${coverHtml}</div>
        <div class="sum-card-info">
          <div class="sum-card-header">
            <span class="sum-type-tag ${typeClass}">${typeLabel}</span>
            <span class="sum-card-name" title="${escHtml(name)}">${escHtml(truncate(name, 40))}</span>
          </div>
          <div class="sum-card-meta">
            <span>👤 ${escHtml(author)}</span>
            <span>⏱ ${durText}</span>
            <span>💾 ${sizeText}</span>
          </div>
        </div>
      </div>
      <div class="sum-card-footer">
        <span class="sum-subtitle-badge ${hasSubtitle ? 'on' : 'off'}">${hasSubtitle ? '字幕已生成' : '无字幕'}</span>
        ${timeText ? `<span class="sum-time">${timeText}</span>` : ""}
        ${summaries.length > 0 ? `<span class="sum-count-badge">${summaries.length} 个总结</span>` : ""}
      </div>
      ${tagHtml}
      <div class="sum-card-actions">
        ${actionBtns}
      </div>
    </div>
  `;
}

function formatTimeSum(isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    const now = new Date();
    const diffMs = now - d;
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return "刚刚";
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} 小时前`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 7) return `${diffDay} 天前`;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${h}:${min}`;
  } catch {
    return isoStr;
  }
}

async function autoTagSource(type, id) {
  const btn = event?.target;
  if (btn) { btn.disabled = true; btn.textContent = "生成中..."; }
  try {
    const tags = await api.tags.auto({ source_type: type, source_id: id });
    showToast(`已生成 ${tags.length} 个标签`);
    await loadSources();
  } catch (e) {
    showToast(e.message || "标签生成失败", "error");
  }
  if (btn) { btn.disabled = false; btn.textContent = "🏷 智能标签"; }
}

async function generateSubtitleSum(type, id) {
  try {
    if (type === "video") {
      await api.videos.subtitle(id);
    } else {
      await api.recordings.subtitle(id);
    }
    showToast("字幕生成成功");
    await loadSources();
  } catch (e) {
    showToast(e.message || "字幕生成失败", "error");
  }
}

async function showGenerateDialog(type, id, name) {
  let dirs = [];
  try { dirs = await api.directions.list(); } catch { dirs = []; }

  const promptMap = {};
  dirs.forEach(d => { promptMap[d.name] = d.prompt; });

  const hasDirs = dirs.length > 0;
  const firstDir = hasDirs ? dirs[0].name : "内容摘要";

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal gen-summary-modal">
      <h3>生成 AI 总结</h3>
      <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px">${escHtml(name)}</p>
      <div class="setting-row" style="border:none;padding:0;margin-bottom:8px">
        <span class="setting-label">总结方向</span>
        <select id="gen-direction" class="setting-control">
          ${hasDirs ? `<option value="__all__">📦 全部方向（${dirs.length}个）</option>` : ""}
          ${dirs.map(d => `<option value="${escHtml(d.name)}">${escHtml(d.name)}</option>`).join("")}
          <option value="__custom__">✏️ 自定义</option>
        </select>
      </div>
      <div id="gen-prompt-area" style="margin-bottom:10px">
        <div style="font-size:12px;color:var(--text-secondary);margin-bottom:4px">提示词预览</div>
        <pre id="gen-prompt-preview" class="gen-prompt-preview">${hasDirs ? "将依次为所有方向生成总结（共" + dirs.length + "个方向）" : ""}</pre>
      </div>
      <div id="gen-custom-area" style="display:none;margin-bottom:10px">
        <div style="font-size:12px;color:var(--text-secondary);margin-bottom:4px">自定义提示词</div>
        <textarea id="gen-custom-prompt" class="gen-custom-prompt" spellcheck="false" placeholder="例如：请用简洁的语言总结以下内容的核心观点"></textarea>
      </div>
      <div id="gen-progress-area" style="display:none;margin-bottom:8px">
        <div style="font-size:12px;color:var(--text-secondary)" id="gen-progress-text"></div>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" id="gen-confirm-btn" onclick="confirmGenerate('${type}','${id}')">开始生成</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const sel = document.getElementById("gen-direction");
  const preview = document.getElementById("gen-prompt-preview");
  const promptArea = document.getElementById("gen-prompt-area");
  const customArea = document.getElementById("gen-custom-area");

    sel.onchange = () => {
      const val = sel.value;
      if (val === "__custom__") {
        promptArea.style.display = "none";
        customArea.style.display = "block";
      } else if (val === "__all__") {
        promptArea.style.display = "block";
        customArea.style.display = "none";
        preview.textContent = "将依次为所有方向生成总结（共" + dirs.length + "个方向）";
      } else {
        promptArea.style.display = "block";
        customArea.style.display = "none";
        preview.textContent = stripData(promptMap[val] || "");
      }
    };
}

function selectSumSource(id, checked) {
  if (checked) selectedSumSources.add(id);
  else selectedSumSources.delete(id);
  const card = document.querySelector(`.sum-card[data-id="${id}"]`);
  if (card) card.classList.toggle("selected", checked);
  updateBatchSummaryBtn();
}

function updateBatchSummaryBtn() {
  const btn = document.getElementById("btn-batch-summary");
  if (btn) btn.disabled = selectedSumSources.size === 0;
}

async function showBatchSummaryDialog() {
  const ids = [...selectedSumSources];
  if (!ids.length) return;
  const dirs = await api.directions.list().catch(() => []);
  if (!dirs.length) { showToast("没有可用的总结方向", "error"); return; }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal gen-summary-modal">
      <h3>批量总结</h3>
      <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px">已选择 ${ids.length} 个内容</p>
      <div class="setting-row" style="border:none;padding:0;margin-bottom:8px">
        <span class="setting-label">总结方向</span>
        <select id="batch-dir-select" class="setting-control">
          <option value="__all__">📦 全部方向（${dirs.length}个）</option>
          ${dirs.map(d => `<option value="${escHtml(d.name)}">${escHtml(d.name)}</option>`).join("")}
        </select>
      </div>
      <div id="batch-progress-area" style="display:none;margin-bottom:8px">
        <div style="font-size:12px;color:var(--text-secondary)" id="batch-progress-text"></div>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" id="batch-confirm-btn" onclick="confirmBatchSummary()">开始生成</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
}

async function confirmBatchSummary() {
  const ids = [...selectedSumSources];
  const dir = document.getElementById("batch-dir-select")?.value || "__all__";
  const btn = document.getElementById("batch-confirm-btn");
  const progressArea = document.getElementById("batch-progress-area");
  const progressText = document.getElementById("batch-progress-text");
  const sources = sourcesData.filter(s => ids.includes(s.id));
  if (!sources.length) return;

  const dirs = dir === "__all__" ? await api.directions.list().catch(() => []) : [{ name: dir }];
  if (!dirs.length) return;

  if (btn) btn.disabled = true;
  if (progressArea) progressArea.style.display = "block";

  let total = sources.length * dirs.length;
  let done = 0; let success = 0; let fail = 0;

  for (const s of sources) {
    for (const d of dirs) {
      done++;
      if (progressText) progressText.textContent = `[${done}/${total}] ${s.name || s.id} - ${d.name}`;
      if (btn) btn.textContent = `${done}/${total}`;
      try {
        await api.summaries.generate({ source_type: s.type, source_id: s.id, direction: d.name });
        success++;
      } catch (e) {
        fail++;
        console.warn("批量生成失败:", s.id, d.name, e.message);
      }
    }
  }

  if (progressText) progressText.textContent = `完成：成功 ${success}，失败 ${fail}`;
  showToast(`批量总结完成：成功 ${success} 个，失败 ${fail} 个`, fail > 0 ? "warn" : "info");
  if (btn) { btn.disabled = false; btn.textContent = "完成"; btn.onclick = () => { document.querySelector(".modal-overlay")?.remove(); }; }
  selectedSumSources.clear();
  await loadSources();
}

function stripData(text) {
  const idx = text.indexOf("字幕内容：");
  return idx >= 0 ? text.substring(0, idx).trim() : text;
}

async function confirmGenerate(type, id) {
  const direction = document.getElementById("gen-direction")?.value || "内容摘要";
  const btn = document.getElementById("gen-confirm-btn");
  if (!btn) return;

  if (direction === "__all__") {
    await confirmGenerateAll(type, id);
    return;
  }

  let body = { source_type: type, source_id: id };

  if (direction === "__custom__") {
    const customPrompt = document.getElementById("gen-custom-prompt")?.value?.trim();
    if (!customPrompt) { showToast("请输入自定义提示词", "error"); return; }
    body.direction = "自定义";
    body.custom_prompt = customPrompt;
  } else {
    body.direction = direction;
  }

  btn.disabled = true;
  btn.textContent = "生成中...";

  try {
    await api.summaries.generate(body);
    showToast("总结生成完成");
    document.querySelector(".modal-overlay")?.remove();
    await loadSources();
  } catch (e) {
    showToast(e.message || "生成失败", "error");
    btn.disabled = false;
    btn.textContent = "开始生成";
  }
}

async function confirmGenerateAll(type, id) {
  const dirs = await api.directions.list().catch(() => []);
  if (!dirs.length) { showToast("没有可用的总结方向", "error"); return; }

  const btn = document.getElementById("gen-confirm-btn");
  const progressArea = document.getElementById("gen-progress-area");
  const progressText = document.getElementById("gen-progress-text");
  if (btn) btn.disabled = true;
  if (progressArea) progressArea.style.display = "block";

  let success = 0; let fail = 0;
  for (let i = 0; i < dirs.length; i++) {
    const d = dirs[i];
    if (progressText) progressText.textContent = `正在生成：${d.name}（${i + 1}/${dirs.length}）`;
    if (btn) btn.textContent = `${i + 1}/${dirs.length}`;
    try {
      await api.summaries.generate({ source_type: type, source_id: id, direction: d.name });
      success++;
    } catch (e) {
      fail++;
      console.warn("批量生成失败:", d.name, e.message);
    }
  }

  if (progressText) progressText.textContent = `完成：成功 ${success}，失败 ${fail}`;
  showToast(`批量总结完成：成功 ${success} 个，失败 ${fail} 个`, fail > 0 ? "warn" : "info");
  if (btn) { btn.disabled = false; btn.textContent = "完成"; btn.onclick = () => { document.querySelector(".modal-overlay")?.remove(); }; }
  await loadSources();
}

async function openSummaryEditor(summaryId) {
  try {
    const data = await api.summaries.get(summaryId);
    currentSummary = data;
    editDirty = false;

    document.getElementById("sum-editor-title").textContent = `${data.direction} - ${data.source_name || "总结"}`;
    const textarea = document.getElementById("sum-editor-textarea");
    textarea.value = data.content || "";

    renderMarkdown(data.content || "");
    document.getElementById("sum-editor-overlay").style.display = "flex";

    const preview = document.getElementById("sum-editor-preview");

    let syncing = false;
    function syncScroll(source, target) {
      if (syncing) return;
      syncing = true;
      const sh = source.scrollHeight - source.clientHeight;
      if (sh <= 0) { syncing = false; return; }
      const ratio = source.scrollTop / sh;
      const th = target.scrollHeight - target.clientHeight;
      if (th > 0) target.scrollTop = ratio * th;
      syncing = false;
    }

    textarea.onscroll = () => syncScroll(textarea, preview);

    textarea.oninput = () => {
      editDirty = true;
      // save scroll ratio before re-render (which resets scrollTop)
      const prevRatio = preview.scrollHeight > preview.clientHeight
        ? preview.scrollTop / (preview.scrollHeight - preview.clientHeight) : 0;
      renderMarkdown(textarea.value);
      // restore scroll ratio after render
      if (prevRatio > 0) {
        const th = preview.scrollHeight - preview.clientHeight;
        if (th > 0) preview.scrollTop = prevRatio * th;
      }
    };
  } catch (e) {
    showToast("加载总结失败: " + e.message, "error");
  }
}

function renderMarkdown(text) {
  const preview = document.getElementById("sum-editor-preview");
  if (!preview) return;
  try {
    if (typeof marked !== "undefined") {
      preview.innerHTML = marked.parse(text);
    } else {
      preview.textContent = text;
    }
  } catch {
    preview.textContent = text;
  }
}

async function saveSummaryEdit() {
  if (!currentSummary) return;
  const textarea = document.getElementById("sum-editor-textarea");
  if (!textarea) return;

  try {
    await api.summaries.update(currentSummary.id, textarea.value);
    editDirty = false;
    showToast("已保存");
  } catch (e) {
    showToast("保存失败: " + e.message, "error");
  }
}

function closeSummaryEditor(e) {
  if (e && e.target !== e.currentTarget) return;
  if (editDirty && !confirm("有未保存的修改，确定关闭？")) return;
  document.getElementById("sum-editor-overlay").style.display = "none";
  currentSummary = null;
  editDirty = false;
}


