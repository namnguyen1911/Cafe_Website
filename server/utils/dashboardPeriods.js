export const dashboardTimezone = "America/Los_Angeles";
const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: dashboardTimezone, year: "numeric", month: "2-digit", day: "2-digit",
});
const presets = new Set(["today", "yesterday", "last7", "last30", "thisMonth", "lastMonth", "thisYear", "all", "custom"]);
const iso = (date) => date.toISOString().slice(0, 10);
const shift = (day, days) => iso(new Date(Date.parse(day) + days * 86400000));
const monthStart = (day, offset = 0) => {
  const date = new Date(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return iso(date);
};
const validDate = (value) => typeof value === "string" && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && iso(new Date(value)) === value;

export function dashboardPeriods(query, now = new Date()) {
  const { preset = "last30", compare = "true", startDate, endDate } = query;
  if (!presets.has(preset) || !["true", "false"].includes(compare)
      || (preset !== "custom" && (startDate !== undefined || endDate !== undefined))) return null;
  const parts = Object.fromEntries(localDate.formatToParts(now).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  let start = today;
  let end = today;
  if (preset === "yesterday") start = end = shift(today, -1);
  if (preset === "last7") start = shift(today, -6);
  if (preset === "last30") start = shift(today, -29);
  if (preset === "thisMonth") start = monthStart(today);
  if (preset === "lastMonth") {
    start = monthStart(today, -1);
    end = shift(monthStart(today), -1);
  }
  if (preset === "thisYear") start = today.slice(0, 4) + "-01-01";
  if (preset === "all") start = null;
  if (preset === "custom") {
    if (!validDate(startDate) || !validDate(endDate) || startDate < "1900-01-01"
        || startDate > endDate || endDate > today) return null;
    start = startDate;
    end = endDate;
  }
  const days = start ? (Date.parse(end) - Date.parse(start)) / 86400000 + 1 : Infinity;
  const endExclusive = shift(end, 1);
  let previousStart = null;
  let previousEnd = null;
  if (start && compare === "true") {
    previousEnd = start;
    if (preset === "thisMonth" || preset === "lastMonth") previousStart = monthStart(start, -1);
    else if (preset === "thisYear") previousStart = String(Number(start.slice(0, 4)) - 1) + "-01-01";
    else previousStart = shift(start, -days);
  }
  return {
    start, endExclusive, previousStart, previousEnd, now: now.toISOString(),
    partial: end === today,
    grain: days === 1 ? "hour" : days <= 31 ? "day" : days <= 120 ? "week" : days <= 730 ? "month" : "year",
  };
}
