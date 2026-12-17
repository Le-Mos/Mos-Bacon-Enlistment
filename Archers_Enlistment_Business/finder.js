"use strict";

globalThis.CourseFinder = (() => {
  const url = "https://archershub.dlsu.edu.ph/CourseFinder/index/53";
  const clean = (text) => String(text ?? "").trim().replace(/\s+/g, " ");
  const key = (text) => clean(text).toUpperCase().replace(/\s*\*\s*/g, "").replace(/:$/, "");
  const codePattern = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

  function isFinder(address) {
    try {
      const parsed = new URL(address);
      return parsed.origin === new URL(url).origin && /^\/CourseFinder\/index\/53\/?$/i.test(parsed.pathname);
    } catch {
      return false;
    }
  }

  function courseName(text) {
    const match = clean(text).match(/^([A-Z0-9]+(?:-[A-Z0-9]+)*)\s+[-–—]\s+(.+)$/i);
    return match ? { code: match[1].toUpperCase(), name: match[2] } : null;
  }

  function searchCourses(courses, text) {
    const terms = key(text).split(" ").filter(Boolean);
    return courses.filter((course) => terms.every((term) => key(course.code + " " + course.name).includes(term)));
  }

  function addSection(rows, code, section) {
    if (!codePattern.test(code) || !codePattern.test(section)) throw Error("Choose a valid course and section.");
    const existing = rows.find((row) => key(row.code) === code);
    const row = existing ?? rows.find((item) => !clean(item.code) && !clean(item.sections));
    if (!row) {
      rows.push({ code, sections: section });
      return true;
    }
    const sections = clean(row.sections).toUpperCase().split(/[,>\s]+/).filter(Boolean);
    if (sections.includes(section)) return false;
    row.code = code;
    row.sections = [...sections, section].join(", ");
    return true;
  }

  function matchingControl(doc, field) {
    const native = [...doc.querySelectorAll("select")];
    const names = {
      course: /^(COURSE|COURSECODE|COURSENAME|COURSEID|SUBJECT|SUBJECTCODE|SUBJECTNAME|SUBJECTID)$/,
      campus: /^(CAMPUS|CAMPUSNAME|CAMPUSID|COLLEGEID)$/,
      session: /^(ACADEMICSESSION|ACADEMICSESSIONNAME|ACADEMICSESSIONID|ACADEMICYEAR|ACADSESSION|SESSION|SESSIONID|ACADEMICTERM|TERMID)$/
    }[field];
    const named = native.filter((select) => [
      ...[...(select.labels ?? [])].map((label) => label.textContent),
      select.getAttribute("aria-label"), select.id, select.name,
      select.parentElement?.querySelector("label")?.textContent,
      ...[...(select.parentElement?.children ?? [])]
        .filter((child) => child !== select && (child.matches("label, span, p")))
        .map((child) => child.textContent)
    ].some((value) => names.test(key(value).replace(/^(DDL|DRP|CMB|SELECT)[_\s-]*/, "").replace(/[^A-Z0-9]/g, ""))));
    if (named.length === 1) return named[0];
    if (field === "course") {
      const withCourses = native.filter((select) => [...select.options].some((option) => courseName(option.textContent)));
      if (withCourses.length === 1) return withCourses[0];
    }
    if (field === "session") {
      const withTerms = native.filter((select) => [...select.options].some((option) => /\bTERM\s+[1-3]\b/i.test(option.textContent)));
      if (withTerms.length === 1) return withTerms[0];
    }
    if (field === "campus") {
      const withCampuses = native.filter((select) => [...select.options].some((option) => /^MANILA(?: CAMPUS)?$/i.test(clean(option.textContent))));
      if (withCampuses.length === 1) return withCampuses[0];
    }
    return null;
  }

  function selectedLabel(doc, field) {
    const select = matchingControl(doc, field);
    const current = select?.selectedOptions[0];
    if (current?.value && !/^(?:(?:PLEASE\s+)?(?:SELECT|CHOOSE)\b|--)/i.test(clean(current.textContent))) {
      return clean(current.textContent);
    }
    const controls = [...doc.querySelectorAll('[role="combobox"], .select2-selection__rendered')];
    const text = controls.map((element) => clean(element.getAttribute("title") || element.textContent));
    const expected = {
      campus: (value) => /^(MANILA|LAGUNA|STC)(?: CAMPUS)?$/i.test(value),
      session: (value) => /\bTERM\s+[1-3]\b/i.test(value),
      course: (value) => Boolean(courseName(value))
    }[field];
    const matches = [...new Set(text.filter(expected))];
    return matches.length === 1 ? matches[0] : "";
  }

  function displayedCells(row) {
    return [...(row?.cells ?? [])].filter((cell) => !cell.hidden && getComputedStyle(cell).display !== "none");
  }

  function sectionHeaders(table) {
    const heading = table.tHead?.rows[table.tHead.rows.length - 1] ??
      [...table.rows].find((row) => row.querySelector("th"));
    const headers = displayedCells(heading).map((cell) => key(cell.textContent));
    const sectionColumn = headers.findIndex((label) => label === "SECTION" || label === "SECTION CODE");
    const getColumn = (...names) => headers.findIndex((header) => names.includes(header));
    if (sectionColumn < 0 || getColumn("SCHEDULE", "SCHEDULES", "CLASS SCHEDULE", "ENROLL CAP") < 0) return null;
    return { heading, headers, sectionColumn, getColumn };
  }

  function rows(doc) {
    const results = new Map();
    const visible = (el) => Boolean(el.getClientRects().length) && getComputedStyle(el).visibility === "visible";
    for (const table of doc.querySelectorAll("table")) {
      if (!visible(table)) continue;
      const columns = sectionHeaders(table);
      if (!columns) continue;
      const { heading, headers, sectionColumn, getColumn } = columns;
      for (const row of table.rows) {
        if (row === heading || !visible(row)) continue;
        const cells = displayedCells(row);
        if (cells.length !== headers.length) continue;
        const read = (index) => clean(cells[index]?.innerText ?? cells[index]?.textContent);
        const section = key(read(sectionColumn));
        if (!codePattern.test(section)) continue;
        const item = {
          section,
          schedule: read(getColumn("SCHEDULE", "SCHEDULES", "CLASS SCHEDULE")),
          teacher: read(getColumn("TEACHER", "FACULTY", "INSTRUCTOR")),
          cap: read(getColumn("ENROLL CAP", "ENROLLMENT CAP", "CAPACITY")),
          enrolled: read(getColumn("ENROLLED", "ENROLLMENT COUNT"))
        };
        const current = results.get(section);
        if (current && item.schedule && current.schedule !== item.schedule) {
          current.schedule = [current.schedule, item.schedule].filter(Boolean).join(" · ");
        }
        if (!current) results.set(section, item);
      }
    }
    return [...results.values()];
  }

  function catalog(doc) {
    const options = matchingControl(doc, "course")?.options ?? [];
    const courses = new Map();
    for (const option of options) {
      const entry = courseName(option.textContent);
      if (option.value && !option.disabled && entry) courses.set(entry.code, entry);
    }
    const current = courseName(selectedLabel(doc, "course"));
    if (current && !courses.has(current.code)) courses.set(current.code, current);
    return {
      campus: selectedLabel(doc, "campus"),
      session: selectedLabel(doc, "session"),
      courses: [...courses.values()].sort((a, b) => a.code.localeCompare(b.code)),
      current,
      sections: current ? rows(doc) : []
    };
  }

  function courseCombo(doc) {
    const field = matchingControl(doc, "course");
    const sibling = field?.nextElementSibling;
    const fromSelect = sibling?.querySelector('[role="combobox"]') ??
      field?.parentElement?.querySelector('.select2-selection[role="combobox"]');
    if (fromSelect) return fromSelect;
    const combos = [...doc.querySelectorAll('[role="combobox"]')].filter((control) => {
      const container = control.closest(".form-group, .col-md-4, .col-lg-4, .col-sm-4") ?? control.parentElement?.parentElement;
      return [...(container?.querySelectorAll("label") ?? [])].some((label) => key(label.textContent) === "COURSE");
    });
    return combos.length === 1 ? combos[0] : null;
  }

  function mouse(element, type) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(event, "which", { value: 1 });
    element.dispatchEvent(event);
  }

  function openSearch(doc) {
    const combo = courseCombo(doc);
    if (!combo || combo.getAttribute("aria-disabled") === "true") {
      throw Error("Use the Course menu in the portal, then sync the selected class here.");
    }
    if (combo.getAttribute("aria-expanded") !== "true") {
      mouse(combo, "mousedown");
      if (combo.getAttribute("aria-expanded") !== "true") combo.click();
    }
    const dropdown = [...doc.querySelectorAll(".select2-container--open .select2-dropdown")];
    const resultId = combo.getAttribute("aria-controls") || combo.getAttribute("aria-owns");
    const results = (resultId ? doc.getElementById(resultId) : null) ??
      (dropdown.length === 1 ? dropdown[0].querySelector(".select2-results__options") : null);
    const input = (results?.closest(".select2-dropdown") ?? (dropdown.length === 1 ? dropdown[0] : null))
      ?.querySelector("input.select2-search__field, input[role=searchbox]");
    if (!input || !results) throw Error("The Course Finder search menu could not be opened. Open it in the portal and sync your selected course.");
    return { input, results };
  }

  function matchedOptions(results, query) {
    return [...results.querySelectorAll('[role="option"], [role="treeitem"], .select2-results__option[aria-selected], .select2-results__option--selectable')]
      .filter((element) => element.getAttribute("aria-disabled") !== "true")
      .map((element) => ({ element, course: courseName(element.textContent) }))
      .filter(({ course }) => course && searchCourses([course], query).length);
  }

  function queryMenu(doc, query) {
    const { input, results } = openSearch(doc);
    if (input.value === query) {
      const existing = matchedOptions(results, query);
      if (existing.length) return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      let calm;
      const observer = new MutationObserver(() => {
        clearTimeout(calm);
        calm = setTimeout(() => {
          const matches = matchedOptions(results, query);
          if (matches.length || /NO RESULTS FOUND|NO MATCHES FOUND/i.test(results.textContent)) finish(matches);
        }, 120);
      });
      const timer = setTimeout(() => finish([], true), 5000);
      function finish(matches, expired = false) {
        observer.disconnect();
        clearTimeout(timer);
        clearTimeout(calm);
        if (expired) reject(Error("Course Finder did not return search results. Check its tab and try again."));
        else resolve(matches);
      }
      observer.observe(results, { childList: true, subtree: true, characterData: true });
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function searchPortal(doc, query) {
    const state = catalog(doc);
    if (!state.campus || !state.session) throw Error("Choose a campus and academic session in Course Finder first.");
    const term = clean(query).slice(0, 80);
    if (term.length < 2) return [];
    if (state.courses.length > 1) return searchCourses(state.courses, term);
    const results = await queryMenu(doc, term);
    const after = catalog(doc);
    if (state.campus !== after.campus || state.session !== after.session) throw Error("The campus or term changed. Sync again.");
    const courses = new Map(results.map(({ course }) => [course.code, course]));
    return [...courses.values()];
  }

  async function chooseCourse(doc, code, preferNative = false) {
    const before = catalog(doc);
    if (!before.campus || !before.session) throw Error("Choose a campus and academic session in Course Finder first.");
    if (before.current?.code === code && before.sections.length) return before;
    const select = matchingControl(doc, "course");
    const options = [...(select?.options ?? [])].filter((option) => !option.disabled && option.value &&
      courseName(option.textContent)?.code === code);
    let apply;
    if (select && !select.disabled && options.length === 1 && (preferNative || !courseCombo(doc))) {
      apply = () => {
        select.selectedIndex = options[0].index;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      };
    } else {
      const openItems = openSearch(doc);
      const openMatches = matchedOptions(openItems.results, code).filter(({ course }) => course.code === code);
      const matches = openMatches.length ? openMatches : (await queryMenu(doc, code)).filter(({ course }) => course.code === code);
      if (matches.length !== 1) throw Error("Course Finder could not uniquely match that code. Choose it in the portal and sync again.");
      apply = () => {
        const element = matches[0].element;
        mouse(element, "mouseup");
        if (element.isConnected && catalog(doc).current?.code !== code) element.click();
      };
    }

    return new Promise((resolve, reject) => {
      const previousSections = JSON.stringify(before.sections);
      const isSectionTable = (table) => table && sectionHeaders(table);
      const tableChange = (node) => node.nodeType === 1 &&
        (node.matches("table") ? isSectionTable(node) : [...node.querySelectorAll("table")].some(isSectionTable));
      let touched = false;
      let settle;
      const observer = new MutationObserver((records) => {
        touched ||= records.some((record) => {
          const target = record.target.parentElement?.closest("table") ?? record.target.closest?.("table");
          return isSectionTable(target) ||
            [...record.addedNodes, ...record.removedNodes].some(tableChange);
        });
        if (!touched) return;
        clearTimeout(settle);
        settle = setTimeout(() => finish(false), 200);
      });
      const timeout = setTimeout(() => finish(true), 5000);
      function finish(expired) {
        const after = catalog(doc);
        const stableSelection = after.current?.code === code && after.campus === before.campus && after.session === before.session;
        const verified = stableSelection && after.sections.length > 0 &&
          (JSON.stringify(after.sections) !== previousSections || (touched && !expired));
        if (!expired && (!stableSelection || !after.sections.length)) return;
        observer.disconnect();
        clearTimeout(settle);
        clearTimeout(timeout);
        if (!stableSelection) {
          reject(Error("The Course Finder selection changed. Sync the list and try again."));
          return;
        }
        resolve(verified ? after : { ...after, sections: [], previousSections });
      }
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      apply();
    });
  }

  return { url, isFinder, courseName, searchCourses, addSection, catalog, searchPortal, chooseCourse };
})();
