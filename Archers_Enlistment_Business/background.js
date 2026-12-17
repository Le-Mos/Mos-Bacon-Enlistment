"use strict";

importScripts("shared.js", "finder.js");

const { portalUrl, isPortal, normalizePlan } = Enlistment;
let queue = Promise.resolve();

function serial(work) {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

async function setStatus(text, results = []) {
  await chrome.storage.local.set({ status: { text, results, at: Date.now() } });
}

async function portalTab(openIfMissing = false) {
  const matches = await chrome.tabs.query({ url: "https://archershub.dlsu.edu.ph/Enlistment_V2/*" });
  const tab = matches.filter((item) => isPortal(item.url)).find((item) => item.active) ??
    matches.find((item) => isPortal(item.url));
  return tab ?? (openIfMissing ? chrome.tabs.create({ url: portalUrl }) : null);
}

async function handleFinder(message, sender) {
  const tabs = await chrome.tabs.query({ url: "https://archershub.dlsu.edu.ph/CourseFinder/*" });
  const matches = tabs.filter((tab) => CourseFinder.isFinder(tab.url));
  const finder = matches.find((tab) => tab.windowId === sender.tab?.windowId) ?? matches[0];
  if (message.type === "finder-open") {
    if (finder) {
      if (finder.windowId !== sender.tab?.windowId) await chrome.windows.update(finder.windowId, { focused: true });
      await chrome.tabs.update(finder.id, { active: true });
    } else {
      await chrome.tabs.create({ url: CourseFinder.url });
    }
    return;
  }
  if (!finder) throw Error("Open Course Finder, sign in to Archer’s Hub if needed, then choose the campus and term.");
  const showResults = ["finder-sections", "finder-schedule"].includes(message.type) && sender.tab?.id != null;
  if (showResults) {
    if (finder.windowId !== sender.tab.windowId) await chrome.windows.update(finder.windowId, { focused: true });
    await chrome.tabs.update(finder.id, { active: true });
  }
  try {
    const lookup = async (request) => {
      const reply = await chrome.tabs.sendMessage(finder.id, request).catch(() => null);
      if (!reply) throw Error("Wait for Course Finder to load, or refresh its tab after updating the extension.");
      if (reply.error) throw Error(reply.error);
      return reply.data;
    };
    if (message.type !== "finder-schedule") return await lookup(message);

    const codes = [...new Set((message.codes ?? []).map(Enlistment.normalize))];
    if (!codes.length || codes.length > 25 || codes.some((code) => !/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code))) {
      throw Error("Add up to 25 valid course codes before refreshing.");
    }
    const { campus, session } = await lookup({ type: "finder-catalog" });
    if (!campus || !session) throw Error("Choose your campus and term in Course Finder, then refresh again.");
    const courses = {};
    const missing = [];
    for (const code of codes) {
      let catalog = null;
      for (const preferNative of [true, false]) {
        catalog = await lookup({ type: "finder-sections", code, preferNative }).catch(() => null);
        if (catalog && (catalog.campus !== campus || catalog.session !== session)) {
          throw Error("The Course Finder campus or term changed during the refresh. Try again.");
        }
        if (catalog?.current?.code === code && catalog.sections?.length) break;
      }
      if (catalog?.current?.code !== code || !catalog.sections?.length) {
        missing.push(code);
      } else {
        courses[code] = catalog.sections;
      }
    }
    if (!Object.keys(courses).length) {
      throw Error("Could not read any verified sections. Check the Course Finder tab, then try again.");
    }
    return { campus, session, courses, missing, checkedAt: Date.now() };
  } finally {
    if (showResults && (await chrome.tabs.get(finder.id).catch(() => null))?.active) {
      const planner = await chrome.tabs.get(sender.tab.id).catch(() => null);
      if (planner?.url === chrome.runtime.getURL("app.html")) {
        if (finder.windowId !== planner.windowId) await chrome.windows.update(planner.windowId, { focused: true }).catch(() => {});
        await chrome.tabs.update(planner.id, { active: true }).catch(() => {});
      }
    }
  }
}

async function inspect(tab) {
  if (tab.status === "loading") return "loading";
  try {
    return (await chrome.tabs.sendMessage(tab.id, { type: "inspect-portal" }))?.state ?? "unknown";
  } catch {
    return "disconnected";
  }
}

