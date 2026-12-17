"use strict";

globalThis.PortalForm = (() => {
  const { normalize } = Enlistment;
  const knownDialog = '[role="alertdialog"], .swal2-popup, .sweet-alert, .modal.show, .modal.in';
  const label = (element) => normalize(element.innerText ?? element.textContent);
  const visible = (element) => Boolean(element?.getClientRects().length) &&
    getComputedStyle(element).visibility === "visible";
  const enabled = (element) => element && !element.matches(':disabled, [aria-disabled="true"]');
  const clickTarget = (checkbox) => visible(checkbox) ? checkbox : [...checkbox.labels].find(visible);
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function courseRows(doc) {
    const result = [];
    for (const table of doc.querySelectorAll("table")) {
      if (!visible(table)) continue;
      const header = table.tHead?.rows[table.tHead.rows.length - 1] ??
        [...table.rows].find((row) => row.querySelector("th"));
      if (!header || [...header.cells].some((cell) => cell.colSpan !== 1)) continue;
      const headers = [...header.cells].map(label);
      const codeIndex = headers.indexOf("COURSE CODE");
      const sectionIndex = headers.findIndex((name) => /^(SECTION|SECTION & TIME|SECTION AND TIME)$/.test(name));
      if (codeIndex < 0 || sectionIndex < 0) continue;

      for (const row of table.rows) {
        if (row === header || !visible(row) || row.cells.length !== headers.length) continue;
        const code = label(row.cells[codeIndex]);
        const checks = row.querySelectorAll('input[type="checkbox"]');
        const sectionCell = row.cells[sectionIndex];
        const selects = sectionCell.querySelectorAll("select");
        if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(code) || checks.length !== 1 || selects.length !== 1) continue;
        const select = selects[0];
        const widget = sectionCell.querySelector(".select2-selection, [role=combobox]");
        if (!visible(select) && !visible(widget)) continue;
        result.push({ code, row, checkbox: checks[0], select });
      }
    }
    return result;
  }

  function pageState(doc) {
    if (/ENLISTMENT ACTIVITY IS CURRENTLY NOT AVAILABLE/.test(label(doc.body))) return "closed";
    if ([...doc.querySelectorAll(knownDialog)].some(visible)) return "dialog";
    if (courseRows(doc).length) return "courses";
    const controls = [...doc.querySelectorAll('button, input[type="submit"], input[type="button"], a.btn')]
      .filter(visible)
      .map((button) => label(button) || normalize(button.value));
    if (controls.includes("FINAL SUBMIT")) return "review";
    if (controls.includes("SAVE & NEXT") || controls.includes("SAVE AND NEXT")) return "details";
    return "unknown";
  }

  function sectionCode(option) {
    const text = normalize(option.textContent);
    if (/^(PLEASE |CHOOSE |SELECT |--)/.test(text)) return undefined;
    return text.match(/^([A-Z0-9]+(?:-[A-Z0-9]+)*)(?=$|[\s(:–—])/u)?.[1];
  }

  function available(option) {
    return Boolean(option.value) && !option.disabled && !option.closest("optgroup")?.disabled &&
      !/\b(FULL|CLOSED|UNAVAILABLE|NO (?:AVAILABLE )?SLOTS)\b/.test(label(option)) &&
      !/\b(?:AVAIL\.?\s*SLOTS|AVAILABLE\s+SLOTS|SLOTS\s+AVAILABLE)\s*:?\s*0\b/.test(label(option));
  }

  function preferredOption(select, sections) {
    for (const section of sections) {
      const options = [...select.options].filter((option) => sectionCode(option) === section && available(option));
      if (options.length === 1) return { section, option: options[0] };
      if (options.length > 1) return null;
    }
    return null;
  }

  // Plain-English reason why none of the listed sections could be picked.
  function whyNoMatch(select, sections) {
    const listed = [...(select?.options ?? [])].filter((option) => sections.includes(sectionCode(option)));
    if (!listed.length) return "Section " + sections.join(", ") + " is not offered in the portal. Pick another section.";
    if (listed.every((option) => !available(option))) return "All your sections are full or closed. Pick another section in the portal.";
    return "Could not pick " + sections.join(", ") + ". Pick the section in the portal.";
  }

  function uniqueRow(doc, code) {
    const rows = courseRows(doc).filter((row) => row.code === code);
    return rows.length === 1 ? rows[0] : null;
  }

  function selectedCourses(doc) {
    return courseRows(doc).filter((entry) => entry.checkbox.checked).map((entry) => entry.code);
  }

  async function readySelection(doc, code, sections) {
    const end = Date.now() + 2300;
    do {
      if (pageState(doc) === "dialog") return null;
      const entry = uniqueRow(doc, code);
      if (entry && enabled(entry.select) && entry.select.options.length > 1) {
        const choice = preferredOption(entry.select, sections);
        return choice ? { entry, choice } : { entry, reason: whyNoMatch(entry.select, sections) };
      }
      await wait(100);
    } while (Date.now() < end);
    return null;
  }

  // plan: [{ code, sections, times: { SECTION: meetings } }]
  // reserved: meetings already taken (e.g. your main classes when filling extras).
  async function fill(doc, plan, reserved = []) {
    if (pageState(doc) !== "courses") return { state: pageState(doc), results: [] };
    const results = [];
    const taken = [...reserved];
    let stopped = false;
    for (const { code, sections: listed, times = {} } of plan) {
      if (pageState(doc) !== "courses") {
        stopped = true;
        break;
      }
      const row = uniqueRow(doc, code);
      if (!row || !enabled(row.checkbox)) {
        results.push({ code, status: "Not on your Course Selection page (not offered to you, already taken, or a prerequisite is missing)." });
        continue;
      }
      if (row.checkbox.checked && row.select.value && sectionCode(row.select.selectedOptions[0] ?? { textContent: "" })) {
        const current = sectionCode(row.select.selectedOptions[0]);
        if (current && available(row.select.selectedOptions[0])) {
          if (times[current]) taken.push(...times[current]);
          results.push({ code, section: current, status: "Kept existing selection" });
          continue;
        }
      }
      // Never pick a section that overlaps a class already picked in this fill.
      const sections = listed.filter((section) => !times[section] || !Enlistment.clash(times[section], taken));
      if (!sections.length) {
        results.push({ code, status: "Skipped: every section you listed overlaps a class already picked." });
        continue;
      }

      const initialSelections = new Set(selectedCourses(doc));
      if (!row.checkbox.checked) {
        const target = clickTarget(row.checkbox);
        if (!target) {
          results.push({ code, status: "Select this course on Archer’s Hub first" });
          continue;
        }
        target.click();
      }
      const selection = await readySelection(doc, code, sections);
      if (!selection?.choice || !selection.entry.checkbox.checked) {
        const extra = selectedCourses(doc).some((item) => item !== code && !initialSelections.has(item));
        const current = uniqueRow(doc, code);
        if (pageState(doc) === "courses" && !extra && !initialSelections.has(code) &&
          current?.checkbox.checked && enabled(current.checkbox)) clickTarget(current.checkbox)?.click();
        const skipped = listed.length - sections.length;
        results.push({ code, status: (selection?.reason ?? "Could not pick a section. Pick it in the portal.") +
          (skipped ? " (" + skipped + " overlapping section" + (skipped === 1 ? "" : "s") + " skipped)" : "") });
        if (extra || pageState(doc) !== "courses") {
          stopped = true;
          break;
        }
        continue;
      }

      const { entry, choice } = selection;
      entry.select.selectedIndex = choice.option.index;
      entry.select.dispatchEvent(new Event("input", { bubbles: true }));
      entry.select.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(350);

      const updated = uniqueRow(doc, code);
      if (pageState(doc) !== "courses" || !updated?.checkbox.checked ||
          sectionCode(updated.select.selectedOptions[0] ?? { textContent: "" }) !== choice.section) {
        results.push({ code, section: choice.section, status: "Portal needs review" });
        stopped = true;
        break;
      }
      if (times[choice.section]) taken.push(...times[choice.section]);
      results.push({ code, section: choice.section, status: "Selected" });
    }
    return { state: stopped ? "review-required" : "filled", results };
  }

  return { pageState, fill, preferredOption };
})();
