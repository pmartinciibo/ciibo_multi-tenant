import React, { useEffect, useState } from 'react';
import {
  api, CheckGroup, confirmDialog, count, DataList, dateTime, ErrorMessage, Field, FormDialog, label, Loading, money, monday, Panel, shiftDate,
  StatusBadge, today, url, useMessages,
} from './api.js';

function localInput(value) {
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const siteBadge = (a) => <StatusBadge value={a.OutsideSite ? 'Outside' : 'OK'} />;

// ---------------------------------------------------------------------------
// Entries: add a missed entry, move an entry's time inside its bounds, or delete it
// ---------------------------------------------------------------------------

// initialForemanId preselects a foreman, for example from a day that was not ended.
export function AddEntryDialog({ onSaved, onClose, initialForemanId = null }) {
  const [foremen, setForemen] = useState([]);
  const [context, setContext] = useState(null);
  const [form, setForm] = useState({ foremanMemberId: '', type: 'EndOfDay', when: '', projectId: '', memberIds: [], notes: '' });
  useEffect(() => {
    api('/admin/foremen').then((d) => setForemen(d.items), () => setForemen([]));
  }, []);
  useEffect(() => {
    if (initialForemanId && foremen.length) chooseForeman(String(initialForemanId));
  }, [foremen]);

  async function chooseForeman(foremanMemberId) {
    setForm((f) => ({ ...f, foremanMemberId }));
    setContext(null);
    if (!foremanMemberId) return;
    const ctx = await api('/admin/activity-context', { query: { foremanMemberId } });
    setContext(ctx);
    const foreman = foremen.find((f) => String(f.Id) === String(foremanMemberId));
    const type = foreman?.nextAllowedType === 'StartOfDay' ? 'StartOfDay' : 'EndOfDay';
    setForm((f) => ({ ...f, type, memberIds: ctx.openStart ? ctx.openStart.Members.map((m) => m.MemberId) : [] }));
  }

  async function save() {
    const base = { foremanMemberId: Number(form.foremanMemberId), when: new Date(form.when).toISOString(), notes: form.notes || null };
    const body = form.type === 'StartOfDay'
      ? { ...base, type: 'StartOfDay', projectId: Number(form.projectId), memberIds: form.memberIds }
      : { ...base, type: 'EndOfDay', members: form.memberIds.map((memberId) => ({ memberId })) };
    onSaved(await api('/admin/activities', { method: 'POST', body }));
  }

  const nameOf = (id) => context?.crew.find((c) => c.Id === id);
  const crewChoices = form.type === 'EndOfDay' && context?.openStart
    ? context.openStart.Members.map((m) => m.MemberId)
    : (context?.crew || []).map((c) => c.Id);

  return (
    <FormDialog title="Add a missed entry" submitLabel="Add entry" onSave={save} onClose={onClose}>
      <div className="form-grid">
        <Field label="Foreman" hint="Next allowed entry in brackets.">
          <select value={form.foremanMemberId} onChange={(e) => chooseForeman(e.target.value)} required>
            <option value="">Choose</option>
            {foremen.map((f) => <option key={f.Id} value={f.Id}>{f.FirstName} {f.LastName} ({label(f.nextAllowedType)})</option>)}
          </select>
        </Field>
        <Field label="Type">
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="StartOfDay">Start of day</option>
            <option value="EndOfDay">End of day</option>
          </select>
        </Field>
        <Field label="When" hint="Not in the future.">
          <input type="datetime-local" value={form.when} max={localInput(new Date())} onChange={(e) => setForm({ ...form, when: e.target.value })} required />
        </Field>
        {form.type === 'StartOfDay' ? (
          <Field label="Project">
            <select value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })} required>
              <option value="">Choose</option>
              {context?.projects.map((p) => <option key={p.Id} value={p.Id}>{p.Name}</option>)}
            </select>
          </Field>
        ) : <div />}
        <CheckGroup
          label="Crew"
          columns
          empty={form.foremanMemberId ? 'No crew members.' : 'Choose a foreman first.'}
          options={crewChoices.map((id) => {
            const person = nameOf(id);
            return { value: id, label: person ? `${person.FirstName} ${person.LastName}` : `Member ${id}` };
          })}
          selected={form.memberIds}
          onChange={(memberIds) => setForm({ ...form, memberIds })}
        />
        <Field label="Notes" full><textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </div>
    </FormDialog>
  );
}

