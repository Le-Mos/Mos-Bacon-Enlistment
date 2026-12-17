"use strict";

// Mos' Bacon Enlistment: one page. Your classes -> pick sections -> calendar -> Fill now.
// Rule: a section that overlaps another class's chosen section can't be added.

const $ = (id) => document.getElementById(id);
const emptyRow = () => ({ code: "", sections: "" });
const codeOk = (code) => /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code);
const colors = ["#e9ad55", "#e07b4f", "#8fc46f", "#c39be3", "#6fb6cc", "#e88fa3", "#c9b06a", "#82a6ea", "#d6905e", "#9fd0b5"];

let rows = [emptyRow()];       // Your classes
let extraRows = [emptyRow()];  // Add more classes later
let catalog = null;            // { campus, session, checkedAt, courses: { CODE: [{ section, schedule, teacher, cap, enrolled }] } }
let busy = false;
let refreshing = false;
let lastFill = "main";

const save = () => chrome.storage.local.set({ settings: { rows, extraRows } }).catch(() => {});
const sectionsOf = (row) => [...new Set(Enlistment.normalize(row.sections).split(/[,>\s]+/).filter(Boolean))];

function make(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null && text !== "") node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, title, action, className = "outline", disabled = false) {
  const node = make("button", text, className);
  node.type = "button";
  node.title = title;
  node.setAttribute("aria-label", title);
  node.disabled = disabled;
  node.addEventListener("click", action);
  return node;
}

// ---------- data helpers ----------

// Every valid course in both lists (first one wins if a code repeats).
function entries() {
  const seen = new Set();
  const out = [];
  for (const [list, kind] of [[rows, "main"], [extraRows, "extra"]]) {
    for (const row of list) {
      const code = Enlistment.normalize(row.code);
      if (!codeOk(code) || seen.has(code)) continue;
      seen.add(code);
      out.push({ code, kind, row, sections: sectionsOf(row) });
    }
  }
  return out;
}

const info = (code, section) => catalog?.courses?.[code]?.find((item) => item.section === section) ?? null;
const timesOf = (code, section) => Enlistment.sectionTimes(catalog, code, section);

// The class (other than `code`) whose chosen section overlaps `section`, if any.
function overlapFor(code, section) {
  const times = timesOf(code, section);
  if (!times) return null;
  for (const other of entries()) {
    if (other.code === code || !other.sections[0]) continue;
    const otherTimes = timesOf(other.code, other.sections[0]);
    if (otherTimes && Enlistment.clash(times, otherTimes)) return other.code + " " + other.sections[0];
  }
  return null;
}

function clock(minute) {
  const hour = Math.floor(minute / 60);
  return (hour % 12 || 12) + ":" + String(minute % 60).padStart(2, "0") + (hour < 12 ? " AM" : " PM");
}
function range(start, end) {
  const a = clock(start);
  const b = clock(end);
  return (a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a) + "–" + b;
}
const meetingText = (m) => Enlistment.days[m.day].slice(0, 3) + " " + range(m.start, m.end) + (m.location ? " · " + m.location : "");

function colorOf(code) {
  const index = entries().findIndex((entry) => entry.code === code);
  return colors[(index < 0 ? 0 : index) % colors.length];
}

// ---------- changing sections ----------

function note(text) {
  $("refresh-status").textContent = text;
}

function setSections(entry, list) {
  entry.row.sections = list.join(", ");
  void save();
  renderRows();
}

function addSection(entry, section) {
  const hit = overlapFor(entry.code, section);
  if (hit) return note("Can’t add " + entry.code + " " + section + ": it overlaps " + hit + ".");
  setSections(entry, [...entry.sections, section]);
  note("Added " + entry.code + " " + section + (entry.sections.length ? " as backup." : " to your schedule."));
}

function makeFirst(entry, section) {
  const hit = overlapFor(entry.code, section);
  if (hit) return note("Can’t use " + entry.code + " " + section + ": it overlaps " + hit + ".");
  setSections(entry, [section, ...entry.sections.filter((item) => item !== section)]);
  note(entry.code + " " + section + " is now on your calendar.");
}

