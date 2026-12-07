import { describe, expect, it } from 'vitest';
import { busyMembers, canInsertEntry, checkEndCrew, editBounds, latestOf, nextAction, withinBounds } from '../lib/rules.js';
import { distanceMeters, isOutsideSite } from '../lib/site.js';
import { addDays, isDateString, isMonday, localDateOf, weekStart, weekStartsBetween } from '../lib/time.js';

describe('nextAction', () => {
  it('starts the day after an end or with no entries', () => {
    expect(nextAction(null, '2026-03-02')).toBe('StartOfDay');
    expect(nextAction({ ActivityType: 'EndOfDay', LocalDate: '2026-03-01' }, '2026-03-02')).toBe('StartOfDay');
  });
  it('ends today\'s open start and calls the owner for an earlier one', () => {
    expect(nextAction({ ActivityType: 'StartOfDay', LocalDate: '2026-03-02' }, '2026-03-02')).toBe('EndOfDay');
    expect(nextAction({ ActivityType: 'StartOfDay', LocalDate: '2026-03-01' }, '2026-03-02')).toBe('CallOwner');
  });
  it('orders entries by time, then Id', () => {
    const a = { Id: 1, ActivityWhen: '2026-03-02T10:00:00Z' };
    const b = { Id: 2, ActivityWhen: '2026-03-02T10:00:00Z' };
    expect(latestOf([a, b])).toBe(b);
    expect(latestOf([])).toBeNull();
  });
});

describe('canInsertEntry', () => {
  const start = { ActivityType: 'StartOfDay' };
  const end = { ActivityType: 'EndOfDay' };
  it('keeps entries alternating', () => {
    expect(canInsertEntry({ type: 'StartOfDay', previous: end, next: start })).toBeNull();
    expect(canInsertEntry({ type: 'StartOfDay', previous: start })).toMatch(/no end/);
    expect(canInsertEntry({ type: 'EndOfDay', previous: end })).toMatch(/open start/);
  });
  it('never lets a shift cross midnight', () => {
    expect(canInsertEntry({ type: 'EndOfDay', previous: start, startLocalDate: '2026-03-01', localDate: '2026-03-02' })).toMatch(/midnight/);
    expect(canInsertEntry({ type: 'EndOfDay', previous: start, startLocalDate: '2026-03-02', localDate: '2026-03-02' })).toBeNull();
  });
});

describe('busyMembers', () => {
  it('finds members on another open crew at that instant', () => {
    const rows = [
      { MemberId: 1, TimeIn: '2026-03-02T12:00:00Z', TimeOut: null },
      { MemberId: 2, TimeIn: '2026-03-02T08:00:00Z', TimeOut: '2026-03-02T11:00:00Z' },
    ];
    expect(busyMembers([1, 2, 3], rows, '2026-03-02T13:00:00Z')).toEqual([1]);
    expect(busyMembers([2], rows, '2026-03-02T10:00:00Z')).toEqual([2]);
  });
});

describe('checkEndCrew', () => {
  const startRows = [
    { MemberId: 9, TimeIn: '2026-03-02T12:00:00Z' },
    { MemberId: 1, TimeIn: '2026-03-02T12:00:00Z' },
    { MemberId: 2, TimeIn: '2026-03-02T12:00:00Z' },
  ];
  const base = { startRows, foremanMemberId: 9, endTime: '2026-03-02T22:00:00Z' };

  it('accepts the full crew', () => {
    expect(checkEndCrew({ ...base, endMembers: [{ memberId: 1 }, { memberId: 2 }] })).toEqual({ errors: [], leftOff: [] });
  });
  it('requires notes when someone is left off', () => {
    expect(checkEndCrew({ ...base, endMembers: [{ memberId: 1 }] }).errors).toHaveLength(1);
    expect(checkEndCrew({ ...base, endMembers: [{ memberId: 1 }], notes: 'Went home sick' })).toEqual({ errors: [], leftOff: [2] });
  });
  it('rejects members who were not on the start crew', () => {
    expect(checkEndCrew({ ...base, endMembers: [{ memberId: 1 }, { memberId: 2 }, { memberId: 5 }] }).errors[0]).toMatch(/not on the starting crew/);
  });
  it('requires an early departure between the start and the end', () => {
    const ok = checkEndCrew({ ...base, endMembers: [{ memberId: 1, timeOut: '2026-03-02T18:00:00Z' }, { memberId: 2 }] });
    expect(ok.errors).toEqual([]);
    const late = checkEndCrew({ ...base, endMembers: [{ memberId: 1, timeOut: '2026-03-02T23:00:00Z' }, { memberId: 2 }] });
    expect(late.errors[0]).toMatch(/between the start and the end/);
  });
});

describe('edit bounds', () => {
  it('keeps an edit strictly between its neighbours', () => {
    const bounds = editBounds({ previous: { ActivityWhen: '2026-03-02T12:00:00Z' }, next: null });
    expect(bounds).toEqual({ after: '2026-03-02T12:00:00.000Z', before: null });
    expect(withinBounds('2026-03-02T12:00:00Z', bounds)).toBe(false);
    expect(withinBounds('2026-03-02T12:01:00Z', bounds)).toBe(true);
  });
});

describe('time', () => {
  it('uses the tenant time zone for local dates, daylight saving included', () => {
    expect(localDateOf(new Date('2026-03-03T04:30:00Z'), 'America/Chicago')).toBe('2026-03-02');
    expect(localDateOf(new Date('2026-07-03T04:30:00Z'), 'America/Chicago')).toBe('2026-07-02');
    expect(localDateOf(new Date('2026-07-03T05:30:00Z'), 'America/Chicago')).toBe('2026-07-03');
  });
  it('works in Monday-to-Sunday weeks', () => {
    expect(weekStart('2026-03-08')).toBe('2026-03-02');
    expect(weekStart('2026-03-02')).toBe('2026-03-02');
    expect(isMonday('2026-03-02')).toBe(true);
    expect(isMonday('2026-03-03')).toBe(false);
    expect(weekStartsBetween('2026-03-01', '2026-03-16')).toEqual(['2026-03-02', '2026-03-09', '2026-03-16']);
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(isDateString('2026-13-01')).toBe(false);
  });
});

describe('site radius', () => {
  it('measures distance and flags entries outside the site', () => {
    expect(distanceMeters(30.2672, -97.7431, 30.2672, -97.7431)).toBe(0);
    expect(Math.round(distanceMeters(30.2672, -97.7431, 30.2681, -97.7431))).toBeGreaterThan(90);
    const project = { SiteLatitude: 30.2672, SiteLongitude: -97.7431, SiteRadiusMeters: null };
    expect(isOutsideSite({ project, latitude: 30.2681, longitude: -97.7431, defaultRadiusMeters: 150 })).toBe(false);
    expect(isOutsideSite({ project, latitude: 30.28, longitude: -97.7431, defaultRadiusMeters: 150 })).toBe(true);
    expect(isOutsideSite({ project, latitude: null, longitude: null, defaultRadiusMeters: 150 })).toBe(false);
  });
});
