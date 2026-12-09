import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { UserManager } from './UserManager.jsx';
import { confirmDialog, FormDialog } from './ui/Dialog.jsx';
import { DataList } from './ui/DataList.jsx';
import { CheckGroup, Field, MoneyInput, StateInput } from './ui/fields.jsx';
import { ErrorMessage, Loading, useMessages, withWait } from './ui/feedback.jsx';
import { count, dateTime, money } from './ui/format.js';
import { Crumbs, Details, Panel, SectionButton, SectionGroup, SectionRow, setBackLabel, setHeading, StatusBadge } from './ui/layout.jsx';

// The root admin section: a dashboard hub and one page per list or record, each at its own URL
// (the server serves this bundle for every admin path). Editing always happens in a dialog.

const ADMIN = '/api/v1/platform/admin';

// Loads one record (or any JSON) and reloads it on demand.
function useRecord(url) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = () => api(url).then(setData, setError);
  useEffect(() => {
    reload();
  }, [url]);
  return { data, error, reload, setData };
}

const userName = (user) => user.EmailAddress || user.PhoneNumber || `User ${user.Id}`;

// Page URLs: a hierarchy under the dashboard, so every record is named by its path, never a query string.
const paths = {
  application: (a) => `/applications/${a}`,
  tenant: (a, t) => `/applications/${a}/tenants/${t}`,
  user: (a, t, u) => `/applications/${a}/tenants/${t}/users/${u}`,
};

// Loads the records a path names (application, then tenant, then user) and checks that each belongs
// to the one above it, so /applications/1/tenants/9 is not found when tenant 9 is another application's.
function usePathRecords({ applicationId, tenantId, userId }) {
  const [records, setRecords] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    const load = async () => {
      const found = {};
      if (applicationId) found.application = await api(`${ADMIN}/applications/${applicationId}`);
      if (tenantId) {
        found.tenant = await api(`${ADMIN}/tenants/${tenantId}`);
        if (String(found.tenant.ApplicationId) !== String(applicationId)) throw new Error('This tenant does not belong to that application.');
      }
      if (userId) found.user = await api(`${ADMIN}/tenants/${tenantId}/users/${userId}`);
      setRecords(found);
    };
    load().catch(setError);
  }, [applicationId, tenantId, userId]);
  const update = (key) => (value) => setRecords((current) => ({ ...current, [key]: value }));
  return { ...(records || {}), loaded: !!records, error, setApplication: update('application'), setTenant: update('tenant'), setUser: update('user') };
}

// Breadcrumbs from the dashboard down to the page: one crumb per level of the path, then `last`
// (a child list such as 'Tenants'), which is the only crumb without a link.
function trail({ application, tenant, user }, last) {
  const items = [['Dashboard', '/']];
  if (application) {
    // An application has no page of its own: its name is plain text, its lists hang off it.
    items.push(['Applications', '/applications'], [application.Name]);
  }
  if (tenant) {
    items.push(['Tenants', `${paths.application(application.Id)}/tenants`], [tenant.Name, paths.tenant(application.Id, tenant.Id)]);
  }
  if (user) {
    items.push(['Users', `${paths.tenant(application.Id, tenant.Id)}/users`], [userName(user), paths.user(application.Id, tenant.Id, user.Id)]);
  }
  if (last) items.push([last]);
  else items[items.length - 1] = [items[items.length - 1][0]];
  return items;
}