function removeSection(entry, section) {
  setSections(entry, entry.sections.filter((item) => item !== section));
}

// ---------- step 1: class rows ----------

function rowLine(list, row) {
  const code = Enlistment.normalize(row.code);
  const sections = sectionsOf(row);
  if (!code) return { text: "", kind: "" };
  if (!codeOk(code)) return { text: "Use a course code like ACCBUS3.", kind: "bad" };
  if (list.filter((item) => Enlistment.normalize(item.code) === code).length > 1 ||
      (list === extraRows && rows.some((item) => Enlistment.normalize(item.code) === code))) {
    return { text: "This class is listed twice. Remove one.", kind: "bad" };
  }
  if (!sections.length) return { text: catalog?.courses?.[code] ? "Pick a section in step 2." : "Refresh in step 2 to see its sections.", kind: "todo" };
  const first = sections[0];
  const hit = overlapFor(code, first);
  if (hit) return { text: "Overlaps " + hit + ". Pick another section in step 2.", kind: "bad" };
  const item = info(code, first);
  const times = timesOf(code, first);
  if (!item) return { text: first + (catalog?.courses?.[code] ? " is not in Course Finder." : " · refresh to check times"), kind: catalog?.courses?.[code] ? "bad" : "todo" };
  const seat = Seats.status(item);
  return {
    text: [first, item.teacher || "Teacher TBA", times ? times.map(meetingText).join(", ") : "times TBA",
      seat.known ? (seat.full ? "FULL" : seat.left + " seats left") : ""].filter(Boolean).join(" · ") +
      (sections.length > 1 ? " · backups: " + sections.slice(1).join(", ") : ""),
    kind: seat.known && seat.full ? "bad" : "ok"
  };
}

function renderList(list, element, noun) {
  element.replaceChildren();
  list.forEach((row, index) => {
    const wrap = make("div", "", "class-row");
    const line = make("div", "", "row");
    const swatch = make("span", "", "swatch");
    const code = make("input");
    code.type = "text";
    code.placeholder = "Course code, e.g. ACCBUS3";
    code.value = row.code;
    code.maxLength = 20;
    code.spellcheck = false;
    code.autocomplete = "off";
    code.setAttribute("aria-label", noun + " " + (index + 1) + " course code");
    const sections = make("input");
    sections.type = "text";
    sections.placeholder = "Sections, e.g. K31, K32";
    sections.value = row.sections;
    sections.maxLength = 120;
    sections.spellcheck = false;
    sections.autocomplete = "off";
    sections.setAttribute("aria-label", noun + " " + (index + 1) + " sections, first choice first");
    for (const [input, key] of [[code, "code"], [sections, "sections"]]) {
      input.addEventListener("input", () => {
        row[key] = input.value.toUpperCase();
        void save();
        renderDerived();
      });
    }
    const order = make("div", "", "order");
    const move = (delta) => {
      const next = index + delta;
      [list[index], list[next]] = [list[next], list[index]];
      void save();
      renderRows();
    };
    order.append(
      button("↑", "Move up (fills earlier)", () => move(-1), "outline", index === 0),
      button("↓", "Move down", () => move(1), "outline", index === list.length - 1),
      button("×", "Remove this class", () => {
        list.splice(index, 1);
        if (!list.length) list.push(emptyRow());
        void save();
        renderRows();
      })
    );
    line.append(swatch, code, sections, order);
    wrap.append(line, make("p", "", "row-info"));
    element.append(wrap);
  });
}

function renderRowInfo(list, element) {
  [...element.children].forEach((wrap, index) => {
    const row = list[index];
    if (!row) return;
    const { text, kind } = rowLine(list, row);
    const infoLine = wrap.querySelector(".row-info");
    infoLine.textContent = text;
    infoLine.className = "row-info " + kind;
    const code = Enlistment.normalize(row.code);
    wrap.querySelector(".swatch").style.background = codeOk(code) && sectionsOf(row).length ? colorOf(code) : "transparent";
  });
}

