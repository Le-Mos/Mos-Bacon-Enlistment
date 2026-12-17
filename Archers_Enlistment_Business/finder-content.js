"use strict";

let findingSections = false;
let unverifiedTable;

function tableIdentity(catalog, sections = JSON.stringify(catalog.sections)) {
  return JSON.stringify([catalog.campus, catalog.session, catalog.current?.code, sections]);
}

function verifiedCatalog(catalog) {
  if (catalog.previousSections) unverifiedTable = tableIdentity(catalog, catalog.previousSections);
  if (tableIdentity(catalog) === unverifiedTable) return { ...catalog, sections: [] };
  return catalog;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !CourseFinder.isFinder(location.href)) return false;
  if (message.type === "finder-catalog") {
    if (findingSections) sendResponse({ error: "A section lookup is still running. Try again in a moment." });
    else sendResponse({ data: verifiedCatalog(CourseFinder.catalog(document)) });
    return false;
  }
  if (message.type !== "finder-sections" && message.type !== "finder-search") return false;
  if (findingSections) {
    sendResponse({ error: "A section lookup is still running. Try again in a moment." });
    return false;
  }
  findingSections = true;
  const request = message.type === "finder-search" ? CourseFinder.searchPortal(document, message.query) :
    CourseFinder.chooseCourse(document, message.code, message.preferNative === true);
  request
    .then((data) => sendResponse({ data: message.type === "finder-sections" ? verifiedCatalog(data) : data }),
      (error) => sendResponse({ error: error.message }))
    .finally(() => { findingSections = false; });
  return true;
});
