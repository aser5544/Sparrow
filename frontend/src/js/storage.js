async function renderStorage() {
  const el = document.getElementById("page-storage");
  el.innerHTML = `
    <div class="section-header">
      <h2>用量分析</h2>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:14px;margin-bottom:16px">
      <div class="stat-card" style="border-top:3px solid var(--accent)">
        <div class="stat-card-top">
          <div>
            <div class="stat-value" id="st-total-size" style="color:var(--accent)">-</div>
            <div class="stat-label" style="color:var(--text-secondary)">总大小</div>
            <div class="stat-detail" id="st-size-detail"></div>
          </div>
          <div class="stat-card-icon" style="background:rgba(108,92,231,0.12)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
          </div>
        </div>
      </div>
      <div class="stat-card" style="border-top:3px solid var(--success)">
        <div class="stat-card-top">
          <div>
            <div class="stat-value" id="st-total-files" style="color:var(--success)">-</div>
            <div class="stat-label" style="color:var(--text-secondary)">总文件数</div>
          </div>
          <div class="stat-card-icon" style="background:rgba(0,184,148,0.12)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#00b894" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          </div>
        </div>
      </div>
      <div class="stat-card" style="border-top:3px solid var(--warn)">
        <div class="stat-card-top">
          <div>
            <div class="stat-value" id="st-total-tokens" style="color:#e17055">-</div>
            <div class="stat-label" style="color:var(--text-secondary)">总 Token 消耗</div>
          </div>
          <div class="stat-card-icon" style="background:rgba(225,112,85,0.12)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e17055" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
          </div>
        </div>
      </div>
      <div class="stat-card" style="border-top:3px solid #0984e3">
        <div class="stat-card-top">
          <div>
            <div class="stat-value" id="st-total-calls" style="color:#0984e3">-</div>
            <div class="stat-label" style="color:var(--text-secondary)">API 调用次数</div>
          </div>
          <div class="stat-card-icon" style="background:rgba(9,132,227,0.12)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0984e3" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          </div>
        </div>
      </div>
    </div>
    <div id="st-rooms-list"></div>
    <div id="st-usage-section" style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border)"></div>
    <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border)">
      <h3 style="font-size:14px;margin-bottom:8px">清理</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select id="st-cleanup-room" style="width:160px">
          <option value="">全部房间</option>
        </select>
        <input type="number" id="st-keep-last" placeholder="保留最近 N 个" style="width:130px" min="0">
        <label style="font-size:12px;display:flex;align-items:center;gap:4px">
          <input type="checkbox" id="st-del-subs" checked> 删除字幕
        </label>
        <label style="font-size:12px;display:flex;align-items:center;gap:4px">
          <input type="checkbox" id="st-del-sums" checked> 删除总结
        </label>
        <button class="btn btn-danger btn-sm" onclick="doCleanup()">执行清理</button>
      </div>
    </div>
    <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border)">
      <h3 style="font-size:14px;margin-bottom:8px">导出备份</h3>
      <p style="font-size:12px;color:var(--text-secondary);margin-bottom:8px">将所有录制文件、字幕和总结导出为 ZIP 包</p>
      <div style="display:flex;gap:8px;align-items:center">
        <select id="st-export-room" style="width:160px">
          <option value="">全部房间</option>
        </select>
        <button class="btn btn-primary btn-sm" onclick="doExport()">下载 ZIP</button>
      </div>
    </div>
  `;
  await loadStorageData();
  await loadUsageData();
}

