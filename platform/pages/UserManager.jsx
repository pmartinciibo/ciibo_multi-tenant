import React, { useEffect, useState } from 'react';
import { api, errorText } from './api.js';

// Lists a tenant's users and creates new ones. Used by the admin section (any tenant)
// and by the tenant's own Users page (that tenant only); only the API base differs.
export function UserManager({ apiBase, rolesUrl }) {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [form, setForm] = useState({ email: '', phone: '', roleIds: [], invite: 'Email' });
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');

  async function load() {
    try {
      const [userData, roleData] = await Promise.all([api(`${apiBase}?pageSize=100`), api(rolesUrl)]);
      setUsers(userData.items);
      setRoles(roleData.items);
    } catch (e) {
      setError(e);
    }
  }
  useEffect(() => {
    load();
  }, [apiBase]);

  const toggleRole = (id) =>
    setForm((f) => ({ ...f, roleIds: f.roleIds.includes(id) ? f.roleIds.filter((r) => r !== id) : [...f.roleIds, id] }));

  async function create(event) {
    event.preventDefault();
    setError(null);
    try {
      await api(apiBase, { method: 'POST', body: { ...form, email: form.email || null, phone: form.phone || null } });
      setForm({ email: '', phone: '', roleIds: [], invite: 'Email' });
      setNotice('User created.');
      load();
    } catch (e) {
      setError(e);
    }
  }

  async function update(user, body) {
    setError(null);
    try {
      await api(`${apiBase}/${user.Id}`, { method: 'PUT', body });
      load();
    } catch (e) {
      setError(e);
    }
  }

  async function invite(user, channel) {
    setError(null);
    try {
      await api(`${apiBase}/${user.Id}/invite`, { method: 'POST', body: { invite: channel } });
      setNotice('Invitation sent.');
    } catch (e) {
      setError(e);
    }
  }

  return (
    <div>
      <form className="card stack" onSubmit={create}>
        <h3>New user</h3>
        <div className="row">
          <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label>Mobile<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <label>
            Invite by
            <select value={form.invite} onChange={(e) => setForm({ ...form, invite: e.target.value })}>
              <option value="Email">Email</option>
              <option value="Text">Text</option>
              <option value="None">None</option>
            </select>
          </label>
        </div>
        <div className="row">
          {roles.map((role) => (
            <label key={role.Id} style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
              <input type="checkbox" checked={form.roleIds.includes(role.Id)} onChange={() => toggleRole(role.Id)} />
              {role.Name}
            </label>
          ))}
        </div>
        <div><button>Create user</button></div>
      </form>
      {error && <p className="error">{errorText(error)}</p>}
      {notice && <p className="ok">{notice}</p>}
      <table className="card">
        <thead>
          <tr><th>Email</th><th>Mobile</th><th>Status</th><th>Roles</th><th /></tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.Id}>
              <td>{user.EmailAddress || '—'}</td>
              <td>{user.PhoneNumber || '—'}</td>
              <td>{user.Status}{user.IsPlatformManaged ? ' (platform)' : ''}</td>
              <td>
                {roles.map((role) => {
                  const has = user.Roles.some((r) => r.Id === role.Id);
                  const next = has ? user.Roles.filter((r) => r.Id !== role.Id).map((r) => r.Id) : [...user.Roles.map((r) => r.Id), role.Id];
                  return (
                    <label key={role.Id} style={{ display: 'inline-flex', gap: '0.25rem', marginRight: '0.6rem' }}>
                      <input type="checkbox" checked={has} onChange={() => update(user, { roleIds: next })} />
                      {role.Name}
                    </label>
                  );
                })}
              </td>
              <td className="row">
                {user.Status !== 'Disabled' ? (
                  <button className="secondary" onClick={() => update(user, { status: 'Disabled' })}>Disable</button>
                ) : (
                  <button className="secondary" onClick={() => update(user, { status: 'Active' })}>Enable</button>
                )}
                {user.EmailAddress && <button className="secondary" onClick={() => invite(user, 'Email')}>Email invite</button>}
                {user.PhoneNumber && <button className="secondary" onClick={() => invite(user, 'Text')}>Text invite</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
