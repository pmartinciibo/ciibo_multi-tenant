import { describe, expect, it } from 'vitest';
import { computeLaborCost, splitShiftHours } from '../lib/cost.js';

const TX = { DailyOvertimeHours: null, DailyDoubleTimeHours: null, WeeklyOvertimeHours: 40, OvertimeMultiplier: 1.5, DoubleTimeMultiplier: 2 };
const CA = { DailyOvertimeHours: 8, DailyDoubleTimeHours: 12, WeeklyOvertimeHours: 40, OvertimeMultiplier: 1.5, DoubleTimeMultiplier: 2 };

// A shift of `hours` starting at 07:00 UTC on `date`.
const shift = (date, hours, extra = {}) => ({
  memberId: 1,
  projectId: 1,
  payType: 'Hourly',
  rate: 20,
  localDate: date,
  timeIn: `${date}T07:00:00Z`,
  timeOut: new Date(Date.parse(`${date}T07:00:00Z`) + hours * 3_600_000).toISOString(),
  ...extra,
});
// Monday 2026-03-02 to Sunday 2026-03-08.
const week = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07'];

describe('splitShiftHours', () => {
  it('splits a long California day into regular, overtime and double time', () => {
    expect(splitShiftHours({ hours: 13, dayHoursBefore: 0, weekRegularBefore: 0, rule: CA })).toEqual({ regular: 8, overtime: 4, doubleTime: 1 });
  });
  it('applies the daily rules to a second shift on the same day', () => {
    expect(splitShiftHours({ hours: 4, dayHoursBefore: 6, weekRegularBefore: 6, rule: CA })).toEqual({ regular: 2, overtime: 2, doubleTime: 0 });
  });
  it('turns regular hours past the weekly threshold into overtime', () => {
    expect(splitShiftHours({ hours: 8, dayHoursBefore: 0, weekRegularBefore: 36, rule: TX })).toEqual({ regular: 4, overtime: 4, doubleTime: 0 });
  });
});

describe('computeLaborCost', () => {
  it('pays weekly overtime in Texas after 40 hours', () => {
    const shifts = week.slice(0, 5).map((d) => shift(d, 10)); // 50 hours
    const { members, total } = computeLaborCost({ shifts, rule: TX });
    expect(members[0]).toMatchObject({ regularHours: 40, overtimeHours: 10, doubleTimeHours: 0, hourlyCost: 40 * 20 + 10 * 30 });
    expect(total).toBe(1100);
  });

  it('pays daily overtime in California without counting hours twice', () => {
    const shifts = week.slice(0, 5).map((d) => shift(d, 10)); // 8 regular + 2 OT a day
    const { members } = computeLaborCost({ shifts, rule: CA });
    expect(members[0]).toMatchObject({ regularHours: 40, overtimeHours: 10, doubleTimeHours: 0 });
  });

  it('counts earlier days of the week toward overtime but reports only from countFrom', () => {
    const shifts = week.slice(0, 5).map((d) => shift(d, 10));
    const { members } = computeLaborCost({ shifts, rule: TX, countFrom: '2026-03-06' });
    // Monday to Thursday already hold 40 regular hours, so Friday is all overtime.
    expect(members[0]).toMatchObject({ regularHours: 0, overtimeHours: 10, hourlyCost: 300 });
  });

  it('starts a new overtime week on Monday', () => {
    const shifts = [...week.slice(0, 4).map((d) => shift(d, 10)), shift('2026-03-09', 10)];
    const { members } = computeLaborCost({ shifts, rule: TX });
    expect(members[0]).toMatchObject({ regularHours: 50, overtimeHours: 0 });
  });

  it('pays a daily rate once per date worked', () => {
    const shifts = [
      shift('2026-03-02', 4, { payType: 'Daily', rate: 200 }),
      shift('2026-03-02', 3, { payType: 'Daily', rate: 200, timeIn: '2026-03-02T13:00:00Z', timeOut: '2026-03-02T16:00:00Z' }),
      shift('2026-03-03', 12, { payType: 'Daily', rate: 200 }),
    ];
    const { members } = computeLaborCost({ shifts, rule: CA });
    expect(members[0]).toMatchObject({ dailyCost: 400, days: 2, overtimeHours: 0 });
  });

  it('pays weekly foremen for every week listed, worked or not', () => {
    const { members } = computeLaborCost({ shifts: [], weeklyPay: [{ memberId: 7, weekStart: '2026-03-02', rate: 1500 }, { memberId: 7, weekStart: '2026-03-09', rate: 1500 }], rule: TX });
    expect(members[0]).toMatchObject({ memberId: 7, weeklyCost: 3000, weeks: 2, total: 3000 });
  });

  it('adds adjustments and flags crew without a rate', () => {
    const { members, crewWithoutRate, total } = computeLaborCost({
      shifts: [shift('2026-03-02', 8, { memberId: 2, rate: null }), shift('2026-03-02', 8)],
      adjustments: [{ memberId: 1, amount: -25.5, hours: -1 }],
      rule: TX,
    });
    expect(crewWithoutRate).toEqual([2]);
    expect(members.find((m) => m.memberId === 2).total).toBe(0);
    expect(total).toBe(160 - 25.5);
  });

  it('totals cost per group, overtime included', () => {
    const shifts = week.slice(0, 5).map((d, i) => shift(d, 10, { group: `a${i}` })); // Friday is all overtime
    const { groups } = computeLaborCost({ shifts, weeklyPay: [{ memberId: 7, weekStart: week[0], rate: 1500, group: 'w' }], rule: TX });
    expect(groups).toEqual({ a0: 200, a1: 200, a2: 200, a3: 200, a4: 300, w: 1500 });
  });

  it('ignores open shifts and totals cost per project', () => {
    const { projects } = computeLaborCost({
      shifts: [shift('2026-03-02', 8, { projectId: 3 }), shift('2026-03-03', 8, { projectId: 4 }), { ...shift('2026-03-04', 8), timeOut: null }],
      rule: TX,
    });
    expect(projects).toEqual([
      { projectId: 3, hours: 8, hourlyCost: 160 },
      { projectId: 4, hours: 8, hourlyCost: 160 },
    ]);
  });
});