async function loadStorageData() {
  try {
    const data = await apiFetch("/storage/overview");
    document.getElementById("st-total-size").textContent = formatSize(data.total_size);
    document.getElementById("st-total-files").textContent = data.total_files;
    const sizeDetail = document.getElementById("st-size-detail");
    if (sizeDetail) {
      const parts = [];
      if (data.recording_size) parts.push("录屏 " + formatSize(data.recording_size));
      if (data.video_size) parts.push("视频 " + formatSize(data.video_size));
      if (data.summary_size) parts.push("总结 " + formatSize(data.summary_size));
      sizeDetail.textContent = parts.join(" · ");
    }

    const list = document.getElementById("st-rooms-list");
    const colors = ["#6c5ce7","#00b894","#fdcb6e","#e17055","#0984e3","#fd79a8","#00cec9","#a29bfe","#55efc4","#fab1a0","#81ecec","#b2bec3"];
    const total = data.recording_size || data.total_size || 0;
    if (total > 0 && data.rooms.length) {
      let cumAngle = 0;
      const slices = data.rooms.map((r, i) => {
        const ratio = r.size / total;
        const angle = ratio * 360;
        const start = cumAngle;
        cumAngle += angle;
        return { name: r.name, size: r.size, file_count: r.file_count, color: colors[i % colors.length], ratio, angle, start };
      });
      const cx = 100, cy = 100, radius = 85;
      function polar(cx, cy, r, deg) {
        const rad = (deg - 90) * Math.PI / 180;
        return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
      }
      let sliceEls = '';
      slices.forEach((s, i) => {
        if (s.angle >= 360) {
          sliceEls += `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="${s.color}" stroke="var(--card-bg)" stroke-width="2" data-st-idx="${i}" class="st-pie-slice"/>`;
          return;
        }
        if (s.angle <= 0) return;
        const p1 = polar(cx, cy, radius, s.start);
        const p2 = polar(cx, cy, radius, s.start + Math.min(s.angle, 359.9));
        const large = s.angle > 180 ? 1 : 0;
        sliceEls += `<path d="M${cx} ${cy} L${p1.x} ${p1.y} A${radius} ${radius} 0 ${large} 1 ${p2.x} ${p2.y} Z" fill="${s.color}" stroke="var(--card-bg)" stroke-width="2" data-st-idx="${i}" class="st-pie-slice"/>`;
      });
      list.innerHTML = `
        <div style="font-size:13px;color:var(--text-secondary);margin-bottom:8px">各房间存储分布</div>
        <div style="display:flex;align-items:center;gap:24px;flex-wrap:wrap">
          <svg width="200" height="200" viewBox="0 0 200 200" style="flex-shrink:0" id="st-pie-svg">
            ${sliceEls}
          </svg>
          <div style="display:flex;flex-direction:column;gap:4px;font-size:12px;min-width:180px" id="st-pie-legend">
            ${slices.map((s, i) => `
              <div data-st-idx="${i}" class="st-pie-legend-item" style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:2px 4px;border-radius:4px">
                <span style="width:10px;height:10px;border-radius:2px;background:${s.color};flex-shrink:0"></span>
                <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(s.name)}</span>
                <span style="color:var(--text-muted)">${(s.ratio * 100).toFixed(1)}%</span>
              </div>
            `).join("")}
          </div>
        </div>
        <div id="st-pie-tooltip" style="font-size:12px;color:var(--text-secondary);margin-top:8px;text-align:center;min-height:1.2em">鼠标悬停查看详情</div>
      `;
      function showPieInfo(idx) {
        const s = slices[idx];
        if (s) document.getElementById("st-pie-tooltip").textContent = s.name + " — " + formatSize(s.size) + " (" + s.file_count + " 个文件)";
      }
      function hidePieInfo() {
        document.getElementById("st-pie-tooltip").textContent = "鼠标悬停查看详情";
      }
      document.querySelectorAll(".st-pie-slice, .st-pie-legend-item").forEach(el => {
        el.addEventListener("mouseenter", () => showPieInfo(+el.dataset.stIdx));
        el.addEventListener("mouseleave", hidePieInfo);
      });
    } else {
      list.innerHTML = `<div style="font-size:13px;color:var(--text-secondary)">暂无存储数据</div>`;
    }

    const names = data.rooms.map(r => r.name);
    for (const selId of ["st-cleanup-room", "st-export-room"]) {
      const sel = document.getElementById(selId);
      if (sel) {
        names.forEach(n => {
          const opt = document.createElement("option");
          opt.value = n; opt.textContent = n;
          sel.appendChild(opt);
        });
      }
    }
  } catch (e) {
    showToast("加载存储信息失败: " + e.message, "error");
  }
}

