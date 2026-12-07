import { findDashboard } from "../db/dashboardDb.js";
import { dashboardPeriods, dashboardTimezone } from "../utils/dashboardPeriods.js";

export async function getDashboard(req, res) {
  const period = Object.keys(req.query).every((key) => ["preset", "compare", "startDate", "endDate"].includes(key))
    ? dashboardPeriods(req.query) : null;
  if (!period) return res.status(400).json({ success: false, message: "Invalid dashboard date range or comparison." });
  try {
    const dashboard = await findDashboard(period);
    const comparison = {};
    if (dashboard.summary.previous) {
      for (const [key, value] of Object.entries(dashboard.summary.current)) {
        if (value === null) continue;
        const current = Number(value);
        const previous = Number(dashboard.summary.previous[key]);
        comparison[key] = previous === 0
          ? { percentageChange: current === 0 ? 0 : null, isNew: current > 0 }
          : { percentageChange: ((current - previous) / previous) * 100, isNew: false };
      }
    }
    return res.json({
      success: true,
      dashboard: { timezone: dashboardTimezone, granularity: period.grain, partial: period.partial, ...dashboard, comparison },
    });
  } catch (error) {
    console.error("Dashboard query failed:", error.message);
    return res.status(500).json({ success: false, message: "Could not load the dashboard." });
  }
}
