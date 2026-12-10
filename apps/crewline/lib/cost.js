import { hoursBetween, weekStart } from './time.js';

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const threshold = (value) => (value == null || value === '' ? Infinity : Number(value));

// Splits one shift's hours into regular, overtime and double time, given the hours already
// worked that day and the regular hours already counted that week. Daily rules apply first,
// then regular hours beyond the weekly threshold become overtime, so no hour counts twice.
export function splitShiftHours({ hours, dayHoursBefore, weekRegularBefore, rule }) {
  const dailyOt = threshold(rule.DailyOvertimeHours);
  const dailyDt = threshold(rule.DailyDoubleTimeHours);
  const weekly = threshold(rule.WeeklyOvertimeHours);
  const dayAfter = dayHoursBefore + hours;

  const doubleTime = Math.max(0, dayAfter - Math.max(dailyDt, dayHoursBefore));
  const dailyRegular = Math.max(0, Math.min(dayAfter, dailyOt) - dayHoursBefore);
  let overtime = hours - dailyRegular - doubleTime;

  const weeklyRoom = Math.max(0, weekly - weekRegularBefore);
  const regular = Math.min(dailyRegular, weeklyRoom);
  overtime += dailyRegular - regular;
  return { regular, overtime: Math.max(0, overtime), doubleTime };
}

function emptyTotals(memberId) {
  return { memberId, regularHours: 0, overtimeHours: 0, doubleTimeHours: 0, hourlyCost: 0, dailyCost: 0, weeklyCost: 0, adjustments: 0, total: 0, days: 0, weeks: 0 };
}

// Labor cost for a set of closed shifts.
// shifts:        [{ memberId, projectId, payType, rate, localDate, timeIn, timeOut }]
// weeklyPay:     [{ memberId, weekStart, rate }]  one row per week a Weekly foreman is paid
// adjustments:   [{ memberId, amount, hours }]
// rule:          the tenant state's crewline_OvertimeRules row
// countFrom:     shifts dated before this still count toward the week's overtime, but are not reported
// A shift or weekly pay row may carry a `group` key (for example its activity); `groups` then totals cost per key.
export function computeLaborCost({ shifts, weeklyPay = [], adjustments = [], rule, countFrom = null }) {
  const members = new Map();
  const totalsFor = (id) => {
    if (!members.has(id)) members.set(id, emptyTotals(id));
    return members.get(id);
  };
  const groups = {};
  const addToGroup = (key, cost) => {
    if (key != null) groups[key] = (groups[key] || 0) + cost;
  };
  const projects = new Map();
  const crewWithoutRate = new Set();

  const closed = shifts.filter((shift) => shift.timeOut);

  // Hourly pay, overtime included. Shifts are walked in time order per member and week.
  const hourly = closed.filter((shift) => shift.payType === 'Hourly').sort((a, b) => new Date(a.timeIn) - new Date(b.timeIn));
  const state = new Map();
  for (const shift of hourly) {
    const week = weekStart(shift.localDate);
    const key = `${shift.memberId}|${week}`;
    if (!state.has(key)) state.set(key, { days: new Map(), weekRegular: 0 });
    const tracker = state.get(key);
    const hours = hoursBetween(shift.timeIn, shift.timeOut);
    const dayBefore = tracker.days.get(shift.localDate) || 0;
    const split = splitShiftHours({ hours, dayHoursBefore: dayBefore, weekRegularBefore: tracker.weekRegular, rule });
    tracker.days.set(shift.localDate, dayBefore + hours);
    tracker.weekRegular += split.regular;
    if (countFrom && shift.localDate < countFrom) continue;

    if (shift.rate == null) crewWithoutRate.add(shift.memberId);
    const rate = Number(shift.rate || 0);
    const cost =
      rate * split.regular +
      rate * Number(rule.OvertimeMultiplier) * split.overtime +
      rate * Number(rule.DoubleTimeMultiplier) * split.doubleTime;

    const totals = totalsFor(shift.memberId);
    totals.regularHours += split.regular;
    totals.overtimeHours += split.overtime;
    totals.doubleTimeHours += split.doubleTime;
    totals.hourlyCost += cost;
    addToGroup(shift.group, cost);

    const project = projects.get(shift.projectId) || { projectId: shift.projectId, hours: 0, hourlyCost: 0 };
    project.hours += hours;
    project.hourlyCost += cost;
    projects.set(shift.projectId, project);
  }

  // Daily pay: the snapshot rate once per local date worked, no overtime.
  const paidDays = new Set();
  for (const shift of closed.filter((s) => s.payType === 'Daily' && !(countFrom && s.localDate < countFrom)).sort((a, b) => new Date(a.timeIn) - new Date(b.timeIn))) {
    const key = `${shift.memberId}|${shift.localDate}`;
    if (paidDays.has(key)) continue;
    paidDays.add(key);
    if (shift.rate == null) crewWithoutRate.add(shift.memberId);
    const totals = totalsFor(shift.memberId);
    totals.dailyCost += Number(shift.rate || 0);
    totals.days += 1;
    addToGroup(shift.group, Number(shift.rate || 0));
  }

  // Weekly pay: every week the foreman is enabled, however many days are worked.
  for (const week of weeklyPay) {
    if (week.rate == null) crewWithoutRate.add(week.memberId);
    const totals = totalsFor(week.memberId);
    totals.weeklyCost += Number(week.rate || 0);
    totals.weeks += 1;
    addToGroup(week.group, Number(week.rate || 0));
  }

  for (const adjustment of adjustments) totalsFor(adjustment.memberId).adjustments += Number(adjustment.amount);

  let total = 0;
  const memberList = [...members.values()].map((totals) => {
    const result = {
      ...totals,
      regularHours: round2(totals.regularHours),
      overtimeHours: round2(totals.overtimeHours),
      doubleTimeHours: round2(totals.doubleTimeHours),
      hourlyCost: round2(totals.hourlyCost),
      dailyCost: round2(totals.dailyCost),
      weeklyCost: round2(totals.weeklyCost),
      adjustments: round2(totals.adjustments),
    };
    result.total = round2(result.hourlyCost + result.dailyCost + result.weeklyCost + result.adjustments);
    total += result.total;
    return result;
  });

  return {
    members: memberList,
    projects: [...projects.values()].map((p) => ({ ...p, hours: round2(p.hours), hourlyCost: round2(p.hourlyCost) })),
    total: round2(total),
    groups: Object.fromEntries(Object.entries(groups).map(([key, cost]) => [key, round2(cost)])),
    crewWithoutRate: [...crewWithoutRate],
  };
}
