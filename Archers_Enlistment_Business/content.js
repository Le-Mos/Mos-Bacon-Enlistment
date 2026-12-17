"use strict";

let filling = false;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !Enlistment.isPortal(location.href)) return false;

  if (message.type === "inspect-portal") {
    sendResponse({ state: filling ? "filling" : PortalForm.pageState(document) });
    return false;
  }

  if (message.type !== "fill-portal") return false;
  if (filling) {
    sendResponse({ state: "filling", results: [] });
    return false;
  }

  filling = true;
  PortalForm.fill(document, message.plan, message.reserved ?? [])
    .then(sendResponse)
    .catch(() => sendResponse({ state: "review-required", results: [] }))
    .finally(() => { filling = false; });
  return true;
});