// ---------- step 2: section picker ----------

function sectionCard(entry, item) {
  const rank = entry.sections.indexOf(item.section);
  const seat = Seats.status(item);
  const hit = rank === 0 ? null : overlapFor(entry.code, item.section);
  const card = make("div", "", "section-card" + (rank === 0 ? " first" : rank > 0 ? " backup" : "") +
    (seat.known && seat.full ? " full" : "") + (hit ? " blocked" : ""));
  const top = make("div", "", "section-top");
  top.append(make("strong", item.section, "section-code"));
  top.append(make("span", seat.known ? (seat.full ? "Full" : seat.left + " left") : "Seats ?",
    "seat " + (!seat.known ? "unknown" : seat.full ? "full" : seat.left <= 5 ? "low" : "open")));
  card.append(top);
  const teacher = make("div", "", "teacher");
  teacher.append(make("span", "👤", "teacher-icon"), make("span", item.teacher || "Teacher TBA"));
  card.append(teacher);
  const times = make("ul", "", "times");
  const found = Enlistment.meetings(item.schedule);
  for (const line of found.length ? found.map(meetingText) : [item.schedule || "Schedule TBA"]) times.append(make("li", line));
  card.append(times);

  const actions = make("div", "", "card-actions");
  if (rank === 0) {
    actions.append(make("span", "✓ On calendar", "picked-label"),
      button("Remove", "Remove " + item.section, () => removeSection(entry, item.section), "outline"));
  } else if (hit) {
    actions.append(make("span", "Overlaps " + hit, "blocked-label"));
    if (rank > 0) actions.append(button("Remove", "Remove backup " + item.section, () => removeSection(entry, item.section), "outline"));
  } else if (rank > 0) {
    actions.append(make("span", "Backup #" + rank, "backup-label"),
      button("Use this", "Put " + item.section + " on your calendar", () => makeFirst(entry, item.section), "brown"),
      button("Remove", "Remove backup " + item.section, () => removeSection(entry, item.section), "outline"));
  } else {
    actions.append(button(entry.sections.length ? "+ Backup" : "+ Add", "Add " + item.section, () => addSection(entry, item.section), "brown"));
  }
  card.append(actions);
  return card;
}

function renderPicker() {
  const picker = $("picker");
  picker.replaceChildren();
  const list = entries();
  $("refresh").disabled = refreshing || !list.length;
  if (!list.length) {
    picker.append(make("p", "Type your course codes in step 1 first.", "hint"));
    return;
  }
  for (const entry of list) {
    const block = make("div", "", "course-block");
    const head = make("div", "", "course-head");
    const dot = make("span", "", "swatch");
    dot.style.background = entry.sections.length ? colorOf(entry.code) : "transparent";
    head.append(dot, make("h3", entry.code));
    if (entry.kind === "extra") head.append(make("span", "Extra", "tag"));
    block.append(head);
    const offered = catalog?.courses?.[entry.code];
    if (!offered) {
      block.append(make("p", catalog ? "Not loaded yet. Click Refresh again." : "Click Refresh to load sections.", "hint"));
      picker.append(block);
      continue;
    }
    const open = offered.filter((item) => !Seats.status(item).full).length;
    head.append(make("span", open + " of " + offered.length + " open", "count"));
    const shown = offered.filter((item) => $("show-full").checked || !Seats.status(item).full || entry.sections.includes(item.section));
    const grid = make("div", "", "section-grid");
    for (const item of shown) grid.append(sectionCard(entry, item));
    if (!shown.length) grid.append(make("p", "Every section is full. Turn on Show full sections to see them.", "hint"));
    block.append(grid);
    picker.append(block);
  }
}

// ---------- step 3: calendar ----------

function renderCalendar() {
  const picks = entries().filter((entry) => entry.sections[0])
    .map((entry) => ({ code: entry.code, section: entry.sections[0], extra: entry.kind === "extra" }));
  drawCalendar($("calendar"), picks, {
    empty: "Your classes will appear here once you pick sections.",
    missing: "Click Refresh in step 2.",
    color: colorOf
  });
}