export function EditEntryDialog({ context, onSaved, onClose }) {
  const [form, setForm] = useState({ when: localInput(context.activity.ActivityWhen), notes: context.activity.Notes || '' });
  const { activity, bounds, locked } = context;

  async function save() {
    onSaved(await api(`/admin/activities/${activity.Id}`, { method: 'PUT', body: { activityWhen: new Date(form.when).toISOString(), notes: form.notes || null } }));
  }

  return (
    <FormDialog title={`Edit ${label(activity.ActivityType).toLowerCase()} #${activity.Id}`} submitDisabled={locked} onSave={save} onClose={onClose}>
      {locked && <div className="error-message" role="alert">This date is in a locked pay period and cannot be edited. Record an adjustment instead.</div>}
      <div className="form-grid">
        <Field label="When" hint={`Allowed between ${bounds.after ? dateTime(bounds.after) : 'any time'} and ${bounds.before ? dateTime(bounds.before) : 'now'}.`}>
          <input type="datetime-local" value={form.when} disabled={locked} onChange={(e) => setForm({ ...form, when: e.target.value })} required />
        </Field>
        <div />
        <Field label="Notes" full><textarea rows={4} value={form.notes} disabled={locked} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </div>
    </FormDialog>
  );
}

// Asks, then deletes an entry (a start takes its paired end with it). True when it was deleted.
export async function deleteEntry(a, notify) {
  const start = a.ActivityType === 'StartOfDay';
  const ok = await confirmDialog({
    title: start ? 'Delete start of day' : 'Delete end of day',
    message: start
      ? `Delete ${a.ForemanName}'s start of day on ${dateTime(a.ActivityWhen)} and its paired end? This cannot be undone.`
      : `Delete ${a.ForemanName}'s end of day on ${dateTime(a.ActivityWhen)}? The start becomes open again.`,
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!ok) return false;
  try {
    await api(`/admin/activities/${a.Id}`, { method: 'DELETE' });
    notify.success('Entry deleted.');
    return true;
  } catch (e) {
    notify.error(e);
    return false;
  }
}

// Loads the edit context and opens the edit dialog through setDialog({ kind: 'edit', context }).
export async function openEditEntry(a, setDialog, notify) {
  try {
    setDialog({ kind: 'edit', context: await api(`/admin/activities/${a.Id}/edit-context`) });
  } catch (e) {
    notify.error(e);
  }
}

export function Activities() {
  const [dialog, setDialog] = useState(null); // { kind: 'add' } | { kind: 'edit', context }
  const [reloadKey, setReloadKey] = useState(0);
  const [messages, notify] = useMessages();
  const reload = () => setReloadKey((k) => k + 1);

  const openEdit = (a) => openEditEntry(a, setDialog, notify);
  async function remove(a) {
    if (await deleteEntry(a, notify)) reload();
  }

  return (
    <Panel>
      {messages}
      <DataList
        load={(query) => api('/admin/activities', { query })}
        reloadKey={reloadKey}
        paging="infinite"
        noun={['entry', 'entries']}
        searchPlaceholder="Search foreman, project, notes or ID"
        defaultSort={{ key: 'when', dir: 'desc' }}
        filters={[
          { key: 'from', label: 'From', type: 'date', default: shiftDate(today(), -14) },
          { key: 'to', label: 'To', type: 'date', default: today() },
          { key: 'type', label: 'Type', options: [['', 'All'], ['StartOfDay', 'Start of day'], ['EndOfDay', 'End of day']] },
          { key: 'site', label: 'Site', options: [['', 'All'], ['Outside', 'Outside site'], ['Inside', 'On site']] },
        ]}
        toolbarEnd={<button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'add' })}>+ Add entry</button>}
        columns={[
          { key: 'when', label: 'When', render: (a) => dateTime(a.ActivityWhen), className: 'num', card: 'title' },
          { key: 'type', label: 'Type', render: (a) => label(a.ActivityType) },
          { key: 'foreman', label: 'Foreman', field: 'ForemanName' },
          { key: 'project', label: 'Project', field: 'ProjectName' },
          { key: 'site', label: 'Site', render: siteBadge },
          { key: 'notes', label: 'Notes', render: (a) => a.Notes || '—', className: 'wrap' },
        ]}
        actions={(a) => (
          <>
            {a.HasPhoto ? <a className="btn btn-sm btn-secondary" href={url(`/api/v1/crewline/activities/${a.Id}/photo`)} target="_blank" rel="noreferrer">Photo</a> : null}
            <button type="button" className="btn btn-sm btn-primary" onClick={() => openEdit(a)}>Edit</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(a)}>Delete</button>
          </>
        )}
      />
      {dialog?.kind === 'add' && (
        <AddEntryDialog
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

// ---------------------------------------------------------------------------
// Labor cost
// ---------------------------------------------------------------------------

// A from/to date range kept in the query string, so a refresh or a shared link shows the same report.
function useUrlRange(defaults) {
  const [range, setRange] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const valid = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
    return { from: valid(params.get('from')) ? params.get('from') : defaults.from, to: valid(params.get('to')) ? params.get('to') : defaults.to };
  });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const key of ['from', 'to']) (range[key] && range[key] !== defaults[key] ? params.set(key, range[key]) : params.delete(key));
    const text = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${text ? `?${text}` : ''}`);
  }, [range.from, range.to]);
  return [range, setRange];
}

export function LaborCost() {
  const start = monday(today());
  const [range, setRange] = useUrlRange({ from: start, to: shiftDate(start, 6) });
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!range.from || !range.to) return;
    setReport(null);
    setError(null);
    api('/reports/labor-cost', { query: range }).then(setReport, setError);
  }, [range.from, range.to]);

  return (
    <>
      <Panel>
        <div className="toolbar">
          <label className="filter"><span>From</span><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
          <label className="filter"><span>To</span><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
          <button type="button" className="btn btn-secondary" onClick={() => setRange({ from: start, to: shiftDate(start, 6) })}>This week</button>
          <span className="spacer" />
          <a className="btn btn-secondary" href={url(`/api/v1/crewline/exports/hours.csv?from=${range.from}&to=${range.to}`)}>Download CSV</a>
        </div>
        <ErrorMessage error={error} />
        {!report && !error && <Loading />}
        {report && (
          <>
            <div className="stat-label">Total labor cost ({report.stateCode} overtime rules)</div>
            <div className="stat">{money(report.total)}</div>
            {report.crewWithoutRate.length > 0 && <div className="error-message" style={{ marginTop: 12 }}>{count(report.crewWithoutRate.length)} crew member(s) have no rate and count as $0.</div>}
          </>
        )}
      </Panel>
      {report && (
        <>
          <Panel title="By crew member">
            <DataList
              rows={report.members}
              rowKey={(m) => m.memberId}
              urlState={false}
              noun={['crew member', 'crew members']}
              defaultSort={{ key: 'total', dir: 'desc' }}
              summary={() => `· ${money(report.total)} total.`}
              columns={[
                { key: 'name', label: 'Member', field: 'name', card: 'title' },
                { key: 'regular', label: 'Regular h', field: 'regularHours', className: 'num' },
                { key: 'overtime', label: 'OT h', field: 'overtimeHours', className: 'num' },
                { key: 'double', label: 'DT h', field: 'doubleTimeHours', className: 'num' },
                { key: 'hourly', label: 'Hourly', render: (m) => money(m.hourlyCost), value: (m) => m.hourlyCost, className: 'money' },
                { key: 'daily', label: 'Daily', render: (m) => money(m.dailyCost), value: (m) => m.dailyCost, className: 'money' },
                { key: 'weekly', label: 'Weekly', render: (m) => money(m.weeklyCost), value: (m) => m.weeklyCost, className: 'money' },
                { key: 'adjustments', label: 'Adjustments', render: (m) => money(m.adjustments), value: (m) => m.adjustments, className: 'money' },
                { key: 'total', label: 'Total', render: (m) => <strong>{money(m.total)}</strong>, value: (m) => m.total, className: 'money' },
              ]}
            />
          </Panel>
          <Panel title="By project">
            <DataList
              rows={report.projects}
              rowKey={(p) => p.projectId}
              urlState={false}
              noun={['project', 'projects']}
              defaultSort={{ key: 'cost', dir: 'desc' }}
              columns={[
                { key: 'name', label: 'Project', field: 'name', card: 'title' },
                { key: 'hours', label: 'Hours', field: 'hours', className: 'num' },
                { key: 'cost', label: 'Hourly labor cost', render: (p) => money(p.hourlyCost), value: (p) => p.hourlyCost, className: 'money' },
              ]}
            />
          </Panel>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Locations
// ---------------------------------------------------------------------------

export function Locations() {
  return (
    <Panel>
      <DataList
        load={(query) => api('/map/activities', { query })}
        paging="infinite"
        noun={['located entry', 'located entries']}
        searchPlaceholder="Search foreman, project or ID"
        defaultSort={{ key: 'when', dir: 'desc' }}
        filters={[
          { key: 'from', label: 'From', type: 'date', default: shiftDate(today(), -7) },
          { key: 'to', label: 'To', type: 'date', default: today() },
          { key: 'site', label: 'Site', options: [['', 'All'], ['Outside', 'Outside site'], ['Inside', 'On site']] },
        ]}
        emptyText="No located entries in this date range."
        columns={[
          { key: 'when', label: 'When', render: (a) => dateTime(a.ActivityWhen), className: 'num', card: 'title' },
          { key: 'type', label: 'Type', render: (a) => label(a.ActivityType) },
          { key: 'foreman', label: 'Foreman', field: 'ForemanName' },
          { key: 'project', label: 'Project', field: 'ProjectName' },
          {
            key: 'location',
            label: 'Location',
            render: (a) => (
              <a href={`https://www.openstreetmap.org/?mlat=${a.Latitude}&mlon=${a.Longitude}#map=17/${a.Latitude}/${a.Longitude}`} target="_blank" rel="noreferrer">
                {Number(a.Latitude).toFixed(5)}, {Number(a.Longitude).toFixed(5)}
              </a>
            ),
            className: 'num',
          },
          { key: 'accuracy', label: 'Accuracy', render: (a) => (a.LocationAccuracy == null ? '—' : `±${count(Math.round(a.LocationAccuracy))} m`), className: 'num' },
          { key: 'site', label: 'Site', render: siteBadge },
        ]}
      />
    </Panel>
  );
}
