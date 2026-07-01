let ws = null;
let wsReconnectTimer = null;
const listeners = {};

function connectWs(baseUrl) {
  if (ws && ws.readyState === WebSocket.OPEN) return;
  const wsUrl = baseUrl.replace("/api", "").replace("http://", "ws://");
  ws = new WebSocket(`${wsUrl}/ws`);

  ws.onopen = () => {
    console.log("WebSocket connected");
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      const type = data.type;
      if (listeners[type]) {
        listeners[type].forEach((fn) => fn(data));
      }
    } catch (e) {
      console.warn("WebSocket message parse error:", e);
    }
  };

  ws.onclose = () => {
    console.log("WebSocket disconnected, reconnecting in 5s...");
    ws = null;
    wsReconnectTimer = setTimeout(() => connectWs(baseUrl), 5000);
  };

  ws.onerror = () => {
    ws.close();
  };
}

function onWs(type, fn) {
  if (!listeners[type]) listeners[type] = [];
  listeners[type].push(fn);
}

function offWs(type, fn) {
  if (!listeners[type]) return;
  listeners[type] = listeners[type].filter((f) => f !== fn);
}