// Shows the error or a spinner until the path's records load; otherwise renders the page.
function PathPage({ records, children }) {
  if (records.error) return <Panel><ErrorMessage error={records.error} /></Panel>;
  if (!records.loaded) return <Panel><Loading /></Panel>;
  return children();
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function AdminDashboard() {
  return (
    <SectionRow>
      <SectionGroup title="Manage">
        <SectionButton href="/settings">Settings</SectionButton>
        <SectionButton href="/root-users">Root Users</SectionButton>
        <SectionButton href="/applications">Applications</SectionButton>
      </SectionGroup>
    </SectionRow>
  );
}

// ---------------------------------------------------------------------------
// Settings at one level: platform (/settings), application, tenant or user (…/settings under its path)
// ---------------------------------------------------------------------------

function SettingsPage(ids) {
  const records = usePathRecords(ids);
  const { application, tenant, user } = records;
  useEffect(() => {
    if (!records.loaded) return;
    const what = user ? userName(user) : tenant?.Name || application?.Name || 'Platform';
    setHeading(`${what} settings`);
    // The parent of a tenant's or user's settings is that record's own page.
    if (user) setBackLabel(userName(user));
    else if (tenant) setBackLabel(tenant.Name);
  }, [records.loaded]);
  return <PathPage records={records}>{() => <SettingsList records={records} />}</PathPage>;
}

function SettingsList({ records }) {
  const level = { applicationId: records.application?.Id || null, tenantId: records.tenant?.Id || null, userId: records.user?.Id || null };
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'edit', name, value }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const crumbs = trail(records, 'Settings');

  async function save() {
    await api(`${ADMIN}/settings`, { method: 'PUT', body: { ...level, name: dialog.name, value: dialog.value } });
    notify.success(`${dialog.name} saved.`);
    setReloadKey((k) => k + 1);
  }

  async function remove(setting) {
    const ok = await confirmDialog({ title: 'Delete setting', message: `Delete the setting ${setting.Name}? Anything that reads it falls back to the level above.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await api(`${ADMIN}/settings`, { method: 'DELETE', body: { ...level, name: setting.Name } });
      notify.success(`${setting.Name} deleted.`);
      setReloadKey((k) => k + 1);
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <Panel>
      <Crumbs items={crumbs} />
      {messages}
      <DataList
        load={(query) => api(`${ADMIN}/settings`, { query: { ...level, ...query } })}
        reloadKey={reloadKey}
        noun={['setting', 'settings']}
        searchPlaceholder="Search name or value"
        defaultSort={{ key: 'name', dir: 'asc' }}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'add', name: '', value: '' })}>+ Add setting</button>}
        columns={[
          { key: 'name', label: 'Name', render: (s) => <span className="mono">{s.Name}</span>, card: 'title' },
          { key: 'value', label: 'Value', render: (s) => (s.Value === '' ? <span className="faint">(empty)</span> : s.Value), className: 'wrap' },
          { key: 'updatedAt', label: 'Updated', render: (s) => dateTime(s.UpdatedAt), className: 'num' },
        ]}
        actions={(s) => (
          <>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ kind: 'edit', name: s.Name, value: s.Value })}>Edit</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(s)}>Delete</button>
          </>
        )}
      />
      {dialog && (
        <FormDialog title={dialog.kind === 'add' ? 'New setting' : `Edit ${dialog.name}`} submitLabel={dialog.kind === 'add' ? 'Add setting' : 'Save'} onSave={save} onClose={() => setDialog(null)}>
          <div className="form-stack">
            {dialog.kind === 'add' && (
              <Field label="Name" hint="Start with a letter; use letters, numbers, dot, dash or underscore.">
                <input type="text" className="mono" value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} required maxLength={100} />
              </Field>
            )}
            <Field label="Value">
              <textarea rows={5} value={dialog.value} onChange={(e) => setDialog({ ...dialog, value: e.target.value })} maxLength={65000} />
            </Field>
          </div>
        </FormDialog>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Root users
// ---------------------------------------------------------------------------

function RootUsersPage() {
  const [dialog, setDialog] = useState(null); // { user?, email, phone }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const reload = () => setReloadKey((k) => k + 1);

  async function save() {
    const body = { email: dialog.email || null, phone: dialog.phone || null };
    if (dialog.user) await api(`${ADMIN}/root-users/${dialog.user.Id}`, { method: 'PUT', body });
    else await api(`${ADMIN}/root-users`, { method: 'POST', body });
    notify.success(dialog.user ? 'Root user saved.' : 'Root user added.');
    reload();
  }

  async function act(user, kind) {
    const name = userName(user);
    const questions = {
      Disabled: { title: 'Disable root user', message: `Disable ${name}? They are signed out now and cannot sign in until you enable them again.`, confirmLabel: 'Disable', danger: true },
      Remove: { title: 'Remove root user', message: `Remove ${name} permanently? They will no longer be able to sign in. This cannot be undone.`, confirmLabel: 'Remove', danger: true },
    };
    if (questions[kind] && !(await confirmDialog(questions[kind]))) return;
    try {
      if (kind === 'Remove') await api(`${ADMIN}/root-users/${user.Id}`, { method: 'DELETE' });
      else await api(`${ADMIN}/root-users/${user.Id}`, { method: 'PUT', body: { status: kind } });
      notify.success(`${name} ${kind === 'Remove' ? 'removed' : kind === 'Disabled' ? 'disabled' : 'enabled'}.`);
      reload();
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <Panel>
      <Crumbs items={trail({}, 'Root users')} />
      {messages}
      <DataList
        load={(query) => api(`${ADMIN}/root-users`, { query })}
        reloadKey={reloadKey}
        noun={['root user', 'root users']}
        searchPlaceholder="Search email, mobile or ID"
        defaultSort={{ key: 'email', dir: 'asc' }}
        filters={[{ key: 'status', label: 'Status', options: [['', 'All'], ['Active', 'Active'], ['Disabled', 'Disabled']] }]}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({ email: '', phone: '' })}>+ Add root user</button>}
        columns={[
          { key: 'email', label: 'Email', render: (u) => u.EmailAddress || '—', card: 'title' },
          { key: 'phone', label: 'Mobile', render: (u) => u.PhoneNumber || '—' },
          { key: 'status', label: 'Status', render: (u) => <StatusBadge value={u.Status} /> },
          { key: 'createdAt', label: 'Added', render: (u) => dateTime(u.CreatedAt), className: 'num' },
        ]}
        actions={(u) => (
          <>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ user: u, email: u.EmailAddress || '', phone: u.PhoneNumber || '' })}>Edit</button>
            {u.Status === 'Disabled'
              ? <button type="button" className="btn btn-sm btn-secondary" onClick={() => act(u, 'Active')}>Enable</button>
              : <button type="button" className="btn btn-sm btn-secondary" onClick={() => act(u, 'Disabled')}>Disable</button>}
            <button type="button" className="btn btn-sm btn-danger" onClick={() => act(u, 'Remove')}>Remove</button>
          </>
        )}
      />
      {dialog && (
        <FormDialog title={dialog.user ? `Edit root user #${dialog.user.Id}` : 'New root user'} submitLabel={dialog.user ? 'Save' : 'Add root user'} onSave={save} onClose={() => setDialog(null)}>
          <div className="form-grid">
            <Field label="Email" hint="Keep an email address, a mobile number, or both.">
              <input type="email" value={dialog.email} onChange={(e) => setDialog({ ...dialog, email: e.target.value })} autoComplete="off" />
            </Field>
            <Field label="Mobile">
              <input type="tel" value={dialog.phone} onChange={(e) => setDialog({ ...dialog, phone: e.target.value })} autoComplete="off" />
            </Field>
          </div>
        </FormDialog>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

// Registers an application (no application given) or edits one. onSaved(application) runs after saving.
function ApplicationDialog({ application, onSaved, onClose }) {
  const [form, setForm] = useState(
    application
      ? { Name: application.Name, DefaultUrl: application.DefaultUrl, SecondaryUrl: application.SecondaryUrl || '', Status: application.Status }
      : { Name: '', Slug: '', DefaultUrl: '', SecondaryUrl: '', FolderIdentifier: '', Status: 'Enabled' },
  );
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save() {
    const body = { ...form, SecondaryUrl: form.SecondaryUrl || null };
    onSaved(application
      ? await api(`${ADMIN}/applications/${application.Id}`, { method: 'PUT', body })
      : await api(`${ADMIN}/applications`, { method: 'POST', body }));
  }

  return (
    <FormDialog title={application ? `Edit ${application.Name}` : 'New application'} submitLabel={application ? 'Save' : 'Register'} onSave={save} onClose={onClose}>
      {!application && <p className="muted" style={{ marginBottom: 12 }}>The folder apps/&lt;folder&gt;/ must already exist. Owner and ManageUsers roles are added, plus the roles in its manifest.</p>}
      <div className="form-grid">
        <Field label="Name"><input type="text" value={form.Name} onChange={set('Name')} required maxLength={100} /></Field>
        <Field label="Status">
          <select value={form.Status} onChange={set('Status')}><option>Enabled</option><option>Disabled</option></select>
        </Field>
        {!application && <Field label="Slug" hint="Lowercase letters, numbers and hyphens. Fixed once registered."><input type="text" value={form.Slug} onChange={set('Slug')} required /></Field>}
        {!application && <Field label="Folder" hint="apps/<folder>/. Fixed once registered."><input type="text" value={form.FolderIdentifier} onChange={set('FolderIdentifier')} required /></Field>}
        <Field label="Default URL" hint="A host name, such as crewline.ciibo.com."><input type="text" value={form.DefaultUrl} onChange={set('DefaultUrl')} required /></Field>
        <Field label="Secondary URL"><input type="text" value={form.SecondaryUrl} onChange={set('SecondaryUrl')} /></Field>
      </div>
    </FormDialog>
  );
}

function ApplicationsPage() {
  const [dialog, setDialog] = useState(null); // { application? }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();

  return (
    <Panel>
      <Crumbs items={trail({}, 'Applications')} />
      {messages}
      <DataList
        load={(query) => api(`${ADMIN}/applications`, { query })}
        reloadKey={reloadKey}
        noun={['application', 'applications']}
        searchPlaceholder="Search name, slug, URL or ID"
        defaultSort={{ key: 'name', dir: 'asc' }}
        filters={[{ key: 'status', label: 'Status', options: [['', 'All'], ['Enabled', 'Enabled'], ['Disabled', 'Disabled']] }]}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({})}>+ Add application</button>}
        columns={[
          { key: 'name', label: 'Name', field: 'Name', card: 'title' },
          { key: 'slug', label: 'Slug', render: (a) => <span className="mono">{a.Slug}</span> },
          { key: 'defaultUrl', label: 'Default URL', field: 'DefaultUrl' },
          { key: 'secondaryUrl', label: 'Secondary URL', render: (a) => a.SecondaryUrl || '—' },
          { key: 'folder', label: 'Folder', render: (a) => <span className="mono">apps/{a.FolderIdentifier}</span> },
          { key: 'status', label: 'Status', render: (a) => <StatusBadge value={a.Status} /> },
        ]}
        actions={(a) => (
          <>
            <a className="btn btn-sm btn-secondary" href={`${paths.application(a.Id)}/settings`}>Settings ({count(a.SettingCount)})</a>
            <a className="btn btn-sm btn-secondary" href={`${paths.application(a.Id)}/roles`}>Roles ({count(a.RoleCount)})</a>
            <a className="btn btn-sm btn-secondary" href={`${paths.application(a.Id)}/tenants`}>Tenants ({count(a.TenantCount)})</a>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ application: a })}>Edit</button>
          </>
        )}
      />
      {dialog && (
        <ApplicationDialog
          application={dialog.application}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            notify.success(`${saved.Name} ${dialog.application ? 'saved' : 'registered'}.`);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </Panel>
  );
}

function RolesPage({ applicationId }) {
  const { data: app } = useRecord(`${ADMIN}/applications/${applicationId}`);
  const { data, error, reload } = useRecord(`${ADMIN}/applications/${applicationId}/roles`);
  const [editing, setEditing] = useState(null); // { role, rights: number[], status }
  const [messages, notify] = useMessages();
  // A block body: an effect may return only a cleanup function. Returning `app && …` gave React null to
  // call as the cleanup when app loaded, which crashed the whole page.
  useEffect(() => {
    if (app) setHeading(`${app.Name} roles`);
  }, [app]);

  const rightsOf = (role) => data.rights.filter((r) => (Number(role.Rights) & r.value) !== 0).map((r) => r.name).join(', ') || '—';

  async function save() {
    const Rights = editing.rights.reduce((mask, bit) => mask | bit, 0);
    await api(`${ADMIN}/roles/${editing.role.Id}`, { method: 'PUT', body: { Rights, Status: editing.status } });
    notify.success(`${editing.role.Name} saved.`);
    await reload();
  }

  return (
    <Panel>
      <Crumbs items={trail({ application: app || { Id: applicationId, Name: '…' } }, 'Roles')} />
      {messages}
      <ErrorMessage error={error} />
      <DataList
        rows={data?.items}
        urlState={false}
        noun={['role', 'roles']}
        defaultSort={{ key: 'rights', dir: 'asc' }}
        columns={[
          { key: 'name', label: 'Role', field: 'Name', card: 'title' },
          { key: 'rights', label: 'Rights', render: rightsOf, value: (r) => Number(r.Rights) },
          { key: 'value', label: 'Value', render: (r) => r.Rights, value: (r) => Number(r.Rights), className: 'num' },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.Status} />, value: (r) => r.Status },
        ]}
        actions={(role) => (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setEditing({ role, rights: data.rights.filter((r) => (Number(role.Rights) & r.value) !== 0).map((r) => r.value), status: role.Status })}
          >
            Edit
          </button>
        )}
      />
      {editing && (
        <FormDialog title={`Edit role ${editing.role.Name}`} onSave={save} onClose={() => setEditing(null)}>
          <div className="form-grid">
            <CheckGroup
              label="Rights"
              options={data.rights.map((r) => ({ value: r.value, label: `${r.name} (${r.value})` }))}
              selected={editing.rights}
              onChange={(rights) => setEditing({ ...editing, rights })}
              columns
            />
            <Field label="Status">
              <select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })}><option>Enabled</option><option>Disabled</option></select>
            </Field>
          </div>
        </FormDialog>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Tenants