// Draws a week grid for picks = [{ code, section, extra }] using loaded Course Finder times.
function drawCalendar(box, picks, { empty, missing: missingHint, color }) {
  box.replaceChildren();
  const blocks = [];
  const missing = [];
  const noMeetings = [];
  for (const pick of picks) {
    const times = timesOf(pick.code, pick.section);
    const item = info(pick.code, pick.section);
    if (!times) {
      (item ? noMeetings : missing).push(pick.code + " " + pick.section);
      continue;
    }
    for (const m of times) blocks.push({ ...m, code: pick.code, section: pick.section, teacher: item?.teacher ?? "", extra: Boolean(pick.extra) });
  }
  if (missing.length) box.append(make("p", "No times yet for " + missing.join(", ") + ". " + missingHint, "hint calendar-note"));
  if (noMeetings.length) box.append(make("p", "No class meetings listed for " + noMeetings.join(", ") + ".", "hint calendar-note"));
  if (!blocks.length) {
    box.append(make("p", empty, "empty-calendar"));
    return;
  }
  const colorOf = color;
  const start = Math.min(7 * 60, Math.floor(Math.min(...blocks.map((b) => b.start)) / 60) * 60);
  const end = Math.max(18 * 60, Math.ceil(Math.max(...blocks.map((b) => b.end)) / 60) * 60);
  const dayCount = Math.max(6, ...blocks.map((b) => b.day + 1));
  const grid = make("div", "", "calendar");
  grid.style.setProperty("--days", dayCount);
  grid.style.setProperty("--hours", (end - start) / 60);

  const ruler = make("div", "", "cal-ruler");
  ruler.append(make("div", "", "cal-day-title"));
  const ticks = make("div", "", "cal-body");
  for (let t = start; t < end; t += 60) {
    const tick = make("span", clock(t).replace(":00", ""), "cal-tick");
    tick.style.setProperty("--at", (t - start) / 60);
    ticks.append(tick);
  }
  ruler.append(ticks);
  grid.append(ruler);

  for (let day = 0; day < dayCount; day++) {
    const column = make("div", "", "cal-day");
    column.append(make("div", Enlistment.days[day].slice(0, 3), "cal-day-title"));
    const body = make("div", "", "cal-body");
    const today = blocks.filter((item) => item.day === day);
    for (const b of today) {
      // Only possible when sections were typed by hand; shown side by side in red.
      const clashing = today.filter((o) => o.start < b.end && b.start < o.end);
      const card = make("div", "", "cal-class" + (b.extra ? " extra" : "") + (clashing.length > 1 ? " clash" : ""));
      if (clashing.length > 1) {
        card.style.setProperty("--lane", clashing.indexOf(b));
        card.style.setProperty("--lanes", clashing.length);
      }
      card.style.setProperty("--at", (b.start - start) / 60);
      card.style.setProperty("--len", (b.end - b.start) / 60);
      card.style.setProperty("--color", colorOf(b.code));
      card.title = b.code + " " + b.section + "\n" + range(b.start, b.end) + (b.location ? "\n" + b.location : "") + (b.teacher ? "\n" + b.teacher : "");
      card.append(make("strong", b.code + " " + b.section), make("span", range(b.start, b.end)));
      if (b.location) card.append(make("span", b.location));
      if (b.teacher) card.append(make("span", b.teacher, "cal-teacher"));
      body.append(card);
    }
    column.append(body);
    grid.append(column);
  }
  box.append(grid);
}

// ---------- fill + chips ----------

function overlaps() {
  const plan = entries().filter((entry) => entry.sections[0]).map((entry) => ({ code: entry.code, sections: entry.sections }));
  return Enlistment.firstChoiceClashes(plan, catalog);
}