async function fillTab(tab, plan, reserved) {
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "fill-portal", plan, reserved });
  } catch {
    return { state: "disconnected", results: [] };
  }
}

const feedback = {
  closed: "Enlistment is still closed.",
  details: "Review your student details and click Save & Next in Archer’s Hub to reach Course Selection.",
  review: "Archer’s Hub is on the review step. Check the course list and submit in the portal.",
  dialog: "A portal message is open. Review it in Archer’s Hub.",
  "review-required": "Archer’s Hub stopped during selection. Review the choices and any messages before continuing.",
  filled: "Done. Green = picked. Red = pick it yourself in Archer’s Hub. Then click Final Submit there.",
  unknown: "This Archer’s Hub screen has not been recognized. Open Course Selection to fill your classes.",
  disconnected: "Refresh the Enlistment tab once, or sign in to Archer’s Hub and open Enlistment again.",
  loading: "Archer’s Hub is still loading. Try again when Course Selection is visible.",
  filling: "A fill is already running."
};

// Builds what the portal fill needs: the plan with class times, plus times
// that are already taken. Refuses plans whose first choices overlap.
async function preparePlan(rows, kind) {
  const { settings, availableSections: catalog } = await chrome.storage.local.get(["settings", "availableSections"]);
  const plan = normalizePlan(rows);
  if (!plan.length) throw new Error("Add at least one class and section.");
  const mainPlan = kind === "extra" ? normalizePlan((settings?.rows ?? []).filter((row) => String(row.code ?? "").trim() && String(row.sections ?? "").trim())) : [];
  const clashes = Enlistment.firstChoiceClashes([...mainPlan, ...plan], catalog);
  if (clashes.length) throw new Error("These classes overlap: " + clashes.join("; ") + ". Change one of them first.");
  const reserved = mainPlan.flatMap((course) => Enlistment.sectionTimes(catalog, course.code, course.sections[0]) ?? []);
  return { plan: Enlistment.withTimes(plan, catalog), reserved };
}

async function fillPlan(tab, { plan, reserved }) {
  await setStatus("Checking the Enlistment page.");
  const state = await inspect(tab);
  const result = state === "courses" ? (await setStatus("Selecting your sections in Archer’s Hub."), await fillTab(tab, plan, reserved)) :
    { state, results: [] };
  await setStatus(feedback[result?.state] ?? feedback.unknown, result?.results ?? []);
}

async function handle(message) {
  switch (message.type) {
    case "open-portal": {
      const tab = await portalTab(true);
      await chrome.tabs.update(tab.id, { active: true });
      return;
    }
    case "fill-now": {
      const prepared = await preparePlan(message.rows, message.kind);
      const tab = await portalTab();
      if (!tab) throw new Error("Open Enlistment in Archer’s Hub in Chrome first.");
      await fillPlan(tab, prepared);
      return;
    }
    default:
      throw new Error("Unknown app action.");
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url === chrome.runtime.getURL("popup.html")) {
    if (message.type !== "popup-fill") return false;
    serial(async () => {
      const tab = await chrome.tabs.get(message.tabId);
      if (!isPortal(tab.url)) throw new Error("Open the Enlistment page in Archer’s Hub first.");
      const { settings } = await chrome.storage.local.get("settings");
      await fillPlan(tab, await preparePlan(settings?.rows ?? [], "main"));
    }).then(() => respond({ ok: true }), (error) => respond({ ok: false, error: error.message }));
    return true;
  }
  if (sender.url !== chrome.runtime.getURL("app.html")) return false;
  const finderAction = ["finder-open", "finder-catalog", "finder-search", "finder-sections", "finder-schedule"].includes(message.type);
  const work = finderAction ? handleFinder(message, sender) : serial(() => handle(message));
  work.then((data) => respond({ ok: true, data }),
    (error) => respond({ ok: false, error: error.message }));
  return true;
});

// Clear leftovers from the removed enlistment watch.
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove(["watch", "weeklyScheduleCatalog", "checklist"]).catch(() => {});
  chrome.action.setBadgeText({ text: "" }).catch(() => {});
});