// ---------------------------------------------------------------------------

const TENANT_STATUSES = ['Enabled', 'Suspended', 'Disabled'];

// Creates a tenant of the application with its first Owner (no tenant given) or edits one.
function TenantDialog({ tenant, application, onSaved, onClose }) {
  const [form, setForm] = useState(
    tenant
      ? { Name: tenant.Name, StateCode: tenant.StateCode, Status: tenant.Status, PaymentTier: tenant.PaymentTier, MonthlyPaymentCharge: Number(tenant.MonthlyPaymentCharge), CurrencyCode: tenant.CurrencyCode }
      : { Name: '', Slug: '', StateCode: '', PaymentTier: 'Free', MonthlyPaymentCharge: 0, CurrencyCode: 'USD', email: '', phone: '', Invite: 'Email' },
  );
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save() {
    if (tenant) {
      const { ...body } = form;
      onSaved(await api(`${ADMIN}/tenants/${tenant.Id}`, { method: 'PUT', body }));
      return;
    }
    const result = await api(`${ADMIN}/tenants`, {
      method: 'POST',
      body: {
        ApplicationId: application.Id,
        Name: form.Name,
        Slug: form.Slug,
        StateCode: form.StateCode,
        PaymentTier: form.PaymentTier,
        MonthlyPaymentCharge: form.MonthlyPaymentCharge,
        CurrencyCode: form.CurrencyCode,
        Owner: { email: form.email || null, phone: form.phone || null },
        Invite: form.Invite,
      },
    });
    onSaved(result.tenant);
  }

  return (
    <FormDialog title={tenant ? `Edit ${tenant.Name}` : `New ${application.Name} tenant and its Owner`} submitLabel={tenant ? 'Save' : 'Create tenant'} onSave={save} onClose={onClose}>
      <div className="form-grid">
        <Field label="Name" hint={tenant ? undefined : 'Unique within the application.'}><input type="text" value={form.Name} onChange={set('Name')} required maxLength={150} /></Field>
        {!tenant ? (
          <Field label="Slug" hint="Lowercase letters, numbers and hyphens. Fixed once created."><input type="text" value={form.Slug} onChange={set('Slug')} required /></Field>
        ) : (
          <Field label="Status">
            <select value={form.Status} onChange={set('Status')}>{TENANT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
        )}
        <Field label="State" hint="Two-letter US state code; sets overtime rules.">
          <StateInput value={form.StateCode} onChange={(StateCode) => setForm({ ...form, StateCode })} required />
        </Field>
        <Field label="Payment tier">
          <select value={form.PaymentTier} onChange={set('PaymentTier')}><option>Free</option><option>Paid</option></select>
        </Field>
        <Field label="Monthly charge">
          <MoneyInput value={form.MonthlyPaymentCharge} onChange={(MonthlyPaymentCharge) => setForm({ ...form, MonthlyPaymentCharge })} max={99999999} />
        </Field>
        <Field label="Currency">
          <input type="text" value={form.CurrencyCode} maxLength={3} onChange={(e) => setForm({ ...form, CurrencyCode: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} />
        </Field>
        {!tenant && (
          <>
            <Field label="Owner email" hint="The first Owner. Give an email address, a mobile number, or both.">
              <input type="email" value={form.email} onChange={set('email')} autoComplete="off" />
            </Field>
            <Field label="Owner mobile"><input type="tel" value={form.phone} onChange={set('phone')} autoComplete="off" /></Field>
            <Field label="Invite the Owner by">
              <select value={form.Invite} onChange={set('Invite')}>
                <option value="Email">Email</option>
                <option value="Text">Text</option>
                <option value="None">Don't invite yet</option>
              </select>
            </Field>
          </>
        )}
      </div>
    </FormDialog>
  );
}

function TenantsPage(ids) {
  const records = usePathRecords(ids);
  useEffect(() => {
    if (records.application) setHeading(`${records.application.Name} tenants`);
  }, [records.application]);
  return <PathPage records={records}>{() => <TenantsList application={records.application} />}</PathPage>;
}

function TenantsList({ application }) {
  const [dialog, setDialog] = useState(null); // { tenant? }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const tenantHref = (t) => paths.tenant(application.Id, t.Id);

  return (
    <Panel>
      <Crumbs items={trail({ application }, 'Tenants')} />
      {messages}
      <DataList
        load={(query) => api(`${ADMIN}/tenants`, { query: { ...query, applicationId: application.Id } })}
        reloadKey={reloadKey}
        noun={['tenant', 'tenants']}
        searchPlaceholder="Search name, slug or ID"
        defaultSort={{ key: 'name', dir: 'asc' }}
        filters={[
          { key: 'status', label: 'Status', options: [['', 'All'], ...TENANT_STATUSES.map((s) => [s, s])] },
          { key: 'tier', label: 'Tier', options: [['', 'All'], ['Free', 'Free'], ['Paid', 'Paid']] },
        ]}
        summary={(items) => (items.length ? `· ${money(items.reduce((sum, t) => sum + Number(t.MonthlyPaymentCharge), 0))} monthly on this page.` : '')}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({})}>+ Add tenant</button>}
        columns={[
          { key: 'name', label: 'Name', render: (t) => <a href={tenantHref(t)}>{t.Name}</a>, card: 'title' },
          { key: 'slug', label: 'Slug', render: (t) => <span className="mono">{t.Slug}</span> },
          { key: 'state', label: 'State', field: 'StateCode' },
          { key: 'tier', label: 'Tier', render: (t) => <StatusBadge value={t.PaymentTier} /> },
          { key: 'charge', label: 'Monthly', render: (t) => `${money(t.MonthlyPaymentCharge)}${t.CurrencyCode !== 'USD' ? ` ${t.CurrencyCode}` : ''}`, className: 'money' },
          { key: 'status', label: 'Status', render: (t) => <StatusBadge value={t.Status} /> },
          { key: 'createdAt', label: 'Created', render: (t) => dateTime(t.CreatedAt), className: 'num', card: 'hide' },
        ]}
        actions={(t) => (
          <>
            <a className="btn btn-sm btn-secondary" href={`${tenantHref(t)}/users`}>Users</a>
            <a className="btn btn-sm btn-secondary" href={`${tenantHref(t)}/settings`}>Settings</a>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ tenant: t })}>Edit</button>
          </>
        )}
      />
      {dialog && (
        <TenantDialog
          tenant={dialog.tenant}
          application={application}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            notify.success(dialog.tenant ? `${saved.Name} saved.` : `${saved.Name} created. Its Owner was added.`);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </Panel>
  );
}

