import React, { useEffect, useState } from 'react';
import { api, dateTime, errorText, label, money, monday, shiftDate, today, url } from './api.js';

function DateRange({ from, to, onChange }) {
  return (
    <div className="card row">
      <label>From<input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} /></label>
      <label>To<input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} /></label>
    </div>
  );
}

function localInput(value) {
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Entries for managers: add a missed entry, move an entry's time inside its bounds, or delete it.
export function Activities() {
  const [range, setRange] = useState({ from: shiftDate(today(), -14), to: today() });
  const [items, setItems] = useState([]);
  const [foremen, setForemen] = useState([]);
  const [context, setContext] = useState(null);
  const [form, setForm] = useState({ foremanMemberId: '', type: 'EndOfDay', when: '', projectId: '', memberIds: [], notes: '' });
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(null);

  const reload = () => {
    api(`/admin/activities?from=${range.from}&to=${range.to}`).then((d) => setItems(d.items), setError);
    api('/admin/foremen').then((d) => setForemen(d.items), setError);
  };
  useEffect(reload, [range.from, range.to]);

  async function chooseForeman(foremanMemberId) {
    setForm((f) => ({ ...f, foremanMemberId }));
    if (!foremanMemberId) return setContext(null);
    const ctx = await api(`/admin/activity-context?foremanMemberId=${foremanMemberId}`).catch(setError);
    setContext(ctx);
    const foreman = foremen.find((f) => String(f.Id) === String(foremanMemberId));
    const type = foreman?.nextAllowedType === 'StartOfDay' ? 'StartOfDay' : 'EndOfDay';
    setForm((f) => ({ ...f, type, memberIds: ctx?.openStart ? ctx.openStart.Members.map((m) => m.MemberId) : [] }));
  }

  async function addEntry(event) {
    event.preventDefault();
    setError(null);
    const base = { foremanMemberId: Number(form.foremanMemberId), when: new Date(form.when).toISOString(), notes: form.notes || null };
    const body = form.type === 'StartOfDay'
      ? { ...base, type: 'StartOfDay', projectId: Number(form.projectId), memberIds: form.memberIds }
      : { ...base, type: 'EndOfDay', members: form.memberIds.map((memberId) => ({ memberId })) };
    try {
      await api('/admin/activities', { method: 'POST', body });
      setForm({ foremanMemberId: '', type: 'EndOfDay', when: '', projectId: '', memberIds: [], notes: '' });
      setContext(null);
      reload();
    } catch (e) {
      setError(e);
    }
  }

  async function openEdit(activity) {
    setError(null);
    const ctx = await api(`/admin/activities/${activity.Id}/edit-context`).catch(setError);
    if (ctx) setEditing({ ...ctx, when: localInput(ctx.activity.ActivityWhen), notes: ctx.activity.Notes || '' });
  }

  async function saveEdit(event) {
    event.preventDefault();
    try {
      await api(`/admin/activities/${editing.activity.Id}`, { method: 'PUT', body: { activityWhen: new Date(editing.when).toISOString(), notes: editing.notes || null } });
      setEditing(null);
      reload();
    } catch (e) {
      setError(e);
    }
  }

  const remove = (a) =>
    window.confirm(a.ActivityType === 'StartOfDay' ? 'Delete this start and its paired end?' : 'Delete this end of day? The start becomes open again.') &&
    api(`/admin/activities/${a.Id}`, { method: 'DELETE' }).then(reload, setError);

  const toggleMember = (id) => setForm((f) => ({ ...f, memberIds: f.memberIds.includes(id) ? f.memberIds.filter((x) => x !== id) : [...f.memberIds, id] }));
  const crewChoices = form.type === 'EndOfDay' && context?.openStart
    ? context.openStart.Members.map((m) => ({ Id: m.MemberId, name: context.crew.find((c) => c.Id === m.MemberId) }))
    : (context?.crew || []).map((c) => ({ Id: c.Id, name: c }));

  return (
    <div>
      <form className="card stack" onSubmit={addEntry}>
        <h3>Add a missed entry</h3>
        <div className="row">
          <label>Foreman
            <select value={form.foremanMemberId} onChange={(e) => chooseForeman(e.target.value)} required>
              <option value="">Choose</option>
              {foremen.map((f) => <option key={f.Id} value={f.Id}>{f.FirstName} {f.LastName} (next: {label(f.nextAllowedType)})</option>)}
            </select>
          </label>
          <label>Type
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="StartOfDay">Start of day</option><option value="EndOfDay">End of day</option>
            </select>
          </label>
          <label>When<input type="datetime-local" value={form.when} onChange={(e) => setForm({ ...form, when: e.target.value })} required /></label>
          {form.type === 'StartOfDay' && (
            <label>Project
              <select value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })} required>
                <option value="">Choose</option>
                {context?.projects.map((p) => <option key={p.Id} value={p.Id}>{p.Name}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="crew-list">
          {crewChoices.map((c) => (
            <label key={c.Id}><input type="checkbox" checked={form.memberIds.includes(c.Id)} onChange={() => toggleMember(c.Id)} />{c.name ? `${c.name.FirstName} ${c.name.LastName}` : `Member ${c.Id}`}</label>
          ))}
        </div>
        <label>Notes<textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        <div><button>Add entry</button></div>
      </form>
      {editing && (
        <form className="card stack" onSubmit={saveEdit}>
          <h3>Edit {label(editing.activity.ActivityType)} #{editing.activity.Id}</h3>
          {editing.locked && <p className="flag">This date is in a locked pay period and cannot be edited.</p>}
          <p className="muted">Allowed between {editing.bounds.after ? dateTime(editing.bounds.after) : 'any time'} and {editing.bounds.before ? dateTime(editing.bounds.before) : 'now'}.</p>
          <div className="row">
            <label>When<input type="datetime-local" value={editing.when} onChange={(e) => setEditing({ ...editing, when: e.target.value })} /></label>
            <label>Notes<input value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></label>
            <button disabled={editing.locked}>Save</button>
            <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <p className="error">{errorText(error)}</p>}
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <table className="card">
        <thead><tr><th>When</th><th>Type</th><th>Foreman</th><th>Project</th><th>Site</th><th>Notes</th><th /></tr></thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.Id}>
              <td>{dateTime(a.ActivityWhen)}</td><td>{label(a.ActivityType)}</td><td>{a.ForemanName}</td><td>{a.ProjectName}</td>
              <td>{a.OutsideSite ? <span className="flag">Outside</span> : 'OK'}</td><td>{a.Notes}</td>
              <td className="row">
                {a.HasPhoto ? <a href={url(`/api/v1/crewline/activities/${a.Id}/photo`)} target="_blank" rel="noreferrer">Photo</a> : null}
                <button className="secondary" onClick={() => openEdit(a)}>Edit</button>
                <button className="secondary" onClick={() => remove(a)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LaborCost() {
  const start = monday(today());
  const [range, setRange] = useState({ from: start, to: shiftDate(start, 6) });
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api(`/reports/labor-cost?from=${range.from}&to=${range.to}`).then(setReport, setError);
  }, [range.from, range.to]);

  return (
    <div>
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      {error && <p className="error">{errorText(error)}</p>}
      {report && (
        <>
          <div className="card row" style={{ justifyContent: 'space-between' }}>
            <div><div className="muted">Total labor cost ({report.stateCode} overtime rules)</div><div className="stat">{money(report.total)}</div></div>
            <a href={url(`/api/v1/crewline/exports/hours.csv?from=${range.from}&to=${range.to}`)}><button type="button" className="secondary">Download CSV</button></a>
          </div>
          {report.crewWithoutRate.length > 0 && <p className="flag">{report.crewWithoutRate.length} crew member(s) have no rate and count as $0.</p>}
          <table className="card">
            <thead><tr><th>Member</th><th>Regular h</th><th>OT h</th><th>DT h</th><th>Hourly</th><th>Daily</th><th>Weekly</th><th>Adjustments</th><th>Total</th></tr></thead>
            <tbody>
              {report.members.map((m) => (
                <tr key={m.memberId}>
                  <td>{m.name}</td><td>{m.regularHours}</td><td>{m.overtimeHours}</td><td>{m.doubleTimeHours}</td>
                  <td>{money(m.hourlyCost)}</td><td>{money(m.dailyCost)}</td><td>{money(m.weeklyCost)}</td><td>{money(m.adjustments)}</td><td><strong>{money(m.total)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="card">
            <thead><tr><th>Project</th><th>Hours</th><th>Hourly labor cost</th></tr></thead>
            <tbody>{report.projects.map((p) => <tr key={p.projectId}><td>{p.name}</td><td>{p.hours}</td><td>{money(p.hourlyCost)}</td></tr>)}</tbody>
          </table>
        </>
      )}
    </div>
  );
}

export function Locations() {
  const [range, setRange] = useState({ from: shiftDate(today(), -7), to: today() });
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  useEffect(() => {
    api(`/map/activities?from=${range.from}&to=${range.to}`).then((d) => setItems(d.items), setError);
  }, [range.from, range.to]);

  return (
    <div>
      <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      {error && <p className="error">{errorText(error)}</p>}
      <table className="card">
        <thead><tr><th>When</th><th>Type</th><th>Foreman</th><th>Project</th><th>Location</th><th>Site</th></tr></thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.Id}>
              <td>{dateTime(a.ActivityWhen)}</td><td>{label(a.ActivityType)}</td><td>{a.ForemanName}</td><td>{a.ProjectName}</td>
              <td><a href={`https://www.openstreetmap.org/?mlat=${a.Latitude}&mlon=${a.Longitude}#map=17/${a.Latitude}/${a.Longitude}`} target="_blank" rel="noreferrer">{Number(a.Latitude).toFixed(5)}, {Number(a.Longitude).toFixed(5)}</a> (±{Math.round(a.LocationAccuracy || 0)} m)</td>
              <td>{a.OutsideSite ? <span className="flag">Outside site</span> : 'OK'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