function renderChips() {
  const count = rows.filter((row) => codeOk(Enlistment.normalize(row.code))).length;
  $("chip-courses").querySelector("b").textContent = count + (count === 1 ? " class" : " classes");
  $("chip-courses").classList.toggle("on", count > 0);
  const clashes = overlaps();
  $("chip-overlap").querySelector("b").textContent = clashes.length ? clashes.length + " overlap" + (clashes.length === 1 ? "" : "s") : "No overlaps";
  $("chip-overlap").classList.toggle("bad", clashes.length > 0);
  $("chip-overlap").classList.toggle("on", !clashes.length);
  if (catalog?.checkedAt) {
    const time = new Intl.DateTimeFormat("en-PH", { timeStyle: "short", timeZone: "Asia/Manila" });
    $("chip-refresh").querySelector("b").textContent = "Refreshed " + time.format(catalog.checkedAt);
    $("chip-refresh").classList.add("on");
  }
  $("fill").disabled = busy;
  $("extra-fill").disabled = busy;
}

function renderStatus(status, kind = lastFill) {
  if (!status) return;
  const [text, list, clear] = kind === "extra" ? [$("extra-status"), $("extra-results"), $("extra-clear")] : [$("status"), $("results"), $("clear")];
  const when = status.at ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" }).format(status.at) : "";
  text.textContent = status.text + (when && status.results?.length ? " (" + when + ")" : "");
  clear.hidden = !status.results?.length;
  list.replaceChildren();
  const results = status.results ?? [];
  // Saves your edits (section typed in, Got it / Not yet) and redraws.
  const update = (next) => {
    const saved = { ...status, results: next };
    renderStatus(next.length ? saved : { text: kind === "extra" ? "" : "Ready.", results: [] }, kind);
    void (next.length ? chrome.storage.local.set({ status: saved }) : chrome.storage.local.remove("status")).catch(() => {});
  };
  const gotCount = results.filter((result) => gotIt(result)).length;
  if (results.length) text.textContent += " · You got " + gotCount + " of " + results.length + ".";

  results.forEach((result, index) => {
    const got = gotIt(result);
    const item = make("li", "", got ? "ok" : "warn");
    const change = (patch) => update(results.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));

    const code = make("strong", result.code, "result-code");

    const section = make("input");
    section.type = "text";
    section.className = "result-section";
    section.placeholder = "Section";
    section.value = result.section ?? "";
    section.maxLength = 12;
    section.spellcheck = false;
    section.autocomplete = "off";
    section.setAttribute("aria-label", "Section you got for " + result.code);
    section.addEventListener("input", () => { section.value = section.value.toUpperCase(); });
    section.addEventListener("change", () => change({ section: Enlistment.normalize(section.value) }));
    section.addEventListener("keydown", (event) => { if (event.key === "Enter") section.blur(); });

    const toggle = make("div", "", "got-toggle");
    toggle.setAttribute("role", "group");
    toggle.setAttribute("aria-label", "Did you get " + result.code + "?");
    const yes = button("✓ Got it", "I got " + result.code, () => change({ got: true }), "got-yes" + (got ? " active" : ""));
    const no = button("✗ Not yet", "I don’t have " + result.code + " yet", () => change({ got: false }), "got-no" + (got ? "" : " active"));
    yes.setAttribute("aria-pressed", String(got));
    no.setAttribute("aria-pressed", String(!got));
    toggle.append(yes, no);

    // The portal's original message, shown only while you still need the class.
    const reason = make("span", got ? "" : fillMessage(result), "result-reason");

    const remove = button("×", "Remove " + result.code + " from this list",
      () => update(results.filter((_, i) => i !== index)), "remove-result");
    item.append(code, section, toggle, reason, remove);
    list.append(item);
  });
  if (kind === "main") {
    lastMainStatus = status;
    renderGotSchedule(results);
  }
}

// ---------- my schedule (classes you got) ----------

let lastMainStatus = null;
let gettingSchedule = false;

const gotPicks = (results) => results
  .filter((result) => gotIt(result) && codeOk(Enlistment.normalize(result.code)) && codeOk(Enlistment.normalize(result.section)))
  .map((result) => ({ code: Enlistment.normalize(result.code), section: Enlistment.normalize(result.section) }));