function LogoDialog({ tenant, onSaved, onClose }) {
  const [file, setFile] = useState(null);
  const preview = file ? URL.createObjectURL(file) : null;

  async function save() {
    if (!file) throw new Error('Choose an image file.');
    const formData = new FormData();
    formData.append('logo', file);
    onSaved(await withWait(() => api(`${ADMIN}/tenants/${tenant.Id}/logo`, { method: 'POST', form: formData }), 'Uploading logo...'));
  }

  return (
    <FormDialog title={`Logo for ${tenant.Name}`} submitLabel="Upload" size="picker" onSave={save} onClose={onClose}>
      <div className="form-stack">
        <Field label="Image" hint="Shown on a dark background and saved as a 400×400 PNG with a transparent background.">
          <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files[0] || null)} required />
        </Field>
        {preview && <img className="logo-preview" src={preview} alt="New logo preview" />}
      </div>
    </FormDialog>
  );
}

function TenantPage(ids) {
  const records = usePathRecords(ids);
  useEffect(() => {
    if (!records.tenant) return;
    setHeading(records.tenant.Name);
    setBackLabel(`${records.application.Name} tenants`);
  }, [records.tenant?.Name]);
  return <PathPage records={records}>{() => <TenantDetails records={records} />}</PathPage>;
}

