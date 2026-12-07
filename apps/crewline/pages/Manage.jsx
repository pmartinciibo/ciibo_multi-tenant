import React, { useEffect, useState } from 'react';
import {
  AddMenu, api, confirmDialog, DataList, date, dateTime, Field, FormDialog, money, monday, MoneyInput, Panel, StateInput, StatusBadge, today,
  useMessages, ViewDialog, ZipInput,
} from './api.js';

const num = (value) => (value === '' || value == null ? null : Number(value));
const draftOf = (empty, record) => Object.fromEntries(Object.keys(empty).map((key) => [key, record[key] ?? empty[key]]));

// ---------------------------------------------------------------------------
// Crew
// ---------------------------------------------------------------------------

const emptyMember = { FirstName: '', LastName: '', PhoneNumber: '', Classification: '', PayType: 'Hourly', Rate: null, Street: '', City: '', State: '', Zip: '', UserId: '' };

function memberBody(form) {
  const body = { ...form, Rate: form.Rate === null ? null : Number(form.Rate), UserId: num(form.UserId) };
  for (const key of ['PhoneNumber', 'Classification', 'Street', 'City', 'State', 'Zip']) body[key] = body[key] || null;
  return body;
}

function MemberDialog({ member, onSaved, onClose }) {
  const [form, setForm] = useState(member ? draftOf(emptyMember, member) : emptyMember);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save() {
    const body = memberBody(form);
    onSaved(member ? await api(`/members/${member.Id}`, { method: 'PUT', body }) : await api('/members', { method: 'POST', body }));
  }

  return (
    <FormDialog title={member ? `Edit crew member #${member.Id}` : 'New crew member'} submitLabel={member ? 'Save' : 'Add crew member'} onSave={save} onClose={onClose}>
      <div className="form-grid">
        <Field label="First name"><input type="text" value={form.FirstName} onChange={set('FirstName')} required maxLength={100} /></Field>
        <Field label="Last name"><input type="text" value={form.LastName} onChange={set('LastName')} required maxLength={100} /></Field>
        <Field label="Phone"><input type="tel" value={form.PhoneNumber} onChange={set('PhoneNumber')} maxLength={20} /></Field>
        <Field label="Classification"><input type="text" value={form.Classification} onChange={set('Classification')} maxLength={100} /></Field>
        <Field label="Pay type">
          <select value={form.PayType} onChange={set('PayType')}><option>Hourly</option><option>Daily</option><option>Weekly</option></select>
        </Field>
        <Field label="Rate" hint="Leave empty for no rate; time then counts as $0.">
          <MoneyInput value={form.Rate} onChange={(Rate) => setForm({ ...form, Rate })} nullable max={99999999} />
        </Field>
        <Field label="Street" full><input type="text" value={form.Street} onChange={set('Street')} maxLength={200} autoComplete="street-address" /></Field>
        <Field label="City"><input type="text" value={form.City} onChange={set('City')} maxLength={100} /></Field>
        <div className="form-grid">
          <Field label="State"><StateInput value={form.State} onChange={(State) => setForm({ ...form, State })} /></Field>
          <Field label="Zip"><ZipInput value={form.Zip} onChange={(Zip) => setForm({ ...form, Zip })} /></Field>
        </div>
        <Field label="Foreman login ID" hint="The login user ID of a foreman (see Users). Leave empty for labor." full>
          <input type="number" min="1" step="1" value={form.UserId} onChange={set('UserId')} />
        </Field>
      </div>
    </FormDialog>
  );
}

