import React, { useEffect, useState } from 'react';
import { api, errorText, money, monday, today } from './api.js';

function useList(path) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  const reload = () => api(path).then((data) => setItems(data.items), setError);
  useEffect(() => {
    reload();
  }, [path]);
  return { items, error, setError, reload };
}

const num = (value) => (value === '' || value == null ? null : Number(value));

const emptyMember = { FirstName: '', LastName: '', PhoneNumber: '', Classification: '', PayType: 'Hourly', Rate: '', Street: '', City: '', State: '', Zip: '', UserId: '' };

export function Crew() {
  const { items, error, setError, reload } = useList('/members');
  const [form, setForm] = useState(emptyMember);
  const [editing, setEditing] = useState(null);

  async function save(event) {
    event.preventDefault();
    setError(null);
    const body = { ...form, Rate: num(form.Rate), UserId: num(form.UserId) };
    for (const key of ['PhoneNumber', 'Classification', 'Street', 'City', 'State', 'Zip']) body[key] = body[key] || null;
    try {
      if (editing) await api(`/members/${editing}`, { method: 'PUT', body });
      else await api('/members', { method: 'POST', body });
      setForm(emptyMember);
      setEditing(null);
      reload();
    } catch (e) {
      setError(e);
    }
  }

  const edit = (m) => {
    setEditing(m.Id);
    setForm(Object.fromEntries(Object.keys(emptyMember).map((key) => [key, m[key] ?? ''])));
  };

  const toggleStatus = (m) => api(`/members/${m.Id}`, { method: 'PUT', body: { Status: m.Status ? 0 : 1 } }).then(reload, setError);

  return (
    <div>
      <form className="card stack" onSubmit={save}>
        <h3>{editing ? 'Edit crew member' : 'New crew member'}</h3>
        <div className="row">
          <label>First name<input value={form.FirstName} onChange={(e) => setForm({ ...form, FirstName: e.target.value })} required /></label>
          <label>Last name<input value={form.LastName} onChange={(e) => setForm({ ...form, LastName: e.target.value })} required /></label>
          <label>Phone<input value={form.PhoneNumber} onChange={(e) => setForm({ ...form, PhoneNumber: e.target.value })} /></label>
          <label>Classification<input value={form.Classification} onChange={(e) => setForm({ ...form, Classification: e.target.value })} /></label>
          <label>Pay type
            <select value={form.PayType} onChange={(e) => setForm({ ...form, PayType: e.target.value })}>
              <option>Hourly</option><option>Daily</option><option>Weekly</option>
            </select>
          </label>
          <label>Rate<input type="number" step="0.01" min="0" value={form.Rate} onChange={(e) => setForm({ ...form, Rate: e.target.value })} /></label>
        </div>
        <div className="row">
          <label>Street<input value={form.Street} onChange={(e) => setForm({ ...form, Street: e.target.value })} /></label>
          <label>City<input value={form.City} onChange={(e) => setForm({ ...form, City: e.target.value })} /></label>
          <label>State<input maxLength={2} value={form.State} onChange={(e) => setForm({ ...form, State: e.target.value })} /></label>
          <label>Zip<input value={form.Zip} onChange={(e) => setForm({ ...form, Zip: e.target.value })} /></label>
          <label title="The login user ID of a foreman (see Users). Leave empty for labor.">Foreman login ID<input type="number" value={form.UserId} onChange={(e) => setForm({ ...form, UserId: e.target.value })} /></label>
        </div>
        <div className="row">
          <button>{editing ? 'Save' : 'Add'}</button>
          {editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setForm(emptyMember); }}>Cancel</button>}
        </div>
      </form>
      {error && <p className="error">{errorText(error)}</p>}
      <table className="card">
        <thead><tr><th>Name</th><th>Classification</th><th>Pay</th><th>Login</th><th>Status</th><th /></tr></thead>
        <tbody>
          {items.map((m) => (
            <tr key={m.Id}>
              <td>{m.FirstName} {m.LastName}</td><td>{m.Classification || '—'}</td>
              <td>{m.PayType} {m.Rate == null ? <span className="flag">no rate</span> : money(m.Rate)}</td>
              <td>{m.UserId ? `Foreman (user ${m.UserId})` : 'Labor'}</td><td>{m.Status ? 'Enabled' : 'Disabled'}</td>
              <td className="row">
                <button className="secondary" onClick={() => edit(m)}>Edit</button>
                <button className="secondary" onClick={() => toggleStatus(m)}>{m.Status ? 'Disable' : 'Enable'}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const emptyProject = { Name: '', Status: 'Pending', TotalAmount: '0', AmountPaid: '0', SiteLatitude: '', SiteLongitude: '', SiteRadiusMeters: '' };

export function Projects() {
  const { items, error, setError, reload } = useList('/projects');
  const [form, setForm] = useState(emptyProject);
  const [editing, setEditing] = useState(null);

  async function save(event) {
    event.preventDefault();
    setError(null);
    const body = {
      ...form,
      TotalAmount: Number(form.TotalAmount || 0),
      AmountPaid: Number(form.AmountPaid || 0),
      SiteLatitude: num(form.SiteLatitude),
      SiteLongitude: num(form.SiteLongitude),
      SiteRadiusMeters: num(form.SiteRadiusMeters),
    };
    try {
      if (editing) await api(`/projects/${editing}`, { method: 'PUT', body });
      else await api('/projects', { method: 'POST', body });
      setForm(emptyProject);
      setEditing(null);
      reload();
    } catch (e) {
      setError(e);
    }
  }

  const useHere = () =>
    navigator.geolocation?.getCurrentPosition((pos) => setForm((f) => ({ ...f, SiteLatitude: pos.coords.latitude.toFixed(6), SiteLongitude: pos.coords.longitude.toFixed(6) })));

  return (
    <div>
      <form className="card stack" onSubmit={save}>
        <h3>{editing ? 'Edit project' : 'New project'}</h3>
        <div className="row">
          <label>Name<input value={form.Name} onChange={(e) => setForm({ ...form, Name: e.target.value })} required /></label>
          <label>Status
            <select value={form.Status} onChange={(e) => setForm({ ...form, Status: e.target.value })}>
              <option>Pending</option><option>InProgress</option><option>Completed</option>
            </select>
          </label>
          <label>Total amount<input type="number" step="0.01" value={form.TotalAmount} onChange={(e) => setForm({ ...form, TotalAmount: e.target.value })} /></label>
          <label>Amount paid<input type="number" step="0.01" value={form.AmountPaid} onChange={(e) => setForm({ ...form, AmountPaid: e.target.value })} /></label>
        </div>
        <div className="row">
          <label>Site latitude<input value={form.SiteLatitude} onChange={(e) => setForm({ ...form, SiteLatitude: e.target.value })} /></label>
          <label>Site longitude<input value={form.SiteLongitude} onChange={(e) => setForm({ ...form, SiteLongitude: e.target.value })} /></label>
          <label>Site radius (m, default 150)<input type="number" value={form.SiteRadiusMeters} onChange={(e) => setForm({ ...form, SiteRadiusMeters: e.target.value })} /></label>
          <button type="button" className="secondary" onClick={useHere}>Use my location</button>
        </div>
        <div className="row">
          <button>{editing ? 'Save' : 'Add'}</button>
          {editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setForm(emptyProject); }}>Cancel</button>}
        </div>
      </form>
      {error && <p className="error">{errorText(error)}</p>}
      <table className="card">
        <thead><tr><th>Name</th><th>Status</th><th>Total</th><th>Paid</th><th>Site</th><th /></tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.Id}>
              <td>{p.Name}</td><td>{p.Status}</td><td>{money(p.TotalAmount)}</td><td>{money(p.AmountPaid)}</td>
              <td>{p.SiteLatitude != null ? `${p.SiteLatitude}, ${p.SiteLongitude} (${p.SiteRadiusMeters || 150} m)` : '—'}</td>
              <td className="row">
                <button className="secondary" onClick={() => { setEditing(p.Id); setForm(Object.fromEntries(Object.keys(emptyProject).map((k) => [k, p[k] ?? '']))); }}>Edit</button>
                <button className="secondary" onClick={() => window.confirm('Delete this project?') && api(`/projects/${p.Id}`, { method: 'DELETE' }).then(reload, setError)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PayPeriods() {
  const { items, error, setError, reload } = useList('/pay-periods');
  const [startDate, setStartDate] = useState(monday(today()));
  const [members, setMembers] = useState([]);
  const [adjustment, setAdjustment] = useState({ payPeriodId: '', memberId: '', hours: '0', amount: '', reason: '' });

  useEffect(() => {
    api('/members').then((data) => setMembers(data.items), () => setMembers([]));
  }, []);

  const create = (event) => {
    event.preventDefault();
    api('/pay-periods', { method: 'POST', body: { startDate } }).then(reload, setError);
  };
  const lock = (p) => window.confirm(`Lock ${p.StartDate} to ${p.EndDate}? Entries in it can no longer be edited.`) && api(`/pay-periods/${p.Id}/lock`, { method: 'POST' }).then(reload, setError);

  async function addAdjustment(event) {
    event.preventDefault();
    setError(null);
    try {
      await api('/adjustments', {
        method: 'POST',
        body: { payPeriodId: Number(adjustment.payPeriodId), memberId: Number(adjustment.memberId), hours: Number(adjustment.hours || 0), amount: Number(adjustment.amount), reason: adjustment.reason },
      });
      setAdjustment({ payPeriodId: '', memberId: '', hours: '0', amount: '', reason: '' });
    } catch (e) {
      setError(e);
    }
  }

  return (
    <div>
      <form className="card row" onSubmit={create}>
        <label>Week starting (Monday)<input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
        <button>Add pay period</button>
      </form>
      {error && <p className="error">{errorText(error)}</p>}
      <table className="card">
        <thead><tr><th>From</th><th>To</th><th>Status</th><th /></tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.Id}>
              <td>{p.StartDate}</td><td>{p.EndDate}</td><td>{p.Status}</td>
              <td>{p.Status === 'Open' && <button className="secondary" onClick={() => lock(p)}>Lock</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="card stack" onSubmit={addAdjustment}>
        <h3>Correction to a locked period</h3>
        <div className="row">
          <label>Pay period
            <select value={adjustment.payPeriodId} onChange={(e) => setAdjustment({ ...adjustment, payPeriodId: e.target.value })} required>
              <option value="">Choose</option>
              {items.filter((p) => p.Status === 'Locked').map((p) => <option key={p.Id} value={p.Id}>{p.StartDate} to {p.EndDate}</option>)}
            </select>
          </label>
          <label>Member
            <select value={adjustment.memberId} onChange={(e) => setAdjustment({ ...adjustment, memberId: e.target.value })} required>
              <option value="">Choose</option>
              {members.map((m) => <option key={m.Id} value={m.Id}>{m.FirstName} {m.LastName}</option>)}
            </select>
          </label>
          <label>Hours<input type="number" step="0.25" value={adjustment.hours} onChange={(e) => setAdjustment({ ...adjustment, hours: e.target.value })} /></label>
          <label>Amount ($)<input type="number" step="0.01" value={adjustment.amount} onChange={(e) => setAdjustment({ ...adjustment, amount: e.target.value })} required /></label>
        </div>
        <label>Reason<input value={adjustment.reason} onChange={(e) => setAdjustment({ ...adjustment, reason: e.target.value })} required /></label>
        <div><button>Record adjustment</button></div>
      </form>
    </div>
  );
}
