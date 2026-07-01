function renderAbout() {
  const container = document.getElementById("page-about");
  container.innerHTML = `
    <div class="card about-card">
      <h2>Sparrow</h2>
      <p>
        基于 Python + Electron 的抖音直播录制工具。<br>
        支持录制、视频下载、AI 总结、实时字幕等功能。
      </p>
      <div class="version">版本 1.0.0</div>
    </div>
  `;
}