export function Crew() {
  const [dialog, setDialog] = useState(null); // { member? }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const reload = () => setReloadKey((k) => k + 1);
  const nameOf = (m) => `${m.FirstName} ${m.LastName}`;

  async function setStatus(member, Status) {
    if (!Status) {
      const ok = await confirmDialog({
        title: 'Disable crew member',
        message: `Disable ${nameOf(member)}? They no longer appear in crew pickers. Past entries stay as they are.`,
        confirmLabel: 'Disable',
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await api(`/members/${member.Id}`, { method: 'PUT', body: { Status } });
      notify.success(`${nameOf(member)} ${Status ? 'enabled' : 'disabled'}.`);
      reload();
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <Panel>
      {messages}
      <DataList
        load={(query) => api('/members', { query })}
        reloadKey={reloadKey}
        noun={['crew member', 'crew members']}
        searchPlaceholder="Search name, phone, classification or ID"
        defaultSort={{ key: 'name', dir: 'asc' }}
        filters={[
          { key: 'status', label: 'Status', options: [['', 'All'], ['Enabled', 'Enabled'], ['Disabled', 'Disabled']] },
          { key: 'role', label: 'Role', options: [['', 'All'], ['Foreman', 'Foremen'], ['Labor', 'Labor']] },
        ]}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({})}>+ Add crew member</button>}
        columns={[
          { key: 'name', label: 'Name', render: nameOf, card: 'title' },
          { key: 'classification', label: 'Classification', render: (m) => m.Classification || '—' },
          { key: 'payType', label: 'Pay type', field: 'PayType' },
          { key: 'rate', label: 'Rate', render: (m) => (m.Rate == null ? <span className="flag">No rate</span> : money(m.Rate)), className: 'money' },
          { key: 'login', label: 'Role', render: (m) => (m.UserId ? `Foreman (user ${m.UserId})` : 'Labor') },
          { key: 'status', label: 'Status', render: (m) => <StatusBadge value={m.Status ? 'Enabled' : 'Disabled'} /> },
        ]}
        actions={(m) => (
          <>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ member: m })}>Edit</button>
            {m.Status
              ? <button type="button" className="btn btn-sm btn-secondary" onClick={() => setStatus(m, 0)}>Disable</button>
              : <button type="button" className="btn btn-sm btn-secondary" onClick={() => setStatus(m, 1)}>Enable</button>}
          </>
        )}
      />
      {dialog && (
        <MemberDialog
          member={dialog.member}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            notify.success(`${nameOf(saved)} ${dialog.member ? 'saved' : 'added'}.`);
            reload();
          }}
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

const emptyProject = { Name: '', Status: 'Pending', TotalAmount: 0, AmountPaid: 0, SiteLatitude: '', SiteLongitude: '', SiteRadiusMeters: '' };

function projectBody(form) {
  return {
    ...form,
    TotalAmount: Number(form.TotalAmount || 0),
    AmountPaid: Number(form.AmountPaid || 0),
    SiteLatitude: num(form.SiteLatitude),
    SiteLongitude: num(form.SiteLongitude),
    SiteRadiusMeters: num(form.SiteRadiusMeters),
  };
}

const PROJECT_STATUSES = [['Pending', 'Pending'], ['InProgress', 'In progress'], ['Completed', 'Completed']];
const projectStatus = (value) => PROJECT_STATUSES.find(([v]) => v === value)?.[1] || value;

function ProjectDialog({ project, onSaved, onClose }) {
  const [form, setForm] = useState(project ? { ...draftOf(emptyProject, project), TotalAmount: Number(project.TotalAmount), AmountPaid: Number(project.AmountPaid) } : emptyProject);
  const [locating, setLocating] = useState('');
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const useHere = () => {
    if (!navigator.geolocation) return setLocating('This browser cannot share its location.');
    setLocating('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({ ...f, SiteLatitude: pos.coords.latitude.toFixed(6), SiteLongitude: pos.coords.longitude.toFixed(6) }));
        setLocating(`Set to your location (±${Math.round(pos.coords.accuracy)} m).`);
      },
      () => setLocating('Your location is not available. Allow location access, or type the coordinates.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  async function save() {
    const body = projectBody(form);
    onSaved(project ? await api(`/projects/${project.Id}`, { method: 'PUT', body }) : await api('/projects', { method: 'POST', body }));
  }

  return (
    <FormDialog title={project ? `Edit project #${project.Id}` : 'New project'} submitLabel={project ? 'Save' : 'Add project'} onSave={save} onClose={onClose}>
      <div className="form-grid">
        <Field label="Name" full><input type="text" value={form.Name} onChange={set('Name')} required maxLength={150} /></Field>
        <Field label="Status">
          <select value={form.Status} onChange={set('Status')}>{PROJECT_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
        <div />
        <Field label="Total amount"><MoneyInput value={form.TotalAmount} onChange={(TotalAmount) => setForm({ ...form, TotalAmount })} max={9999999999} /></Field>
        <Field label="Amount paid"><MoneyInput value={form.AmountPaid} onChange={(AmountPaid) => setForm({ ...form, AmountPaid })} max={9999999999} /></Field>
        <Field label="Site latitude"><input type="text" inputMode="decimal" value={form.SiteLatitude} onChange={set('SiteLatitude')} /></Field>
        <Field label="Site longitude"><input type="text" inputMode="decimal" value={form.SiteLongitude} onChange={set('SiteLongitude')} /></Field>
        <Field label="Site radius (m)" hint="Entries farther than this from the site are flagged. Default 150 m.">
          <input type="number" min="10" max="100000" step="1" value={form.SiteRadiusMeters} onChange={set('SiteRadiusMeters')} />
        </Field>
        <div className="field">
          <span className="label">&nbsp;</span>
          <button type="button" className="btn btn-secondary" onClick={useHere}>Use my location</button>
          <p className="status-line muted" aria-live="polite">{locating}</p>
        </div>
      </div>
    </FormDialog>
  );
}

export function Projects() {
  const [dialog, setDialog] = useState(null); // { project? }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const reload = () => setReloadKey((k) => k + 1);

  async function remove(project) {
    const ok = await confirmDialog({
      title: 'Delete project',
      message: `Delete the project ${project.Name} (ID ${project.Id}) permanently? This cannot be undone. A project with entries cannot be deleted; mark it Completed instead.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/projects/${project.Id}`, { method: 'DELETE' });
      notify.success(`${project.Name} deleted.`);
      reload();
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <Panel>
      {messages}
      <DataList
        load={(query) => api('/projects', { query })}
        reloadKey={reloadKey}
        noun={['project', 'projects']}
        searchPlaceholder="Search name or ID"
        defaultSort={{ key: 'name', dir: 'asc' }}
        filters={[{ key: 'status', label: 'Status', options: [['', 'All'], ...PROJECT_STATUSES] }]}
        summary={(items) => (items.length ? `· ${money(items.reduce((sum, p) => sum + Number(p.TotalAmount), 0))} total value on this page.` : '')}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({})}>+ Add project</button>}
        columns={[
          { key: 'name', label: 'Name', field: 'Name', card: 'title' },
          { key: 'status', label: 'Status', render: (p) => <StatusBadge value={projectStatus(p.Status)} kind={{ Pending: 'info', InProgress: 'warning', Completed: 'success' }[p.Status]} /> },
          { key: 'total', label: 'Total', render: (p) => money(p.TotalAmount), className: 'money' },
          { key: 'paid', label: 'Paid', render: (p) => money(p.AmountPaid), className: 'money' },
          {
            key: 'site',
            label: 'Site',
            render: (p) => (p.SiteLatitude != null ? `${Number(p.SiteLatitude).toFixed(5)}, ${Number(p.SiteLongitude).toFixed(5)} (${p.SiteRadiusMeters || 150} m)` : '—'),
            className: 'num',
          },
        ]}
        actions={(p) => (
          <>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ project: p })}>Edit</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(p)}>Delete</button>
          </>
        )}
      />
      {dialog && (
        <ProjectDialog
          project={dialog.project}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            notify.success(`${saved.Name} ${dialog.project ? 'saved' : 'added'}.`);
            reload();
          }}
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Pay periods and adjustments
// ---------------------------------------------------------------------------