function TenantDetails({ records }) {
  const { application, tenant, setTenant: setData } = records;
  const [dialog, setDialog] = useState(null); // 'edit' | 'logo'
  const [messages, notify] = useMessages();
  const here = paths.tenant(application.Id, tenant.Id);

  return (
    <Panel
      title="Tenant"
      actions={
        <>
          <a className="btn btn-secondary" href={`${here}/users`}>Users</a>
          <a className="btn btn-secondary" href={`${here}/settings`}>Settings</a>
          <button type="button" className="btn btn-secondary" onClick={() => setDialog('logo')}>Change logo</button>
          <button type="button" className="btn btn-primary" onClick={() => setDialog('edit')}>Edit</button>
        </>
      }
    >
      <Crumbs items={trail(records)} />
      {messages}
      <Details
        items={[
          ['Logo', tenant.logoUrl ? <img className="logo-preview" src={tenant.logoUrl} alt={`${tenant.Name} logo`} /> : <span className="faint">None</span>],
          ['Name', tenant.Name],
          ['Slug', <span className="mono">{tenant.Slug}</span>],
          ['State', tenant.StateCode],
          ['Status', <StatusBadge value={tenant.Status} />],
          ['Payment tier', <StatusBadge value={tenant.PaymentTier} />],
          ['Monthly charge', <span className="money">{money(tenant.MonthlyPaymentCharge)} {tenant.CurrencyCode}</span>],
          ['Created', dateTime(tenant.CreatedAt)],
        ]}
      />
      {dialog === 'edit' && (
        <TenantDialog
          tenant={tenant}
          application={application}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setData({ ...saved, logoUrl: tenant.logoUrl });
            notify.success(`${saved.Name} saved.`);
          }}
        />
      )}
      {dialog === 'logo' && (
        <LogoDialog
          tenant={tenant}
          onClose={() => setDialog(null)}
          onSaved={(result) => {
            setData({ ...tenant, LogoKey: result.logoKey, logoUrl: result.logoUrl });
            notify.success('Logo updated.');
          }}
        />
      )}
    </Panel>
  );
}

