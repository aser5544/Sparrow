let API_BASE = "http://127.0.0.1:8000/api";

async function initApi() {
  if (window.electronAPI) {
    try {
      API_BASE = await window.electronAPI.getBackendUrl();
    } catch (e) {
      console.warn("Failed to get backend URL from Electron, using default");
    }
  }
  connectWs(API_BASE);
}

async function apiFetch(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const timeout = 120000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const resp = await fetch(url, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
      signal: controller.signal,
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || `HTTP ${resp.status}`);
    }
    return resp.json();
  } catch (e) {
    if (e.name === "AbortError") throw new Error("请求超时，请检查网络或后端服务");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const api = {
  rooms: {
    list: (keyword = "") =>
      apiFetch(`/rooms${keyword ? `?keyword=${encodeURIComponent(keyword)}` : ""}`),
    add: (url) => apiFetch("/rooms", { method: "POST", body: JSON.stringify({ url }) }),
    remove: (id) => apiFetch(`/rooms/${id}`, { method: "DELETE" }),
    get: (id) => apiFetch(`/rooms/${id}`),
    checkLive: (id) => apiFetch(`/rooms/${id}/live`),
    stream: (id) => apiFetch(`/rooms/${id}/stream`),
    cover: (id) => apiFetch(`/rooms/${id}/cover`),
    refresh: () => apiFetch("/rooms/refresh", { method: "POST" }),
    batchRecord: (roomIds) => apiFetch("/rooms/batch-record", { method: "POST", body: JSON.stringify({ room_ids: roomIds }) }),
    batchStop: (roomIds) => apiFetch("/rooms/batch-stop", { method: "POST", body: JSON.stringify({ room_ids: roomIds }) }),
    updateSchedule: (id, data) => apiFetch(`/rooms/${id}/schedule`, { method: "PUT", body: JSON.stringify(data) }),
  },
  recordings: {
    listAll: (anchor = "", fmt = "") => {
      const params = new URLSearchParams();
      if (anchor) params.set("anchor", anchor);
      if (fmt) params.set("fmt", fmt);
      return apiFetch(`/recordings?${params}`);
    },
    start: (roomId) => apiFetch(`/rooms/${roomId}/record`, { method: "POST" }),
    stop: (roomId) => apiFetch(`/rooms/${roomId}/stop`, { method: "POST" }),
    subtitle: (id) => apiFetch(`/recordings/${id}/subtitle`, { method: "POST" }),
  },
  videos: {
    import: (url) => apiFetch("/videos/import", { method: "POST", body: JSON.stringify({ url }) }),
    list: (keyword = "") =>
      apiFetch(`/videos${keyword ? `?keyword=${encodeURIComponent(keyword)}` : ""}`),
    remove: (id) => apiFetch(`/videos/${id}`, { method: "DELETE" }),
    subtitle: (id) => apiFetch(`/videos/${id}/subtitle`, { method: "POST" }),
  },
  summaries: {
    sources: () => apiFetch("/summaries/sources"),
    list: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/summaries${qs ? `?${qs}` : ""}`);
    },
    prompts: () => apiFetch("/summaries/prompts"),
    generate: (data) => apiFetch("/summaries/generate", { method: "POST", body: JSON.stringify(data) }),
    get: (id) => apiFetch(`/summaries/${id}`),
    update: (id, content) => apiFetch(`/summaries/${id}`, { method: "PUT", body: JSON.stringify({ content }) }),
    remove: (id) => apiFetch(`/summaries/${id}`, { method: "DELETE" }),
  },
  directions: {
    list: () => apiFetch("/directions"),
    create: (data) => apiFetch("/directions", { method: "POST", body: JSON.stringify(data) }),
    update: (id, data) => apiFetch(`/directions/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    remove: (id) => apiFetch(`/directions/${id}`, { method: "DELETE" }),
  },
  tags: {
    list: (sourceType, sourceId) => apiFetch(`/tags?source_type=${sourceType}&source_id=${sourceId}`),
    auto: (data) => apiFetch("/tags/auto", { method: "POST", body: JSON.stringify(data) }),
    remove: (id) => apiFetch(`/tags/${id}`, { method: "DELETE" }),
  },
  settings: {
    get: () => apiFetch("/settings"),
    save: (data) => apiFetch("/settings", { method: "PUT", body: JSON.stringify(data) }),
    reset: () => apiFetch("/settings/reset", { method: "POST" }),
    llmProviders: () => apiFetch("/settings/llm-providers"),
    llmDefaults: () => apiFetch("/settings/llm-defaults"),
    testLlm: () => apiFetch("/settings/llm/test", { method: "POST" }),
  },
};
