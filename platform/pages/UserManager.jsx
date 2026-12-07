import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { confirmDialog, FormDialog } from './ui/Dialog.jsx';
import { DataList } from './ui/DataList.jsx';
import { CheckGroup, Field } from './ui/fields.jsx';
import { useMessages } from './ui/feedback.jsx';
import { dateTime } from './ui/format.js';
import { StatusBadge } from './ui/layout.jsx';

const nameOf = (user) => user.EmailAddress || user.PhoneNumber || `User ${user.Id}`;

// A tenant's users: list, add, edit, enable or disable, invite. Used by the tenant's own Users page
// and by the admin section (any tenant); only the API base differs. openHref(user), when given,
// adds an Open action that leads to the user's own page.
export function UserManager({ apiBase, rolesUrl, openHref }) {
  const [roles, setRoles] = useState([]);
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'edit' | 'invite', ... }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const reload = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    api(rolesUrl).then((data) => setRoles(data.items), notify.error);
  }, [rolesUrl]);
  const roleOptions = roles.map((role) => ({ value: role.Id, label: role.Name }));

  async function save() {
    const { kind, form, user } = dialog;
    const contact = { email: form.email || null, phone: form.phone || null };
    if (kind === 'add') {
      await api(apiBase, { method: 'POST', body: { ...contact, roleIds: form.roleIds, invite: form.invite } });
      notify.success(form.invite === 'None' ? 'User added.' : `User added and invited by ${form.invite === 'Text' ? 'text' : 'email'}.`);
    } else {
      const body = { ...contact };
      // Send roles only when they changed: the server checks who may grant Owner whenever roles are sent.
      const before = user.Roles.map((r) => r.Id).sort().join(',');
      if ([...form.roleIds].sort().join(',') !== before) body.roleIds = form.roleIds;
      await api(`${apiBase}/${user.Id}`, { method: 'PUT', body });
      notify.success(`${nameOf({ EmailAddress: contact.email, PhoneNumber: contact.phone, Id: user.Id })} saved.`);
    }
    reload();
  }

  async function invite() {
    const { user, form } = dialog;
    await api(`${apiBase}/${user.Id}/invite`, { method: 'POST', body: { invite: form.invite } });
    notify.success(`Invitation sent to ${nameOf(user)} by ${form.invite === 'Text' ? 'text' : 'email'}.`);
  }

  async function setStatus(user, status) {
    if (status === 'Disabled') {
      const ok = await confirmDialog({
        title: 'Disable user',
        message: `Disable ${nameOf(user)}? They are signed out now and cannot sign in until you enable them again.`,
        confirmLabel: 'Disable',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await api(`${apiBase}/${user.Id}`, { method: 'PUT', body: { status } });
      notify.success(`${nameOf(user)} ${status === 'Disabled' ? 'disabled' : 'enabled'}.`);
      reload();
    } catch (e) {
      notify.error(e);
    }
  }

  const form = dialog?.form;
  const setForm = (patch) => setDialog((d) => ({ ...d, form: { ...d.form, ...patch } }));

  return (
    <>
      {messages}
      <DataList
        load={(query) => api(apiBase, { query })}
        reloadKey={reloadKey}
        noun={['user', 'users']}
        searchPlaceholder="Search email, mobile or ID"
        defaultSort={{ key: 'email', dir: 'asc' }}
        filters={[{ key: 'status', label: 'Status', options: [['', 'All'], ['Active', 'Active'], ['Invited', 'Invited'], ['Disabled', 'Disabled']] }]}
        toolbarEnd={
          <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'add', form: { email: '', phone: '', roleIds: [], invite: 'Email' } })}>
            + Add user
          </button>
        }
        columns={[
          { key: 'email', label: 'Email', render: (u) => u.EmailAddress || '—', card: 'title' },
          { key: 'phone', label: 'Mobile', render: (u) => u.PhoneNumber || '—' },
          { key: 'roles', label: 'Roles', render: (u) => u.Roles.map((r) => r.Name).join(', ') || '—' },
          { key: 'status', label: 'Status', render: (u) => <>{<StatusBadge value={u.Status} />}{u.IsPlatformManaged ? <span className="muted"> platform</span> : null}</> },
          { key: 'createdAt', label: 'Added', render: (u) => dateTime(u.CreatedAt), className: 'num' },
        ]}
        actions={(user) => (
          <>
            {openHref && <a className="btn btn-sm btn-secondary" href={openHref(user)}>Open</a>}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setDialog({ kind: 'edit', user, form: { email: user.EmailAddress || '', phone: user.PhoneNumber || '', roleIds: user.Roles.map((r) => r.Id) } })}
            >
              Edit
            </button>
            {user.Status === 'Disabled' ? (
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setStatus(user, 'Active')}>Enable</button>
            ) : (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => setStatus(user, 'Disabled')}>Disable</button>
            )}
            {user.Status !== 'Disabled' && (user.EmailAddress || user.PhoneNumber) && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setDialog({ kind: 'invite', user, form: { invite: user.EmailAddress ? 'Email' : 'Text' } })}>
                Invite
              </button>
            )}
          </>
        )}
      />

      {dialog && dialog.kind !== 'invite' && (
        <FormDialog
          title={dialog.kind === 'add' ? 'New user' : `Edit user #${dialog.user.Id}`}
          submitLabel={dialog.kind === 'add' ? 'Add user' : 'Save'}
          onSave={save}
          onClose={() => setDialog(null)}
        >
          <div className="form-grid">
            <Field label="Email" hint="Keep an email address, a mobile number, or both.">
              <input type="email" value={form.email} onChange={(e) => setForm({ email: e.target.value })} autoComplete="off" />
            </Field>
            <Field label="Mobile">
              <input type="tel" value={form.phone} onChange={(e) => setForm({ phone: e.target.value })} autoComplete="off" />
            </Field>
            {dialog.kind === 'add' && (
              <Field label="Invite by">
                <select value={form.invite} onChange={(e) => setForm({ invite: e.target.value })}>
                  <option value="Email">Email</option>
                  <option value="Text">Text</option>
                  <option value="None">Don't invite yet</option>
                </select>
              </Field>
            )}
            <CheckGroup label="Roles" options={roleOptions} selected={form.roleIds} onChange={(roleIds) => setForm({ roleIds })} columns />
          </div>
        </FormDialog>
      )}

      {dialog?.kind === 'invite' && (
        <FormDialog title={`Invite ${nameOf(dialog.user)}`} submitLabel="Send invitation" size="confirm" onSave={invite} onClose={() => setDialog(null)}>
          <p className="modal-message">Sends a single-use sign-in link that expires in 24 hours.</p>
          <div className="form-stack" style={{ marginTop: 12 }}>
            <Field label="Send by">
              <select value={form.invite} onChange={(e) => setForm({ invite: e.target.value })}>
                {dialog.user.EmailAddress && <option value="Email">Email to {dialog.user.EmailAddress}</option>}
                {dialog.user.PhoneNumber && <option value="Text">Text to {dialog.user.PhoneNumber}</option>}
              </select>
            </Field>
          </div>
        </FormDialog>
      )}
    </>
  );
}
