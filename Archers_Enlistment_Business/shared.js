"use strict";

globalThis.Enlistment = (() => {
  const portalUrl = "https://archershub.dlsu.edu.ph/Enlistment_V2/Index/2";
  const codePattern = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
  const normalize = (value) => String(value ?? "").trim().replace(/\s+/g, " ").toUpperCase();

  function isPortal(url) {
    try {
      const parsed = new URL(url);
      return parsed.origin === "https://archershub.dlsu.edu.ph" &&
        /^\/Enlistment_V2\/Index\/2\/?$/i.test(parsed.pathname);
    } catch {
      return false;
    }
  }

  function normalizePlan(rows) {
    const courses = new Set();
    const result = [];
    for (const row of rows) {
      const code = normalize(row.code);
      const sections = [...new Set(String(row.sections ?? "").split(/[,>\s]+/).map(normalize).filter(Boolean))];
      if (!code && !sections.length) continue;
      if (codePattern.test(code) && !sections.length) {
        throw new Error("Add at least one section for " + code + " in the planner, or remove that row.");
      }
      if (!codePattern.test(code) || !sections.length || sections.some((section) => !codePattern.test(section))) {
        throw new Error("Enter a course code and at least one valid section on each row.");
      }
      if (courses.has(code)) throw new Error("Enter each course once. Put its backups in the Sections field.");
      courses.add(code);
      result.push({ code, sections });
    }
    return result;
  }

  // ---- Class times (from Course Finder's schedule text) ----
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const record = /^(\w+)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)(?:\s*:\s*(.*))?$/i;
  const toMinutes = (hour, minute, period) =>
    +hour < 1 || +hour > 12 || +minute > 59 ? NaN : (+hour % 12 + (period.toUpperCase() === "PM" ? 12 : 0)) * 60 + +minute;

  // "[ MONDAY - 09:15 AM - 10:45 AM : Online ] [ ... ]" -> [{ day, start, end, location }]
  // Returns [] when the text cannot be read completely.
  function meetings(schedule) {
    const source = String(schedule ?? "").trim();
    const chunks = [...source.matchAll(/\[([^\[\]]+)\]/g)].map((chunk) => chunk[1].trim());
    const parts = chunks.length ? chunks : source ? [source] : [];
    const result = [];
    for (const part of parts) {
      const found = part.match(record);
      if (!found) return [];
      const [, weekday, sh, sm, sp, eh, em, ep, place] = found;
      const day = days.findIndex((name) => name.toUpperCase() === weekday.toUpperCase());
      const start = toMinutes(sh, sm, sp);
      const end = toMinutes(eh, em, ep);
      if (day < 0 || !(end > start)) return [];
      const location = (place ?? "").trim().replace(/^Room\s*-\s*/i, "Room ");
      if (!result.some((m) => m.day === day && m.start === start && m.end === end)) result.push({ day, start, end, location });
    }
    return result;
  }

  // True when any meeting in `a` overlaps any meeting in `b`.
  const clash = (a, b) => (a ?? []).some((x) => (b ?? []).some((y) => x.day === y.day && x.start < y.end && y.start < x.end));

  // Times of one section from saved Course Finder data, or null if unknown.
  function sectionTimes(catalog, code, section) {
    const row = catalog?.courses?.[code]?.find((item) => item.section === section);
    const found = meetings(row?.schedule);
    return found.length ? found : null;
  }

  // Pairs of first-choice sections that overlap, as readable strings.
  function firstChoiceClashes(plan, catalog) {
    const picks = plan.filter((course) => course.sections[0])
      .map((course) => ({ label: course.code + " " + course.sections[0], times: sectionTimes(catalog, course.code, course.sections[0]) }))
      .filter((pick) => pick.times);
    const out = [];
    for (let i = 0; i < picks.length; i++) {
      for (let j = i + 1; j < picks.length; j++) {
        if (clash(picks[i].times, picks[j].times)) out.push(picks[i].label + " and " + picks[j].label);
      }
    }
    return out;
  }

  // Adds each section's known times to the plan for the portal fill.
  function withTimes(plan, catalog) {
    return plan.map((course) => ({
      ...course,
      times: Object.fromEntries(course.sections.map((section) => [section, sectionTimes(catalog, course.code, section)]).filter(([, t]) => t))
    }));
  }

  return { portalUrl, isPortal, normalize, normalizePlan, days, meetings, clash, sectionTimes, firstChoiceClashes, withTimes };
})();
