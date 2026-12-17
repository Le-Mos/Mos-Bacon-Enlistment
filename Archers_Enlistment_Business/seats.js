"use strict";

// Seat counts from Course Finder's enrolled / enroll-cap columns.
globalThis.Seats = (() => {
  const number = (text) => {
    const match = String(text ?? "").replace(/,/g, "").match(/\d+/);
    return match ? Number(match[0]) : NaN;
  };

  // { known, cap, enrolled, left, full } for one Course Finder section row.
  function status(item) {
    const cap = number(item?.cap);
    const enrolled = number(item?.enrolled);
    if (!Number.isFinite(cap) || !Number.isFinite(enrolled) || cap <= 0) return { known: false };
    const left = Math.max(0, cap - enrolled);
    return { known: true, cap, enrolled, left, full: left === 0 };
  }

  function label(item) {
    const seat = status(item);
    if (!seat.known) return "";
    return seat.full ? "FULL (" + seat.enrolled + "/" + seat.cap + ")" : seat.left + " of " + seat.cap + " seats left";
  }

  return { status, label };
})();
