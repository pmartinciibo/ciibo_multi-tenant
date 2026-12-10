import React, { useEffect, useState } from 'react';
import { api, can, ErrorMessage, Loading, money, monday, Panel, Rights, shiftDate, today, url, useMessages } from './api.js';
import { AddEntryDialog, deleteEntry, EditEntryDialog, openEditEntry } from './Insights.jsx';

// All entries: every start and end of day in a chosen range ending today, grouped by week and day, newest first.

// ---- Dates and times. LocalDate values are the tenant's calendar dates; times show in the tenant's zone. ----
const asDate = (d) => new Date(`${d}T12:00:00Z`);
const fmtDate = (d, options) => asDate(d).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
const dayLabel = (d) => fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const weekLabel = (mon) => {
  const sun = shiftDate(mon, 6);
  return `Week of ${fmtDate(mon, { weekday: 'short', month: 'short', day: 'numeric' })} – ${fmtDate(sun, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}`;
};
const rangeLabel = (from, to) => {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${fmtDate(from, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmtDate(to, { month: 'short', day: 'numeric', year: 'numeric' })}`;
};
const clock = (value, timeZone) => new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone });
const duration = (minutes) => `${Math.floor(minutes / 60)}h ${String(Math.round(minutes % 60)).padStart(2, '0')}m`;
const minutesBetween = (start, end) => Math.max(0, (new Date(end) - new Date(start)) / 60_000);

// The same calendar day `months` earlier, kept inside that month (Mar 31 less one month is Feb 28).
function shiftMonths(dateString, months) {
  const [y, m, d] = dateString.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

// The ranges a user can pick, each ending today. "Last week" is today and the 6 days before it.
const RANGES = [
  { key: '1w', label: 'Last Week', from: (end) => shiftDate(end, -6) },
  { key: '2w', label: 'Last 2 Weeks', from: (end) => shiftDate(end, -13) },
  { key: '3w', label: 'Last 3 Weeks', from: (end) => shiftDate(end, -20) },
  { key: '1m', label: 'Last Month', from: (end) => shiftDate(shiftMonths(end, -1), 1) },
  { key: '2m', label: 'Last 2 Months', from: (end) => shiftDate(shiftMonths(end, -2), 1) },
  { key: '6m', label: 'Last 6 Months', from: (end) => shiftDate(shiftMonths(end, -6), 1) },
];
const DEFAULT_RANGE = '1m';

// The range and foreman filter live in the query string, so a refresh or a shared link shows the same view.
function readUrl() {
  const params = new URLSearchParams(window.location.search);
  const range = params.get('range');
  return { range: RANGES.some((r) => r.key === range) ? range : DEFAULT_RANGE, foreman: params.get('foreman') || '' };
}
function writeUrl({ range, foreman }) {
  const params = new URLSearchParams(window.location.search);
  params.delete('from');
  for (const [key, value] of [['range', range === DEFAULT_RANGE ? '' : range], ['foreman', foreman]]) (value ? params.set(key, value) : params.delete(key));
  const text = params.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${text ? `?${text}` : ''}`);
}

// ---- Maps ----
const located = (a) => a.Latitude != null && a.Longitude != null;
const point = (a) => `${Number(a.Latitude)},${Number(a.Longitude)}`;
const pinUrl = (a) => `https://www.google.com/maps/search/?api=1&query=${point(a)}`;
// One stop: that spot. Several: a route through the day's stops in time order, numbered like the pins.
const dayMapUrl = (stops) => (stops.length === 1 ? pinUrl(stops[0]) : `https://www.google.com/maps/dir/${stops.map(point).join('/')}`);