function PayPeriodDialog({ onSaved, onClose }) {
  const [startDate, setStartDate] = useState(monday(today()));
  return (
    <FormDialog
      title="New pay period"
      submitLabel="Add pay period"
      size="picker"
      onSave={async () => onSaved(await api('/pay-periods', { method: 'POST', body: { startDate } }))}
      onClose={onClose}
    >
      <Field label="Week starting (Monday)" hint="Pay periods run Monday to Sunday.">
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
      </Field>
    </FormDialog>
  );
}

function AdjustmentDialog({ payPeriodId = '', onSaved, onClose }) {
  const [periods, setPeriods] = useState(null);
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState({ payPeriodId: String(payPeriodId), memberId: '', hours: '0', amount: 0, reason: '' });
  useEffect(() => {
    api('/pay-periods/options').then((d) => setPeriods(d.items), () => setPeriods([]));
    api('/members/options').then((d) => setMembers(d.items), () => setMembers([]));
  }, []);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function save() {
    onSaved(await api('/adjustments', {
      method: 'POST',
      body: { payPeriodId: Number(form.payPeriodId), memberId: Number(form.memberId), hours: Number(form.hours || 0), amount: form.amount, reason: form.reason },
    }));
  }

  return (
    <FormDialog title="New adjustment" submitLabel="Record adjustment" onSave={save} onClose={onClose} submitDisabled={periods?.length === 0}>
      <p className="muted" style={{ marginBottom: 12 }}>A correction to a locked pay period. The amount changes its cost; hours are kept for reporting. Type "-" for a negative amount.</p>
      {periods?.length === 0 && <div className="error-message">No pay period is locked yet. Lock one first; open periods are corrected by editing their entries.</div>}
      <div className="form-grid">
        <Field label="Pay period">
          <select value={form.payPeriodId} onChange={set('payPeriodId')} required>
            <option value="">Choose</option>
            {(periods || []).map((p) => <option key={p.Id} value={p.Id}>{date(p.StartDate)} to {date(p.EndDate)}</option>)}
          </select>
        </Field>
        <Field label="Crew member">
          <select value={form.memberId} onChange={set('memberId')} required>
            <option value="">Choose</option>
            {members.map((m) => <option key={m.Id} value={m.Id}>{m.FirstName} {m.LastName}{m.Status ? '' : ' (disabled)'}</option>)}
          </select>
        </Field>
        <Field label="Hours"><input type="number" step="0.25" min="-1000" max="1000" value={form.hours} onChange={set('hours')} /></Field>
        <Field label="Amount"><MoneyInput value={form.amount} onChange={(amount) => setForm({ ...form, amount })} allowNegative min={-1000000} max={1000000} required /></Field>
        <Field label="Reason" full><textarea rows={3} value={form.reason} onChange={set('reason')} required maxLength={1000} /></Field>
      </div>
    </FormDialog>
  );
}