async function loadUsageData() {
  try {
    const stats = await apiFetch("/usage/stats");
    const total = stats.total || {};
    document.getElementById("st-total-tokens").textContent = fmtToken(total.total || 0);
    document.getElementById("st-total-calls").textContent = (stats.by_provider || []).reduce((s, p) => s + (p.calls || 0), 0);

    let html = '<h3 style="font-size:14px;margin-bottom:8px">API 调用统计</h3>';

    if (stats.by_provider && stats.by_provider.length) {
      const maxVal = Math.max(...stats.by_provider.map(p => p.total || 0), 1);
      html += '<div style="font-size:13px;color:var(--text-secondary);margin-bottom:8px">按供应商</div>';
      html += '<div class="st-room-list">';
      for (const p of stats.by_provider) {
        html += `
          <div class="st-room-item">
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px">
              <strong>${escHtml(p.provider)}</strong>
              <span>${fmtToken(p.total)} (${p.calls} 次调用)</span>
            </div>
            <div class="st-bar-bg">
              <div class="st-bar-fill" style="width:${(p.total / maxVal) * 100}%"></div>
            </div>
          </div>`;
      }
      html += '</div>';
    }

    if (stats.daily && stats.daily.length) {
      html += '<div style="font-size:13px;color:var(--text-secondary);margin:12px 0 8px">近30天用量</div>';
      html += '<div style="font-size:12px;max-height:240px;overflow-y:auto">';
      html += '<table style="width:100%;border-collapse:collapse"><thead><tr style="color:var(--text-secondary)"><th style="text-align:left;padding:4px 8px;border-bottom:1px solid var(--border)">日期</th><th style="text-align:right;padding:4px 8px;border-bottom:1px solid var(--border)">Token</th><th style="text-align:right;padding:4px 8px;border-bottom:1px solid var(--border)">调用次数</th></tr></thead><tbody>';
      for (const d of stats.daily) {
        html += `<tr><td style="padding:3px 8px">${escHtml(d.day)}</td><td style="padding:3px 8px;text-align:right">${fmtToken(d.total)}</td><td style="padding:3px 8px;text-align:right">${d.calls}</td></tr>`;
      }
      html += '</tbody></table></div>';
    }

    document.getElementById("st-usage-section").innerHTML = html;
  } catch (e) {
    document.getElementById("st-usage-section").innerHTML = '<p style="color:#999;font-size:13px">加载用量数据失败</p>';
  }
}

async function doCleanup() {
  if (!confirm("确定执行清理？此操作不可恢复！")) return;
  const room = document.getElementById("st-cleanup-room")?.value || "";
  const keep = parseInt(document.getElementById("st-keep-last")?.value || "0");
  const delSubs = document.getElementById("st-del-subs")?.checked || false;
  const delSums = document.getElementById("st-del-sums")?.checked || false;
  try {
    const res = await apiFetch("/storage/cleanup", {
      method: "POST",
      body: JSON.stringify({
        room_names: room ? [room] : [],
        keep_last: keep,
        include_subtitles: delSubs,
        include_summaries: delSums,
      }),
    });
    showToast(`清理完成：删除 ${res.deleted.recordings} 个录制文件，${res.deleted.subtitles} 个字幕，${res.deleted.summaries} 个总结`);
    await loadStorageData();
  } catch (e) {
    showToast("清理失败: " + e.message, "error");
  }
}

async function doExport() {
  const room = document.getElementById("st-export-room")?.value || "";
  const params = new URLSearchParams();
  if (room) params.set("room_id", room);
  const url = `${API_BASE}/export/package${params.toString() ? "?" + params : ""}`;
  const a = document.createElement("a");
  a.href = url;
  a.download = "backup.zip";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function fmtToken(n) {
  if (!n) return "0";
  if (n < 1000) return String(n);
  if (n < 1000000) return (n / 1000).toFixed(1) + "K";
  return (n / 1000000).toFixed(1) + "M";
}
