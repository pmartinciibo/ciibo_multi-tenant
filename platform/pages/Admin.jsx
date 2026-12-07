import React, { useEffect, useState } from 'react';
import { api, errorText } from './api.js';
import { UserManager } from './UserManager.jsx';

const ADMIN = '/api/v1/platform/admin';

function useLoad(url, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = () => url && api(url).then(setData, setError);
  useEffect(() => {
    reload();
  }, deps);
  return { data, error, reload };
}

function Applications() {
  const { data, error, reload } = useLoad(`${ADMIN}/applications`);
  const [form, setForm] = useState({ Name: '', Slug: '', DefaultUrl: '', SecondaryUrl: '', FolderIdentifier: '' });
  const [failure, setFailure] = useState(null);

  async function register(event) {
    event.preventDefault();
    setFailure(null);
    try {
      await api(`${ADMIN}/applications`, { method: 'POST', body: { ...form, SecondaryUrl: form.SecondaryUrl || null } });
      setForm({ Name: '', Slug: '', DefaultUrl: '', SecondaryUrl: '', FolderIdentifier: '' });
      reload();
    } catch (e) {
      setFailure(e);
    }
  }

  async function toggle(app) {
    await api(`${ADMIN}/applications/${app.Id}`, { method: 'PUT', body: { Status: app.Status === 'Enabled' ? 'Disabled' : 'Enabled' } }).catch(setFailure);
    reload();
  }

  return (
    <div>
      <form className="card stack" onSubmit={register}>
        <h3>Register an application</h3>
        <p className="muted">The folder apps/&lt;folder&gt;/ must already exist. Owner and ManageUsers roles are seeded, plus the roles in its manifest.</p>
        <div className="row">
          {['Name', 'Slug', 'DefaultUrl', 'SecondaryUrl', 'FolderIdentifier'].map((key) => (
            <label key={key}>{key}<input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} required={key !== 'SecondaryUrl'} /></label>
          ))}
          <button>Register</button>
        </div>
      </form>
      {(error || failure) && <p className="error">{errorText(error || failure)}</p>}
      <table className="card">
        <thead><tr><th>Name</th><th>Slug</th><th>Default URL</th><th>Secondary URL</th><th>Folder</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data?.items.map((app) => (
            <tr key={app.Id}>
              <td>{app.Name}</td><td>{app.Slug}</td><td>{app.DefaultUrl}</td><td>{app.SecondaryUrl || '—'}</td><td>{app.FolderIdentifier}</td><td>{app.Status}</td>
              <td><button className="secondary" onClick={() => toggle(app)}>{app.Status === 'Enabled' ? 'Disable' : 'Enable'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tenants({ applications }) {
  const [applicationId, setApplicationId] = useState('');
  const { data, reload } = useLoad(applicationId ? `${ADMIN}/tenants?applicationId=${applicationId}` : null, [applicationId]);
  const [selected, setSelected] = useState(null);
  const [failure, setFailure] = useState(null);
  const empty = { Name: '', Slug: '', StateCode: '', PaymentTier: 'Free', MonthlyPaymentCharge: '0.00', CurrencyCode: 'USD', email: '', phone: '', Invite: 'Email' };
  const [form, setForm] = useState(empty);

  useEffect(() => {
    if (!applicationId && applications?.length) setApplicationId(String(applications[0].Id));
  }, [applications]);

  async function create(event) {
    event.preventDefault();
    setFailure(null);
    try {
      await api(`${ADMIN}/tenants`, {
        method: 'POST',
        body: {
          ApplicationId: Number(applicationId),
          Name: form.Name,
          Slug: form.Slug,
          StateCode: form.StateCode,
          PaymentTier: form.PaymentTier,
          MonthlyPaymentCharge: Number(form.MonthlyPaymentCharge),
          CurrencyCode: form.CurrencyCode,
          Owner: { email: form.email || null, phone: form.phone || null },
          Invite: form.Invite,
        },
      });
      setForm(empty);
      reload();
    } catch (e) {
      setFailure(e);
    }
  }

  async function setStatus(tenant, Status) {
    await api(`${ADMIN}/tenants/${tenant.Id}`, { method: 'PUT', body: { Status } }).catch(setFailure);
    reload();
  }

  async function uploadLogo(tenant, file) {
    const formData = new FormData();
    formData.append('logo', file);
    await api(`${ADMIN}/tenants/${tenant.Id}/logo`, { method: 'POST', form: formData }).catch(setFailure);
    reload();
  }

  return (
    <div>
      <label>
        Application
        <select value={applicationId} onChange={(e) => setApplicationId(e.target.value)}>
          {applications?.map((app) => <option key={app.Id} value={app.Id}>{app.Name}</option>)}
        </select>
      </label>
      <form className="card stack" onSubmit={create}>
        <h3>New tenant and its Owner</h3>
        <div className="row">
          <label>Name<input value={form.Name} onChange={(e) => setForm({ ...form, Name: e.target.value })} required /></label>
          <label>Slug<input value={form.Slug} onChange={(e) => setForm({ ...form, Slug: e.target.value })} required /></label>
          <label>State<input value={form.StateCode} maxLength={2} onChange={(e) => setForm({ ...form, StateCode: e.target.value })} required /></label>
          <label>Tier<select value={form.PaymentTier} onChange={(e) => setForm({ ...form, PaymentTier: e.target.value })}><option>Free</option><option>Paid</option></select></label>
          <label>Monthly charge<input type="number" step="0.01" value={form.MonthlyPaymentCharge} onChange={(e) => setForm({ ...form, MonthlyPaymentCharge: e.target.value })} /></label>
          <label>Currency<input value={form.CurrencyCode} maxLength={3} onChange={(e) => setForm({ ...form, CurrencyCode: e.target.value })} /></label>
        </div>
        <div className="row">
          <label>Owner email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label>Owner mobile<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <label>Invite by<select value={form.Invite} onChange={(e) => setForm({ ...form, Invite: e.target.value })}><option>Email</option><option>Text</option><option>None</option></select></label>
          <button>Create tenant</button>
        </div>
      </form>
      {failure && <p className="error">{errorText(failure)}</p>}
      <table className="card">
        <thead><tr><th>Name</th><th>Slug</th><th>State</th><th>Tier</th><th>Status</th><th>Logo</th><th /></tr></thead>
        <tbody>
          {data?.items.map((tenant) => (
            <tr key={tenant.Id}>
              <td>{tenant.Name}</td><td>{tenant.Slug}</td><td>{tenant.StateCode}</td>
              <td>{tenant.PaymentTier} {tenant.MonthlyPaymentCharge} {tenant.CurrencyCode}</td><td>{tenant.Status}</td>
              <td><input type="file" accept="image/*" onChange={(e) => e.target.files[0] && uploadLogo(tenant, e.target.files[0])} /></td>
              <td className="row">
                {['Enabled', 'Suspended', 'Disabled'].filter((s) => s !== tenant.Status).map((s) => (
                  <button key={s} className="secondary" onClick={() => setStatus(tenant, s)}>{s === 'Enabled' ? 'Enable' : s === 'Suspended' ? 'Suspend' : 'Disable'}</button>
                ))}
                <button className="secondary" onClick={() => setSelected(tenant)}>Users</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {selected && (
        <div className="card">
          <h3>Users of {selected.Name}</h3>
          <UserManager apiBase={`${ADMIN}/tenants/${selected.Id}/users`} rolesUrl={`${ADMIN}/applications/${selected.ApplicationId}/roles`} />
        </div>
      )}
    </div>
  );
}

function Roles({ applications }) {
  const [applicationId, setApplicationId] = useState('');
  const { data, reload } = useLoad(applicationId ? `${ADMIN}/applications/${applicationId}/roles` : null, [applicationId]);
  const [failure, setFailure] = useState(null);

  useEffect(() => {
    if (!applicationId && applications?.length) setApplicationId(String(applications[0].Id));
  }, [applications]);

  async function toggleRight(role, value) {
    setFailure(null);
    await api(`${ADMIN}/roles/${role.Id}`, { method: 'PUT', body: { Rights: Number(role.Rights) ^ value } }).catch(setFailure);
    reload();
  }

  return (
    <div>
      <label>
        Application
        <select value={applicationId} onChange={(e) => setApplicationId(e.target.value)}>
          {applications?.map((app) => <option key={app.Id} value={app.Id}>{app.Name}</option>)}
        </select>
      </label>
      {failure && <p className="error">{errorText(failure)}</p>}
      <table className="card">
        <thead><tr><th>Role</th>{data?.rights.map((right) => <th key={right.value}>{right.name} ({right.value})</th>)}</tr></thead>
        <tbody>
          {data?.items.map((role) => (
            <tr key={role.Id}>
              <td>{role.Name}</td>
              {data.rights.map((right) => (
                <td key={right.value}><input type="checkbox" checked={(Number(role.Rights) & right.value) !== 0} onChange={() => toggleRight(role, right.value)} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RootUsers() {
  const { data, reload } = useLoad(`${ADMIN}/root-users`);
  const [form, setForm] = useState({ email: '', phone: '' });
  const [failure, setFailure] = useState(null);

  async function create(event) {
    event.preventDefault();
    setFailure(null);
    try {
      await api(`${ADMIN}/root-users`, { method: 'POST', body: { email: form.email || null, phone: form.phone || null } });
      setForm({ email: '', phone: '' });
      reload();
    } catch (e) {
      setFailure(e);
    }
  }

  const act = (promise) => promise.catch(setFailure).finally(reload);

  return (
    <div>
      <form className="card row" onSubmit={create}>
        <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
        <label>Mobile<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        <button>Add root user</button>
      </form>
      {failure && <p className="error">{errorText(failure)}</p>}
      <table className="card">
        <thead><tr><th>Email</th><th>Mobile</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data?.items.map((user) => (
            <tr key={user.Id}>
              <td>{user.EmailAddress || '—'}</td><td>{user.PhoneNumber || '—'}</td><td>{user.Status}</td>
              <td className="row">
                <button className="secondary" onClick={() => act(api(`${ADMIN}/root-users/${user.Id}`, { method: 'PUT', body: { status: user.Status === 'Disabled' ? 'Active' : 'Disabled' } }))}>
                  {user.Status === 'Disabled' ? 'Enable' : 'Disable'}
                </button>
                <button className="danger" onClick={() => window.confirm('Remove this root user?') && act(api(`${ADMIN}/root-users/${user.Id}`, { method: 'DELETE' }))}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The admin section on the root host: root users, applications, tenants and roles.
export function Admin() {
  const [tab, setTab] = useState('tenants');
  const { data: apps } = useLoad(`${ADMIN}/applications`, [tab]);
  const tabs = { tenants: 'Tenants', applications: 'Applications', roles: 'Roles', root: 'Root users' };
  return (
    <div>
      <h1>Administration</h1>
      <div className="tabs">
        {Object.entries(tabs).map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === 'applications' && <Applications />}
      {tab === 'tenants' && <Tenants applications={apps?.items} />}
      {tab === 'roles' && <Roles applications={apps?.items} />}
      {tab === 'root' && <RootUsers />}
    </div>
  );
}