// The adjustments recorded against one pay period, in a picker-sized dialog.
function AdjustmentsDialog({ period, onClose }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    api('/adjustments', { query: { payPeriodId: period.Id, pageSize: 200 } }).then((d) => setItems(d.items), () => setItems([]));
  }, [period.Id]);
  return (
    <ViewDialog title={`Adjustments for ${date(period.StartDate)} to ${date(period.EndDate)}`} onClose={onClose}>
      <DataList
        rows={items}
        urlState={false}
        noun={['adjustment', 'adjustments']}
        defaultSort={{ key: 'createdAt', dir: 'desc' }}
        columns={[
          { key: 'member', label: 'Member', field: 'MemberName', card: 'title' },
          { key: 'hours', label: 'Hours', render: (a) => Number(a.Hours).toFixed(2), value: (a) => Number(a.Hours), className: 'num' },
          { key: 'amount', label: 'Amount', render: (a) => <span className={Number(a.Amount) < 0 ? 'negative' : 'positive'}>{money(a.Amount)}</span>, value: (a) => Number(a.Amount), className: 'money' },
          { key: 'reason', label: 'Reason', field: 'Reason', className: 'wrap' },
          { key: 'createdAt', label: 'Recorded', render: (a) => dateTime(a.CreatedAt), value: (a) => a.CreatedAt, className: 'num' },
        ]}
      />
    </ViewDialog>
  );
}

export function PayPeriods() {
  const [dialog, setDialog] = useState(null); // { kind: 'period' | 'adjustment' | 'adjustments', period? }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const reload = () => setReloadKey((k) => k + 1);

  async function lock(period) {
    const ok = await confirmDialog({
      title: 'Lock pay period',
      message: `Lock ${date(period.StartDate)} to ${date(period.EndDate)}? Entries in it can no longer be edited; later corrections are recorded as adjustments.`,
      confirmLabel: 'Lock',
    });
    if (!ok) return;
    try {
      await api(`/pay-periods/${period.Id}/lock`, { method: 'POST' });
      notify.success('Pay period locked.');
      reload();
    } catch (e) {
      notify.error(e);
    }
  }

  return (
    <Panel>
      {messages}
      <DataList
        load={(query) => api('/pay-periods', { query })}
        reloadKey={reloadKey}
        noun={['pay period', 'pay periods']}
        searchPlaceholder="Search a date (YYYY-MM-DD)"
        defaultSort={{ key: 'start', dir: 'desc' }}
        filters={[{ key: 'status', label: 'Status', options: [['', 'All'], ['Open', 'Open'], ['Locked', 'Locked']] }]}
        toolbarEnd={
          <AddMenu
            items={[
              { label: 'Pay period', onClick: () => setDialog({ kind: 'period' }) },
              { label: 'Adjustment to a locked period', onClick: () => setDialog({ kind: 'adjustment' }) },
            ]}
          />
        }
        columns={[
          { key: 'start', label: 'From', render: (p) => date(p.StartDate), className: 'num', card: 'title' },
          { key: 'end', label: 'To', render: (p) => date(p.EndDate), className: 'num' },
          { key: 'status', label: 'Status', render: (p) => <StatusBadge value={p.Status} /> },
          { key: 'adjustments', label: 'Adjustments', render: (p) => (Number(p.AdjustmentTotal) ? money(p.AdjustmentTotal) : '—'), className: 'money' },
          { key: 'lockedAt', label: 'Locked', render: (p) => dateTime(p.LockedAt), className: 'num' },
        ]}
        actions={(p) =>
          p.Status === 'Open' ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => lock(p)}>Lock</button>
          ) : (
            <>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setDialog({ kind: 'adjustments', period: p })}>Adjustments</button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ kind: 'adjustment', period: p })}>+ Adjustment</button>
            </>
          )
        }
      />
      {dialog?.kind === 'period' && (
        <PayPeriodDialog
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            notify.success(`Pay period ${date(saved.StartDate)} to ${date(saved.EndDate)} added.`);
            reload();
          }}
        />
      )}
      {dialog?.kind === 'adjustment' && (
        <AdjustmentDialog
          payPeriodId={dialog.period?.Id}
          onClose={() => setDialog(null)}
          onSaved={() => {
            notify.success('Adjustment recorded.');
            reload();
          }}
        />
      )}
      {dialog?.kind === 'adjustments' && <AdjustmentsDialog period={dialog.period} onClose={() => setDialog(null)} />}
    </Panel>
  );
}
