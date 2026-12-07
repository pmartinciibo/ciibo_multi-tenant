import React, { useEffect, useState } from 'react';
import { api, withQuery } from './api.js';
import { UserManager } from './UserManager.jsx';
import { confirmDialog, FormDialog } from './ui/Dialog.jsx';
import { DataList } from './ui/DataList.jsx';
import { CheckGroup, Field, MoneyInput, StateInput } from './ui/fields.jsx';
import { ErrorMessage, Loading, useMessages, withWait } from './ui/feedback.jsx';
import { count, dateTime, money } from './ui/format.js';
import { Crumbs, Details, Panel, SectionButton, SectionGroup, SectionRow, setHeading, StatusBadge } from './ui/layout.jsx';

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

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function AdminDashboard() {
  const { data, error } = useRecord(withQuery(`${ADMIN}/applications`, { pageSize: 200 }));
  return (
    <>
      <ErrorMessage error={error} />
      <SectionRow>
        <SectionGroup title="Platform">
          <SectionButton href="/settings">Platform settings</SectionButton>
          <SectionButton href="/root-users">Root users</SectionButton>
        </SectionGroup>
        <SectionGroup title="Applications">
          <SectionButton href="/applications" value={data ? count(data.pagination.TotalCount) : '…'}>Applications</SectionButton>
          <SectionButton href="/tenants">All tenants</SectionButton>
        </SectionGroup>
      </SectionRow>
      {data?.items.length > 0 && (
        <SectionRow>
          <SectionGroup title="Tenants by application">
            {data.items.map((app) => (
              <SectionButton key={app.Id} href={`/tenants?applicationId=${app.Id}`} value={count(app.TenantCount)}>{app.Name}</SectionButton>
            ))}
          </SectionGroup>
        </SectionRow>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Settings at one level: platform, application, tenant or user (from the query string)
// ---------------------------------------------------------------------------

function readLevel() {
  const params = new URLSearchParams(window.location.search);
  const id = (key) => Number.parseInt(params.get(key), 10) || null;
  return { applicationId: id('applicationId'), tenantId: id('tenantId'), userId: id('userId') };
}

function SettingsPage() {
  const [level] = useState(readLevel);
  const [names, setNames] = useState({});
  const [dialog, setDialog] = useState(null); // { kind: 'add' | 'edit', name, value }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();

  useEffect(() => {
    const load = async () => {
      const found = {};
      if (level.applicationId) found.application = await api(`${ADMIN}/applications/${level.applicationId}`);
      if (level.tenantId) found.tenant = await api(`${ADMIN}/tenants/${level.tenantId}`);
      if (level.userId) found.user = await api(`${ADMIN}/tenants/${level.tenantId}/users/${level.userId}`);
      setNames(found);
      const what = found.user ? userName(found.user) : found.tenant?.Name || found.application?.Name || 'Platform';
      setHeading(`${what} settings`);
    };
    load().catch(notify.error);
  }, []);

  const crumbs = [];
  if (names.application) crumbs.push(['Applications', '/applications'], [names.application.Name, `/applications/${names.application.Id}`]);
  if (names.tenant) crumbs.push([names.tenant.Name, `/tenants/${names.tenant.Id}`]);
  if (names.user) crumbs.push([userName(names.user), `/tenants/${names.tenant.Id}/users/${names.user.Id}`]);
  crumbs.push(['Settings']);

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
      {crumbs.length > 1 && <Crumbs items={crumbs} />}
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
          { key: 'name', label: 'Name', render: (a) => <a href={`/applications/${a.Id}`}>{a.Name}</a>, card: 'title' },
          { key: 'slug', label: 'Slug', render: (a) => <span className="mono">{a.Slug}</span> },
          { key: 'defaultUrl', label: 'Default URL', field: 'DefaultUrl' },
          { key: 'secondaryUrl', label: 'Secondary URL', render: (a) => a.SecondaryUrl || '—' },
          { key: 'folder', label: 'Folder', render: (a) => <span className="mono">apps/{a.FolderIdentifier}</span> },
          { key: 'tenants', label: 'Tenants', render: (a) => count(a.TenantCount), className: 'num' },
          { key: 'status', label: 'Status', render: (a) => <StatusBadge value={a.Status} /> },
        ]}
        actions={(a) => (
          <>
            <a className="btn btn-sm btn-secondary" href={`/applications/${a.Id}`}>Open</a>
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

function ApplicationPage({ id }) {
  const { data: app, error, setData } = useRecord(`${ADMIN}/applications/${id}`);
  const [editing, setEditing] = useState(false);
  const [messages, notify] = useMessages();
  useEffect(() => app && setHeading(app.Name), [app]);

  if (error) return <Panel><ErrorMessage error={error} /></Panel>;
  if (!app) return <Panel><Loading /></Panel>;
  return (
    <Panel
      title="Application"
      actions={
        <>
          <a className="btn btn-secondary" href={`/tenants?applicationId=${app.Id}`}>Tenants</a>
          <a className="btn btn-secondary" href={`/applications/${app.Id}/roles`}>Roles</a>
          <a className="btn btn-secondary" href={`/settings?applicationId=${app.Id}`}>Settings</a>
          <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>Edit</button>
        </>
      }
    >
      <Crumbs items={[['Applications', '/applications'], [app.Name]]} />
      {messages}
      <Details
        items={[
          ['Name', app.Name],
          ['Slug', <span className="mono">{app.Slug}</span>],
          ['Folder', <span className="mono">apps/{app.FolderIdentifier}</span>],
          ['Default URL', app.DefaultUrl],
          ['Secondary URL', app.SecondaryUrl],
          ['Status', <StatusBadge value={app.Status} />],
          ['Registered', dateTime(app.CreatedAt)],
        ]}
      />
      {editing && (
        <ApplicationDialog
          application={app}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setData(saved);
            notify.success(`${saved.Name} saved.`);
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
  useEffect(() => app && setHeading(`${app.Name} roles`), [app]);

  const rightsOf = (role) => data.rights.filter((r) => (Number(role.Rights) & r.value) !== 0).map((r) => r.name).join(', ') || '—';

  async function save() {
    const Rights = editing.rights.reduce((mask, bit) => mask | bit, 0);
    await api(`${ADMIN}/roles/${editing.role.Id}`, { method: 'PUT', body: { Rights, Status: editing.status } });
    notify.success(`${editing.role.Name} saved.`);
    await reload();
  }

  return (
    <Panel>
      <Crumbs items={[['Applications', '/applications'], [app?.Name || '…', `/applications/${applicationId}`], ['Roles']]} />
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

// Creates a tenant with its first Owner (no tenant given) or edits one.
function TenantDialog({ tenant, applications = [], defaultApplicationId, onSaved, onClose }) {
  const [form, setForm] = useState(
    tenant
      ? { Name: tenant.Name, StateCode: tenant.StateCode, Status: tenant.Status, PaymentTier: tenant.PaymentTier, MonthlyPaymentCharge: Number(tenant.MonthlyPaymentCharge), CurrencyCode: tenant.CurrencyCode }
      : { ApplicationId: defaultApplicationId || applications[0]?.Id || '', Name: '', Slug: '', StateCode: '', PaymentTier: 'Free', MonthlyPaymentCharge: 0, CurrencyCode: 'USD', email: '', phone: '', Invite: 'Email' },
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
        ApplicationId: Number(form.ApplicationId),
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
    <FormDialog title={tenant ? `Edit ${tenant.Name}` : 'New tenant and its Owner'} submitLabel={tenant ? 'Save' : 'Create tenant'} onSave={save} onClose={onClose}>
      <div className="form-grid">
        {!tenant && (
          <Field label="Application" full>
            <select value={form.ApplicationId} onChange={set('ApplicationId')} required>
              {applications.map((a) => <option key={a.Id} value={a.Id}>{a.Name}</option>)}
            </select>
          </Field>
        )}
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

function useApplicationOptions() {
  const [applications, setApplications] = useState([]);
  useEffect(() => {
    api(`${ADMIN}/applications/options`).then((data) => setApplications(data.items), () => setApplications([]));
  }, []);
  return applications;
}

function TenantsPage() {
  const applications = useApplicationOptions();
  const [applicationId, setApplicationId] = useState('');
  const [dialog, setDialog] = useState(null); // { tenant? }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const selected = applications.find((a) => String(a.Id) === applicationId);
  useEffect(() => setHeading(selected ? `${selected.Name} tenants` : 'Tenants'), [selected]);

  return (
    <Panel>
      {selected && <Crumbs items={[['Applications', '/applications'], [selected.Name, `/applications/${selected.Id}`], ['Tenants']]} />}
      {messages}
      <DataList
        load={(query) => api(`${ADMIN}/tenants`, { query })}
        reloadKey={reloadKey}
        onQueryChange={(query) => setApplicationId(query.filters.applicationId)}
        noun={['tenant', 'tenants']}
        searchPlaceholder="Search name, slug or ID"
        defaultSort={{ key: 'name', dir: 'asc' }}
        filters={[
          { key: 'applicationId', label: 'Application', options: [['', 'All'], ...applications.map((a) => [String(a.Id), a.Name])] },
          { key: 'status', label: 'Status', options: [['', 'All'], ...TENANT_STATUSES.map((s) => [s, s])] },
          { key: 'tier', label: 'Tier', options: [['', 'All'], ['Free', 'Free'], ['Paid', 'Paid']] },
        ]}
        summary={(items) => (items.length ? `· ${money(items.reduce((sum, t) => sum + Number(t.MonthlyPaymentCharge), 0))} monthly on this page.` : '')}
        toolbarEnd={<button type="button" className="btn btn-primary" disabled={!applications.length} onClick={() => setDialog({})}>+ Add tenant</button>}
        columns={[
          { key: 'name', label: 'Name', render: (t) => <a href={`/tenants/${t.Id}`}>{t.Name}</a>, card: 'title' },
          { key: 'slug', label: 'Slug', render: (t) => <span className="mono">{t.Slug}</span> },
          { key: 'application', label: 'Application', field: 'ApplicationName' },
          { key: 'state', label: 'State', field: 'StateCode' },
          { key: 'tier', label: 'Tier', render: (t) => <StatusBadge value={t.PaymentTier} /> },
          { key: 'charge', label: 'Monthly', render: (t) => `${money(t.MonthlyPaymentCharge)}${t.CurrencyCode !== 'USD' ? ` ${t.CurrencyCode}` : ''}`, className: 'money' },
          { key: 'status', label: 'Status', render: (t) => <StatusBadge value={t.Status} /> },
          { key: 'createdAt', label: 'Created', render: (t) => dateTime(t.CreatedAt), className: 'num', card: 'hide' },
        ]}
        actions={(t) => (
          <>
            <a className="btn btn-sm btn-secondary" href={`/tenants/${t.Id}`}>Open</a>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ tenant: t })}>Edit</button>
          </>
        )}
      />
      {dialog && (
        <TenantDialog
          tenant={dialog.tenant}
          applications={applications}
          defaultApplicationId={applicationId}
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

function TenantPage({ id }) {
  const { data: tenant, error, setData } = useRecord(`${ADMIN}/tenants/${id}`);
  const [dialog, setDialog] = useState(null); // 'edit' | 'logo'
  const [messages, notify] = useMessages();
  useEffect(() => tenant && setHeading(tenant.Name), [tenant?.Name]);

  if (error) return <Panel><ErrorMessage error={error} /></Panel>;
  if (!tenant) return <Panel><Loading /></Panel>;
  return (
    <Panel
      title="Tenant"
      actions={
        <>
          <a className="btn btn-secondary" href={`/tenants/${tenant.Id}/users`}>Users</a>
          <a className="btn btn-secondary" href={`/settings?applicationId=${tenant.ApplicationId}&tenantId=${tenant.Id}`}>Settings</a>
          <button type="button" className="btn btn-secondary" onClick={() => setDialog('logo')}>Change logo</button>
          <button type="button" className="btn btn-primary" onClick={() => setDialog('edit')}>Edit</button>
        </>
      }
    >
      <Crumbs items={[['Tenants', `/tenants?applicationId=${tenant.ApplicationId}`], [tenant.Name]]} />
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

function TenantUsersPage({ tenantId }) {
  const { data: tenant, error } = useRecord(`${ADMIN}/tenants/${tenantId}`);
  useEffect(() => tenant && setHeading(`${tenant.Name} users`), [tenant]);
  if (error) return <Panel><ErrorMessage error={error} /></Panel>;
  if (!tenant) return <Panel><Loading /></Panel>;
  return (
    <Panel>
      <Crumbs items={[['Tenants', `/tenants?applicationId=${tenant.ApplicationId}`], [tenant.Name, `/tenants/${tenant.Id}`], ['Users']]} />
      <UserManager
        apiBase={`${ADMIN}/tenants/${tenant.Id}/users`}
        rolesUrl={`${ADMIN}/applications/${tenant.ApplicationId}/roles`}
        openHref={(user) => `/tenants/${tenant.Id}/users/${user.Id}`}
      />
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// One tenant user
// ---------------------------------------------------------------------------

function UserPage({ tenantId, userId }) {
  const base = `${ADMIN}/tenants/${tenantId}/users/${userId}`;
  const { data: tenant } = useRecord(`${ADMIN}/tenants/${tenantId}`);
  const { data: user, error, setData } = useRecord(base);
  const [roles, setRoles] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind: 'edit' | 'roles' | 'invite', ... }
  const [messages, notify] = useMessages();
  useEffect(() => user && setHeading(userName(user)), [user]);
  useEffect(() => {
    if (tenant) api(`${ADMIN}/applications/${tenant.ApplicationId}/roles`).then(setRoles, notify.error);
  }, [tenant?.ApplicationId]);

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

  if (error) return <Panel><ErrorMessage error={error} /></Panel>;
  if (!user || !tenant) return <Panel><Loading /></Panel>;
  const locked = user.LockedUntil && new Date(user.LockedUntil) > new Date();
  const held = user.Roles.map((r) => r.Id);
  const rightsOf = (role) => roles.rights.filter((r) => (Number(role.Rights) & r.value) !== 0).map((r) => r.name).join(', ') || '—';

  return (
    <>
      <Panel
        title="User"
        actions={
          <>
            <a className="btn btn-secondary" href={`/settings?applicationId=${tenant.ApplicationId}&tenantId=${tenant.Id}&userId=${user.Id}`}>Settings</a>
            {user.Status !== 'Disabled' && <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'invite', invite: user.EmailAddress ? 'Email' : 'Text' })}>Invite</button>}
            {user.Status === 'Disabled'
              ? <button type="button" className="btn btn-secondary" onClick={() => setStatus('Active')}>Enable</button>
              : <button type="button" className="btn btn-danger" onClick={() => setStatus('Disabled')}>Disable</button>}
            <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'edit', email: user.EmailAddress || '', phone: user.PhoneNumber || '' })}>Edit</button>
          </>
        }
      >
        <Crumbs items={[['Tenants', `/tenants?applicationId=${tenant.ApplicationId}`], [tenant.Name, `/tenants/${tenant.Id}`], ['Users', `/tenants/${tenant.Id}/users`], [userName(user)]]} />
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

const ROUTES = [
  [/^\/$/, () => <AdminDashboard />],
  [/^\/settings$/, () => <SettingsPage />],
  [/^\/root-users$/, () => <RootUsersPage />],
  [/^\/applications$/, () => <ApplicationsPage />],
  [/^\/applications\/(\d+)$/, (id) => <ApplicationPage id={id} />],
  [/^\/applications\/(\d+)\/roles$/, (id) => <RolesPage applicationId={id} />],
  [/^\/tenants$/, () => <TenantsPage />],
  [/^\/tenants\/(\d+)$/, (id) => <TenantPage id={id} />],
  [/^\/tenants\/(\d+)\/users$/, (id) => <TenantUsersPage tenantId={id} />],
  [/^\/tenants\/(\d+)\/users\/(\d+)$/, (tenantId, userId) => <UserPage tenantId={tenantId} userId={userId} />],
];

export function Admin() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  for (const [pattern, render] of ROUTES) {
    const match = pattern.exec(path);
    if (match) return render(...match.slice(1));
  }
  return <Panel><div className="empty-state">This page does not exist.</div></Panel>;
}