function renderGotSchedule(results) {
  const picks = gotPicks(results);
  $("got-schedule").hidden = !results.length;
  $("got-get").disabled = gettingSchedule || !picks.length;
  const gotColor = (code) => colors[Math.max(0, picks.findIndex((pick) => pick.code === code)) % colors.length];
  drawCalendar($("got-calendar"), picks, {
    empty: picks.length ? "Click Get my schedule to load the times for these classes." : "Mark classes as Got it and type their sections first.",
    missing: "Click Get my schedule.",
    color: gotColor
  });
  // Plain list under the calendar: section, teacher, times, room.
  const list = $("got-list");
  list.replaceChildren();
  for (const pick of picks) {
    const item = info(pick.code, pick.section);
    if (!item) continue;
    const times = timesOf(pick.code, pick.section);
    const line = make("li");
    const dot = make("span", "", "swatch");
    dot.style.background = gotColor(pick.code);
    line.append(dot, make("strong", pick.code + " " + pick.section),
      make("span", [item.teacher || "Teacher TBA", times ? times.map(meetingText).join(", ") : "No class meetings listed"].join(" · ")));
    list.append(line);
  }
}

async function getMySchedule() {
  const picks = gotPicks(lastMainStatus?.results ?? []);
  if (gettingSchedule || !picks.length) return;
  gettingSchedule = true;
  $("got-get").classList.add("working");
  $("got-get").disabled = true;
  $("got-note").textContent = "Reading Course Finder… Chrome switches to its tab for a moment. Don’t click anything.";
  try {
    const reply = await chrome.runtime.sendMessage({ type: "finder-schedule", codes: [...new Set(picks.map((pick) => pick.code))].slice(0, 25) });
    if (!reply?.ok) throw Error(reply?.error || "Could not reach Course Finder.");
    const sameTerm = catalog && catalog.campus === reply.data.campus && catalog.session === reply.data.session;
    catalog = { ...reply.data, courses: { ...(sameTerm ? catalog.courses : {}), ...reply.data.courses } };
    await chrome.storage.local.set({ availableSections: catalog });
    const notFound = picks.filter((pick) => catalog.courses[pick.code] && !info(pick.code, pick.section)).map((pick) => pick.code + " " + pick.section);
    $("got-note").textContent = [catalog.campus, catalog.session].filter(Boolean).join(" · ") + " · schedule loaded." +
      (reply.data.missing.length ? " Couldn’t find " + reply.data.missing.join(", ") + " in Course Finder." : "") +
      (notFound.length ? " Section not found: " + notFound.join(", ") + ". Check the section you typed." : "");
  } catch (error) {
    $("got-note").textContent = error.message;
  } finally {
    gettingSchedule = false;
    $("got-get").classList.remove("working");
    renderDerived();
    if (lastMainStatus) renderStatus(lastMainStatus, "main");
  }
}

// Did you get this class? Your own choice wins; otherwise what the fill reported.
function gotIt(result) {
  return typeof result.got === "boolean" ? result.got : /^(Selected|Kept)/.test(result.status ?? "");
}

function fillMessage(result) {
  if (typeof result.got === "boolean" || !result.status || /^(Selected|Kept)/.test(result.status)) return "";
  return result.status;
}

async function fill(kind) {
  lastFill = kind;
  if (kind === "extra") $("extra").open = true;
  busy = true;
  renderChips();
  $(kind === "extra" ? "extra-fill" : "fill").classList.add("working");
  renderStatus({ text: "Checking the Enlistment page…" }, kind);
  try {
    const reply = await chrome.runtime.sendMessage({ type: "fill-now", kind, rows: kind === "extra" ? extraRows : rows });
    if (!reply?.ok) throw new Error(reply?.error || "The extension did not respond.");
  } catch (error) {
    renderStatus({ text: error.message }, kind);
  } finally {
    busy = false;
    $("fill").classList.remove("working");
    $("extra-fill").classList.remove("working");
    renderChips();
  }
}