// ---- Icons ----
const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d.map((path) => <path key={path} d={path} />)}
  </svg>
);
const PENCIL = ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'];
const TRASH = ['M3 6h18', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6', 'M14 11v6'];
const PIN = ['M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z', 'M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z'];

// ---- Grouping and totals ----
function buildWeeks(data, foremanFilter) {
  const weeks = new Map();
  for (const entry of data.entries) {
    const mon = monday(entry.LocalDate);
    if (!weeks.has(mon)) weeks.set(mon, new Map());
    const days = weeks.get(mon);
    if (!days.has(entry.LocalDate)) days.set(entry.LocalDate, []);
    days.get(entry.LocalDate).push(entry);
  }
  const costs = data.costs;
  return [...weeks.entries()].map(([mon, dayMap]) => {
    const days = [...dayMap.entries()].map(([localDate, entries]) => {
      const ends = entries.filter((e) => e.ActivityType === 'EndOfDay');
      const starts = entries.filter((e) => e.ActivityType === 'StartOfDay');
      const stops = entries.filter(located).sort((a, b) => new Date(a.ActivityWhen) - new Date(b.ActivityWhen));
      return {
        localDate,
        entries,
        stops,
        stopNumber: new Map(stops.map((e, i) => [e.Id, i + 1])),
        minutes: ends.reduce((sum, e) => sum + (e.StartWhen ? minutesBetween(e.StartWhen, e.ActivityWhen) : 0), 0),
        notEnded: starts.some((e) => !e.EndActivityId),
        cost: costs ? starts.reduce((sum, e) => sum + (costs.startCost[e.Id] || 0), 0) : null,
      };
    });
    const weeklyPay = costs
      ? costs.weeklyPay.filter((w) => w.weekStart === mon && (!foremanFilter || String(w.memberId) === String(foremanFilter))).reduce((s, w) => s + w.amount, 0)
      : 0;
    return {
      monday: mon,
      days,
      minutes: days.reduce((sum, d) => sum + d.minutes, 0),
      daysNotEnded: days.filter((d) => d.notEnded).length,
      cost: costs ? days.reduce((sum, d) => sum + d.cost, 0) + weeklyPay : null,
    };
  });
}

function crewText(entry) {
  const foreman = entry.Crew.find((c) => c.memberId === entry.ForemanMemberId);
  const others = entry.Crew.filter((c) => c.memberId !== entry.ForemanMemberId).map((c) => c.name);
  return [foreman ? `${foreman.name} (Foreman)` : `${entry.ForemanName} (Foreman)`, ...others].join(', ');
}

function EntryCard({ entry, number, timeZone, manage, onEdit, onDelete, onAddEnd }) {
  const start = entry.ActivityType === 'StartOfDay';
  const photo = url(`/api/v1/crewline/activities/${entry.Id}/photo`);
  const thumb = entry.HasThumbnail ? `${photo}?size=thumb` : entry.HasPhoto ? photo : null;
  return (
    <article className={`entry-card ${start ? 'start' : 'end'}`}>
      {thumb ? (
        <a className="entry-thumb" href={entry.HasPhoto ? photo : thumb} target="_blank" rel="noreferrer"><img src={thumb} alt={`${start ? 'Start' : 'End'} of day photo`} loading="lazy" /></a>
      ) : <div className="entry-thumb empty">No photo</div>}
      <div className="entry-body">
        <div className="entry-title">
          {start ? 'Start of Day' : 'End of Day'}
          {entry.OutsideSite ? <span className="status-badge danger">Outside site</span> : null}
        </div>
        <dl className="entry-facts">
          <div><dt>Foreman:</dt> <dd>{entry.ForemanName}</dd></div>
          <div><dt>Project:</dt> <dd>{entry.ProjectName}</dd></div>
          <div><dt>Elapsed:</dt> <dd>{!start && entry.StartWhen ? duration(minutesBetween(entry.StartWhen, entry.ActivityWhen)) : '-'}</dd></div>
          <div><dt>Crew:</dt> <dd>{crewText(entry)}</dd></div>
        </dl>
        {entry.Notes && <p className="entry-notes">{entry.Notes}</p>}
        {start && !entry.EndActivityId && (
          <div className="entry-open">
            <span>Day was not ended</span>
            {manage && <button type="button" className="btn btn-primary btn-sm" onClick={() => onAddEnd(entry)}>Add End of Day</button>}
          </div>
        )}
      </div>
      <div className="entry-side">
        <div className="entry-time">{clock(entry.ActivityWhen, timeZone)}</div>
        <div className="entry-actions">
          {manage && <button type="button" className="icon-btn" title="Edit" aria-label="Edit entry" onClick={() => onEdit(entry)}><Icon d={PENCIL} /></button>}
          {manage && <button type="button" className="icon-btn danger" title="Delete" aria-label="Delete entry" onClick={() => onDelete(entry)}><Icon d={TRASH} /></button>}
          {number ? (
            <a className="icon-btn" href={pinUrl(entry)} target="_blank" rel="noreferrer" title={`Location${entry.LocationAccuracy != null ? ` (±${Math.round(entry.LocationAccuracy)} m)` : ''}`} aria-label="Open location in a map">
              <Icon d={PIN} />
              <span className={`pin-number ${start ? 'start' : 'end'}`}>{number}</span>
            </a>
          ) : (
            <span className="icon-btn disabled" title="No location recorded"><Icon d={PIN} /></span>
          )}
        </div>
      </div>
    </article>
  );
}

export function AllEntries() {
  const initial = readUrl();
  const [range, setRange] = useState(initial.range);
  const [foreman, setForeman] = useState(initial.foreman);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState(null); // { kind: 'add', foremanId? } | { kind: 'edit', context }
  const [messages, notify] = useMessages();
  const manage = can(Rights.ManageUsers);
  const reload = () => setReloadKey((k) => k + 1);

  const current = RANGES.find((r) => r.key === range);
  const to = today();
  const from = current.from(to);
  useEffect(() => {
    setError(null);
    writeUrl({ range, foreman });
    api('/admin/entries', { query: { from, to, ...(foreman ? { foremanMemberId: foreman } : {}) } }).then(setData, setError);
  }, [range, foreman, reloadKey]);

  async function remove(entry) {
    if (await deleteEntry(entry, notify)) reload();
  }

  const weeks = data ? buildWeeks(data, foreman) : [];
  return (
    <Panel>
      {messages}
      <div className="toolbar">
        <label className="filter">
          <span>Foreman</span>
          <select value={foreman} onChange={(e) => setForeman(e.target.value)}>
            <option value="">All</option>
            {data?.foremen.map((f) => <option key={f.Id} value={f.Id}>{f.Name}</option>)}
          </select>
        </label>
        <label className="filter">
          <span>Range</span>
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </label>
        <span className="spacer" />
        {manage && <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'add' })}>+ Add Activity</button>}
      </div>
      <ErrorMessage error={error} />
      {!data && !error && <Loading />}
      {data && (
        <>
          <h3 className="entries-range">{current.label} <span className="entries-range-dates">· {rangeLabel(data.from, data.to)}</span></h3>
          {data.costs?.crewWithoutRate > 0 && (
            <p className="section-note flag">{data.costs.crewWithoutRate} crew member(s) have no rate and count as $0.</p>
          )}
          {!weeks.length && <p className="empty-state">No entries in this range.</p>}
          {weeks.map((week) => (
            <section key={week.monday} className="entries-week">
              <header className="entries-week-head">
                <h3>{weekLabel(week.monday)}</h3>
                <div className="entries-week-total">
                  <strong>{duration(week.minutes)} worked</strong>
                  {week.cost != null && <> · <span className="money-total">{money(week.cost)}</span></>}
                  {week.daysNotEnded > 0 && <span className="not-counted"> ({week.daysNotEnded} {week.daysNotEnded === 1 ? 'day' : 'days'} not ended, not counted)</span>}
                </div>
              </header>
              {week.days.map((day) => (
                <div key={day.localDate} className="entries-day">
                  <div className="entries-day-head">
                    <h4>
                      {dayLabel(day.localDate)}
                      {day.minutes > 0 && (
                        <span className="entries-day-total"> ({duration(day.minutes)} worked{day.cost != null && <> · <span className="money-total">{money(day.cost)}</span></>})</span>
                      )}
                    </h4>
                    {day.stops.length > 0 && <a className="btn btn-primary btn-sm" href={dayMapUrl(day.stops)} target="_blank" rel="noreferrer">Map</a>}
                  </div>
                  {day.entries.map((entry) => (
                    <EntryCard
                      key={entry.Id}
                      entry={entry}
                      number={day.stopNumber.get(entry.Id)}
                      timeZone={data.timeZone}
                      manage={manage}
                      onEdit={(a) => openEditEntry(a, setDialog, notify)}
                      onDelete={remove}
                      onAddEnd={(a) => setDialog({ kind: 'add', foremanId: a.ForemanMemberId })}
                    />
                  ))}
                </div>
              ))}
            </section>
          ))}
        </>
      )}
      {dialog?.kind === 'add' && (
        <AddEntryDialog
          initialForemanId={dialog.foremanId}
          onClose={() => setDialog(null)}
          onSaved={() => {
            notify.success('Entry added.');
            reload();
          }}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditEntryDialog
          context={dialog.context}
          onClose={() => setDialog(null)}
          onSaved={() => {
            notify.success('Entry saved.');
            reload();
          }}
        />
      )}
    </Panel>
  );
}