function TenantUsersPage(ids) {
  const records = usePathRecords(ids);
  const { application, tenant } = records;
  useEffect(() => {
    if (!tenant) return;
    setHeading(`${tenant.Name} users`);
    setBackLabel(tenant.Name);
  }, [tenant]);
  return (
    <PathPage records={records}>
      {() => (
        <Panel>
          <Crumbs items={trail(records, 'Users')} />
          <UserManager
            apiBase={`${ADMIN}/tenants/${tenant.Id}/users`}
            rolesUrl={`${ADMIN}/applications/${application.Id}/roles`}
            openHref={(user) => paths.user(application.Id, tenant.Id, user.Id)}
          />
        </Panel>
      )}
    </PathPage>
  );
}

// ---------------------------------------------------------------------------
// One tenant user
// ---------------------------------------------------------------------------

function UserPage(ids) {
  const records = usePathRecords(ids);
  useEffect(() => {
    if (!records.user) return;
    setHeading(userName(records.user));
    setBackLabel(`${records.tenant.Name} users`);
  }, [records.user]);
  return <PathPage records={records}>{() => <UserDetails records={records} />}</PathPage>;
}

function UserDetails({ records }) {
  const { application, tenant, user, setUser: setData } = records;
  const base = `${ADMIN}/tenants/${tenant.Id}/users/${user.Id}`;
  const [roles, setRoles] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind: 'edit' | 'roles' | 'invite', ... }
  const [messages, notify] = useMessages();
  useEffect(() => {
    api(`${ADMIN}/applications/${application.Id}/roles`).then(setRoles, notify.error);
  }, [application.Id]);

  async function update(body, message) {
    setData(await api(base, { method: 'PUT', body }));
    notify.success(message);
  }

  async function setStatus(status) {
    if (status === 'Disabled') {
      const ok = await confirmDialog({ title: 'Disable user', message: `Disable ${userName(user)}? They are signed out now and cannot sign in until you enable them again.`, confirmLabel: 'Disable', danger: true });
      if (!ok) return;
    }
    update({ status }, status === 'Disabled' ? 'User disabled and signed out.' : 'User enabled.').catch(notify.error);
  }

  const locked = user.LockedUntil && new Date(user.LockedUntil) > new Date();
  const held = user.Roles.map((r) => r.Id);
  const rightsOf = (role) => roles.rights.filter((r) => (Number(role.Rights) & r.value) !== 0).map((r) => r.name).join(', ') || '—';

  return (
    <>
      <Panel
        title="User"
        actions={
          <>
            <a className="btn btn-secondary" href={`${paths.user(application.Id, tenant.Id, user.Id)}/settings`}>Settings</a>
            {user.Status !== 'Disabled' && <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'invite', invite: user.EmailAddress ? 'Email' : 'Text' })}>Invite</button>}
            {user.Status === 'Disabled'
              ? <button type="button" className="btn btn-secondary" onClick={() => setStatus('Active')}>Enable</button>
              : <button type="button" className="btn btn-danger" onClick={() => setStatus('Disabled')}>Disable</button>}
            <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'edit', email: user.EmailAddress || '', phone: user.PhoneNumber || '' })}>Edit</button>
          </>
        }
      >
        <Crumbs items={trail(records)} />
        {messages}
        <Details
          items={[
            ['Email', user.EmailAddress],
            ['Mobile', user.PhoneNumber],
            ['Status', <StatusBadge value={user.Status} />],
            ['Managed', user.IsPlatformManaged ? 'By the platform' : 'By the tenant'],
            ...(locked ? [['Locked until', dateTime(user.LockedUntil)]] : []),
            ['Added', dateTime(user.CreatedAt)],
          ]}
        />
      </Panel>

      <Panel title={`Roles in ${tenant.Name}`} actions={<button type="button" className="btn btn-primary" disabled={!roles} onClick={() => setDialog({ kind: 'roles', roleIds: held })}>Edit roles</button>}>
        <DataList
          rows={roles?.items}
          urlState={false}
          noun={['role', 'roles']}
          defaultSort={{ key: 'held', dir: 'desc' }}
          columns={[
            { key: 'held', label: 'Held', render: (r) => (held.includes(r.Id) ? <StatusBadge value="Held" kind="success" /> : '—'), value: (r) => (held.includes(r.Id) ? 1 : 0) },
            { key: 'name', label: 'Role', field: 'Name', card: 'title' },
            { key: 'rights', label: 'Rights', render: rightsOf, value: (r) => Number(r.Rights) },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.Status} />, value: (r) => r.Status },
          ]}
        />
      </Panel>

      {dialog?.kind === 'edit' && (
        <FormDialog title={`Edit user #${user.Id}`} onSave={() => update({ email: dialog.email || null, phone: dialog.phone || null }, 'User saved.')} onClose={() => setDialog(null)}>
          <div className="form-grid">
            <Field label="Email" hint="Keep an email address, a mobile number, or both.">
              <input type="email" value={dialog.email} onChange={(e) => setDialog({ ...dialog, email: e.target.value })} autoComplete="off" />
            </Field>
            <Field label="Mobile"><input type="tel" value={dialog.phone} onChange={(e) => setDialog({ ...dialog, phone: e.target.value })} autoComplete="off" /></Field>
          </div>
        </FormDialog>
      )}
      {dialog?.kind === 'roles' && (
        <FormDialog title={`Roles for ${userName(user)}`} size="picker" onSave={() => update({ roleIds: dialog.roleIds }, 'Roles saved.')} onClose={() => setDialog(null)}>
          <CheckGroup
            label={`Roles in ${tenant.Name}`}
            options={roles.items.map((r) => ({ value: r.Id, label: `${r.Name} (${rightsOf(r)})` }))}
            selected={dialog.roleIds}
            onChange={(roleIds) => setDialog({ ...dialog, roleIds })}
          />
        </FormDialog>
      )}
      {dialog?.kind === 'invite' && (
        <FormDialog
          title={`Invite ${userName(user)}`}
          submitLabel="Send invitation"
          size="confirm"
          onSave={async () => {
            await api(`${base}/invite`, { method: 'POST', body: { invite: dialog.invite } });
            notify.success(`Invitation sent by ${dialog.invite === 'Text' ? 'text' : 'email'}.`);
          }}
          onClose={() => setDialog(null)}
        >
          <p className="modal-message">Sends a single-use sign-in link that expires in 24 hours.</p>
          <div className="form-stack" style={{ marginTop: 12 }}>
            <Field label="Send by">
              <select value={dialog.invite} onChange={(e) => setDialog({ ...dialog, invite: e.target.value })}>
                {user.EmailAddress && <option value="Email">Email to {user.EmailAddress}</option>}
                {user.PhoneNumber && <option value="Text">Text to {user.PhoneNumber}</option>}
              </select>
            </Field>
          </div>
        </FormDialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Routing by path
// ---------------------------------------------------------------------------

// Each record's id comes from its place in the path; the matched ids are passed as props.
const APP = '/applications/(\\d+)';
const TENANT = `${APP}/tenants/(\\d+)`;
const USER = `${TENANT}/users/(\\d+)`;
const ROUTES = [
  ['/', AdminDashboard],
  ['/settings', SettingsPage],
  ['/root-users', RootUsersPage],
  ['/applications', ApplicationsPage],
  [`${APP}/settings`, SettingsPage],
  [`${APP}/roles`, RolesPage],
  [`${APP}/tenants`, TenantsPage],
  [TENANT, TenantPage],
  [`${TENANT}/settings`, SettingsPage],
  [`${TENANT}/users`, TenantUsersPage],
  [USER, UserPage],
  [`${USER}/settings`, SettingsPage],
].map(([path, Page]) => [new RegExp(`^${path}$`), Page]);

export function Admin() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  for (const [pattern, Page] of ROUTES) {
    const match = pattern.exec(path);
    if (match) {
      const [applicationId, tenantId, userId] = match.slice(1).map(Number);
      return <Page applicationId={applicationId || null} tenantId={tenantId || null} userId={userId || null} />;
    }
  }
  return <Panel><div className="empty-state">This page does not exist.</div></Panel>;
}
