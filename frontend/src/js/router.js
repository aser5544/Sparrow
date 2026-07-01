let currentPage = "dashboard";

function navigate(page) {
  currentPage = page;
  document.querySelectorAll(".nav-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.page === page);
  });
  document.querySelectorAll(".page").forEach((el) => {
    el.classList.toggle("active", el.id === `page-${page}`);
  });
  renderPage(page);
}

document.getElementById("nav-menu").addEventListener("click", (e) => {
  const item = e.target.closest(".nav-item");
  if (item) navigate(item.dataset.page);
});

async function renderPage(page) {
  switch (page) {
    case "dashboard": renderDashboard(); break;
    case "rooms": renderRooms(); break;
    case "videos": renderVideos(); break;
    case "summaries": renderSummaries(); break;
    case "storage": renderStorage(); break;
    case "subtitle-search": renderSubtitleSearch(); break;
    case "recordings": renderRecordings(); break;
    case "settings": renderSettings(); break;
    case "about": renderAbout(); break;
  }
}
