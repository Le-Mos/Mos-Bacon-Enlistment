"use strict";

const fill = document.getElementById("fill");
const context = document.getElementById("context");
const status = document.getElementById("status");
const results = document.getElementById("results");

function renderStatus(entry) {
  status.textContent = entry?.text ?? "";
  status.hidden = !status.textContent;
  results.replaceChildren();
  for (const { code, section, status: outcome } of entry?.results ?? []) {
    const row = document.createElement("li");
    row.textContent = [code, section, outcome].filter(Boolean).join(" · ");
    results.append(row);
  }
  results.hidden = !results.children.length;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.status) renderStatus(changes.status.newValue);
});

async function init() {
  const [[tab], { settings, status: previous }] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get(["settings", "status"])
  ]);
  if (!Enlistment.isPortal(tab?.url)) {
    context.textContent = "Open Enlistment in Archer’s Hub to fill your sections.";
    return;
  }
  const count = Enlistment.normalizePlan(settings?.rows ?? []).length;
  if (!count) {
    context.textContent = "Add courses and sections in the planner.";
    return;
  }
  context.textContent = `${count} saved ${count === 1 ? "course" : "courses"} · Archer’s Hub`;
  renderStatus(previous);
  fill.disabled = false;
  fill.addEventListener("click", async () => {
    fill.disabled = true;
    renderStatus({ text: "Checking the Enlistment page." });
    try {
      const reply = await chrome.runtime.sendMessage({ type: "popup-fill", tabId: tab.id });
      if (!reply?.ok) throw new Error(reply?.error || "The extension did not respond.");
    } catch (error) {
      renderStatus({ text: error.message });
    } finally {
      fill.disabled = false;
    }
  });
}

init().catch(error => {
  context.textContent = "Check your saved sections in the planner.";
  renderStatus({ text: error.message });
});
