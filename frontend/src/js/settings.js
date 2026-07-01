async function renderSettings() {
  const container = document.getElementById("page-settings");
  try {
    const s = await api.settings.get();
    const providers = await api.settings.llmProviders();
    const defaults = await api.settings.llmDefaults();

    container.innerHTML = `
      <div class="card">
        <div class="card-title">录制设置</div>

        <div class="setting-row">
          <span class="setting-label">录制保存路径</span>
          <div class="setting-control">
            <input type="text" id="set-save_path" value="${s.save_path || ""}">
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">视频格式</span>
          <div class="setting-control">
            <select id="set-video_format">
              <option value="ts" ${s.video_format === "ts" ? "selected" : ""}>TS</option>
              <option value="mp4" ${s.video_format === "mp4" ? "selected" : ""}>MP4</option>
            </select>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">录制清晰度</span>
          <div class="setting-control">
            <select id="set-quality">
              <option value="origin" ${s.quality === "origin" ? "selected" : ""}>原画</option>
              <option value="hd" ${s.quality === "hd" ? "selected" : ""}>高清</option>
              <option value="sd" ${s.quality === "sd" ? "selected" : ""}>标清</option>
            </select>
          </div>
        </div>


        <div class="setting-row">
          <span class="setting-label">启用分段录制</span>
          <div class="setting-control">
            <div class="toggle ${s.segment_enabled ? "active" : ""}" id="set-segment_enabled"></div>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">分段时间（秒）</span>
          <div class="setting-control">
            <input type="number" id="set-segment_duration" value="${s.segment_duration || 3600}" min="60">
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">强制 HTTPS 转录</span>
          <div class="setting-control">
            <div class="toggle ${s.force_https ? "active" : ""}" id="set-force_https"></div>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">录制完成后自动转 MP4</span>
          <div class="setting-control">
            <div class="toggle ${s.auto_convert ? "active" : ""}" id="set-auto_convert"></div>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">转码后删除源文件</span>
          <div class="setting-control">
            <div class="toggle ${s.delete_source ? "active" : ""}" id="set-delete_source"></div>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">启用实时字幕</span>
          <div class="setting-control">
            <div class="toggle ${s.subtitle_enabled ? "active" : ""}" id="set-subtitle_enabled"></div>
          </div>
        </div>

      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-title">AI 大模型配置</div>

        <div class="setting-row">
          <span class="setting-label">供应商</span>
          <div class="setting-control">
            <select id="set-llm_provider" style="width:100%">
              ${providers.map(p => `<option value="${p.id}" ${s.llm_provider === p.id ? "selected" : ""}>${p.name}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">API Key</span>
          <div class="setting-control">
            <input type="password" id="set-llm_api_key" value="${s.llm_api_key || ""}" placeholder="sk-...">
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">API 地址</span>
          <div class="setting-control">
            <input type="text" id="set-llm_api_url" value="${s.llm_api_url || defaults[s.llm_provider]?.url || ""}" placeholder="${defaults[s.llm_provider]?.url || ""}">
          </div>
        </div>

        <div class="setting-row">
          <span class="setting-label">模型</span>
          <div class="setting-control">
            <input type="text" id="set-llm_model" value="${s.llm_model || defaults[s.llm_provider]?.model || ""}" placeholder="${defaults[s.llm_provider]?.model || ""}">
          </div>
        </div>

        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
          <button class="btn btn-ghost" id="btn-test-llm">测试连接</button>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-title">总结方向管理</div>
        <div id="directions-list" style="margin-bottom:12px"></div>
        <div style="display:flex;gap:8px">
          <input type="text" id="dir-new-name" placeholder="方向名称" style="flex:1">
          <input type="text" id="dir-new-prompt" placeholder="提示词模板（用 {text} 代表字幕内容）" style="flex:2">
          <button class="btn btn-primary btn-sm" id="btn-add-direction">添加</button>
        </div>
      </div>

      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:24px;padding-bottom:40px">
        <button class="btn btn-ghost" id="btn-reset-settings">恢复默认</button>
        <button class="btn btn-primary" id="btn-save-settings">保存设置</button>
      </div>
    `;

    // Toggle switches
    document.querySelectorAll(".toggle").forEach((el) => {
      el.addEventListener("click", () => el.classList.toggle("active"));
    });

    // Provider change → update default URL + model
    document.getElementById("set-llm_provider").onchange = () => {
      const prov = document.getElementById("set-llm_provider").value;
      const def = defaults[prov];
      if (def) {
        const urlInput = document.getElementById("set-llm_api_url");
        if (urlInput && !urlInput.value) urlInput.value = def.url;
        const modelInput = document.getElementById("set-llm_model");
        if (modelInput && !modelInput.value) modelInput.value = def.model;
      }
    };

    document.getElementById("btn-save-settings").addEventListener("click", saveSettings);
    document.getElementById("btn-reset-settings").addEventListener("click", resetSettings);
    document.getElementById("btn-test-llm").addEventListener("click", testLlm);
    document.getElementById("btn-add-direction").addEventListener("click", addDirection);
    renderDirections();
  } catch (e) {
    container.innerHTML = `<p style="color:#999">加载设置失败: ${e.message}</p>`;
  }
}

function collectSettings() {
  const fields = ["save_path", "video_format", "quality", "segment_duration"];
  const data = {};
  fields.forEach((f) => {
    const el = document.getElementById(`set-${f}`);
    if (el) data[f] = el.value;
  });
  ["segment_enabled", "force_https", "auto_convert", "delete_source", "subtitle_enabled"].forEach((f) => {
    const el = document.getElementById(`set-${f}`);
    if (el) data[f] = el.classList.contains("active");
  });
  if (data.segment_duration) data.segment_duration = parseInt(data.segment_duration);

  // LLM settings
  ["llm_provider", "llm_api_key", "llm_api_url", "llm_model"].forEach(f => {
    const el = document.getElementById(`set-${f}`);
    if (el) data[f] = el.value;
  });

  return data;
}

async function saveSettings() {
  const btn = document.getElementById("btn-save-settings");
  btn.disabled = true;
  btn.textContent = "保存中...";
  try {
    const data = collectSettings();
    await api.settings.save(data);
    showToast("设置已保存");
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "保存设置";
  }
}

async function resetSettings() {
  if (!confirm("恢复默认设置？")) return;
  try {
    await api.settings.reset();
    renderSettings();
    showToast("已恢复默认");
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function testLlm() {
  // Save first
  const data = collectSettings();
  try {
    await api.settings.save(data);
  } catch (e) {
    showToast("请先保存设置", "warn");
    return;
  }

  const btn = document.getElementById("btn-test-llm");
  btn.disabled = true;
  btn.textContent = "测试中...";
  try {
    const result = await api.settings.testLlm();
    showToast("连接成功: " + (result.message || ""), "info", 5000);
  } catch (e) {
    showToast("测试失败: " + e.message, "error", 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = "测试连接";
  }
}

async function renderDirections() {
  const el = document.getElementById("directions-list");
  if (!el) return;
  try {
    const dirs = await api.directions.list();
    el.innerHTML = dirs.map(d => `
      <div class="dir-item" data-id="${d.id}">
        <div class="dir-item-info">
          <strong>${escHtml(d.name)}</strong>
          <pre class="dir-prompt">${escHtml(truncate(d.prompt, 100))}</pre>
        </div>
        <div class="dir-item-actions">
          <button class="btn btn-sm btn-ghost" onclick="editDirection('${d.id}')">编辑</button>
          <button class="btn btn-sm btn-danger" onclick="deleteDirection('${d.id}')">删除</button>
        </div>
      </div>
    `).join("");
  } catch (e) {
    el.innerHTML = `<p style="color:var(--text-muted);font-size:12px">加载失败: ${e.message}</p>`;
  }
}

async function addDirection() {
  const name = document.getElementById("dir-new-name")?.value?.trim();
  const prompt = document.getElementById("dir-new-prompt")?.value?.trim();
  if (!name || !prompt) { showToast("请填写方向名称和提示词", "error"); return; }
  try {
    await api.directions.create({ name, prompt });
    document.getElementById("dir-new-name").value = "";
    document.getElementById("dir-new-prompt").value = "";
    await renderDirections();
    showToast("已添加");
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function editDirection(id) {
  let dirs, cur;
  try {
    dirs = await api.directions.list();
    cur = dirs.find(d => d.id === id);
  } catch (e) {
    showToast("获取方向数据失败: " + e.message, "error"); return;
  }
  if (!cur) { showToast("方向不存在", "error"); return; }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal" style="width:560px">
      <h3 style="margin-bottom:16px">编辑总结方向</h3>
      <div style="margin-bottom:12px">
        <label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:4px">方向名称</label>
        <input type="text" id="edit-dir-name" value="${escHtml(cur.name)}" style="width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;outline:none;background:var(--card-bg);color:var(--text)">
      </div>
      <div style="margin-bottom:16px">
        <label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:4px">提示词模板</label>
        <textarea id="edit-dir-prompt" style="width:100%;height:160px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;font-size:13px;font-family:inherit;outline:none;resize:vertical;background:var(--card-bg);color:var(--text)"></textarea>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="btn btn-ghost" id="edit-dir-cancel">取消</button>
        <button class="btn btn-primary" id="edit-dir-confirm">保存</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const nameInput = overlay.querySelector("#edit-dir-name");
  const promptInput = overlay.querySelector("#edit-dir-prompt");
  promptInput.value = cur.prompt;

  const close = () => overlay.remove();
  overlay.querySelector("#edit-dir-cancel").onclick = close;
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  overlay.querySelector("#edit-dir-confirm").onclick = async () => {
    const name = nameInput.value.trim();
    const promptText = promptInput.value.trim();
    if (!name || !promptText) { showToast("名称和提示词不能为空", "error"); return; }
    if (name === cur.name && promptText === cur.prompt) { close(); return; }
    try {
      await api.directions.update(id, { name, prompt: promptText });
      await renderDirections();
      showToast("已更新");
      close();
    } catch (e) {
      showToast(e.message, "error");
    }
  };
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); promptInput.focus(); }
  });
  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { close(); }
  });
  setTimeout(() => nameInput.focus(), 50);
}

async function deleteDirection(id) {
  if (!confirm("确定删除该方向？")) return;
  try {
    await api.directions.remove(id);
    await renderDirections();
    showToast("已删除");
  } catch (e) {
    showToast(e.message, "error");
  }
}