async function refresh() {
  const codes = entries().map((entry) => entry.code);
  if (refreshing || !codes.length) return;
  refreshing = true;
  $("refresh").classList.add("working");
  renderPicker();
  note("Reading Course Finder… Chrome switches to its tab for a moment. Don’t click anything.");
  try {
    const reply = await chrome.runtime.sendMessage({ type: "finder-schedule", codes: codes.slice(0, 25) });
    if (!reply?.ok) throw Error(reply?.error || "Could not reach Course Finder.");
    const sameTerm = catalog && catalog.campus === reply.data.campus && catalog.session === reply.data.session;
    catalog = { ...reply.data, courses: { ...(sameTerm ? catalog.courses : {}), ...reply.data.courses } };
    await chrome.storage.local.set({ availableSections: catalog });
    note([catalog.campus, catalog.session].filter(Boolean).join(" · ") + " · updated." +
      (reply.data.missing.length ? " Couldn’t find " + reply.data.missing.join(", ") + " in Course Finder." : "") +
      (codes.length > 25 ? " Only the first 25 classes were refreshed." : ""));
  } catch (error) {
    note(error.message);
  } finally {
    refreshing = false;
    $("refresh").classList.remove("working");
    renderDerived();
  }
}

// ---------- render ----------

function renderDerived() {
  renderRowInfo(rows, $("rows"));
  renderRowInfo(extraRows, $("extra-rows"));
  renderPicker();
  renderCalendar();
  if (lastMainStatus?.results?.length) renderGotSchedule(lastMainStatus.results);
  renderChips();
}

function renderRows() {
  renderList(rows, $("rows"), "Class");
  renderList(extraRows, $("extra-rows"), "Extra class");
  renderDerived();
}

async function init() {
  const { settings, status, availableSections } = await chrome.storage.local.get(["settings", "status", "availableSections"]);
  if (settings?.rows?.length) rows = settings.rows.map(({ code, sections }) => ({ code: code ?? "", sections: sections ?? "" }));
  if (settings?.extraRows?.length) extraRows = settings.extraRows.map(({ code, sections }) => ({ code: code ?? "", sections: sections ?? "" }));
  if (availableSections?.courses) catalog = availableSections;
  if (extraRows.some((row) => row.code.trim())) $("extra").open = true;
  renderRows();
  renderStatus(status, "main");
}

$("add").addEventListener("click", () => {
  rows.push(emptyRow());
  renderRows();
  $("rows").lastElementChild.querySelector("input").focus();
});
$("extra-add").addEventListener("click", () => {
  extraRows.push(emptyRow());
  renderRows();
  $("extra-rows").lastElementChild.querySelector("input").focus();
});
// Clear removes the saved fill report (it is only a report; nothing in Archer’s Hub changes).
function clearResults(kind) {
  renderStatus({ text: kind === "extra" ? "" : "Ready.", results: [] }, kind);
  void chrome.storage.local.remove("status").catch(() => {});
}
$("clear").addEventListener("click", () => clearResults("main"));
$("got-get").addEventListener("click", () => void getMySchedule());
$("extra-clear").addEventListener("click", () => clearResults("extra"));
$("fill").addEventListener("click", () => void fill("main"));
$("extra-fill").addEventListener("click", () => void fill("extra"));
$("refresh").addEventListener("click", () => void refresh());
$("show-full").addEventListener("change", renderPicker);
$("open").addEventListener("click", () => void chrome.runtime.sendMessage({ type: "open-portal" }));
$("finder-open").addEventListener("click", async () => {
  const reply = await chrome.runtime.sendMessage({ type: "finder-open" }).catch(() => null);
  note(reply?.ok ? "In Course Finder, choose your campus and term. Then come back and click Refresh." : reply?.error || "Could not open Course Finder.");
});
chrome.storage.onChanged.addListener((changes, area) => {
  // Don't redraw under you while you're typing a section in the results.
  const typing = document.activeElement?.classList.contains("result-section");
  if (area === "local" && changes.status && !typing) renderStatus(changes.status.newValue);
});

init().catch(() => renderStatus({ text: "Open this page from the Mos' Bacon Enlistment icon in Chrome." }, "main"));
