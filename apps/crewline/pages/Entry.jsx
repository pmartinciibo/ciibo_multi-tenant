import React, { useEffect, useMemo, useState } from 'react';
import { api, ErrorMessage, Field, label, Loading, Panel, time, url, withWait } from './api.js';

// Best-effort location: the browser asks the user for permission; no fix is still a valid entry.
function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}

// The foreman's start-of-day or end-of-day screen, built for a phone.
export function Entry() {
  const [context, setContext] = useState(null);
  const [error, setError] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [selected, setSelected] = useState([]);
  const [departures, setDepartures] = useState({});
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);

  useEffect(() => {
    api('/entry-context').then((ctx) => {
      setContext(ctx);
      if (ctx.openStart) setSelected(ctx.openStart.crew.map((m) => m.MemberId));
    }, setError);
  }, []);

  if (error && !context) return <Panel><ErrorMessage error={error} /></Panel>;
  if (!context) return <Panel><Loading /></Panel>;
  if (done) {
    return (
      <Panel>
        <div className="success-message">{label(done.type)} saved.</div>
        {done.outsideSite && <div className="error-message" role="alert">The location was outside the project site.</div>}
        <a className="btn btn-primary btn-big" href={url('/')}>Back to Dashboard</a>
      </Panel>
    );
  }
  if (context.nextAction === 'CallOwner') {
    return <Panel><div className="error-message" role="alert">Your last start of day has no end. Call the owner to add the missing end of day.</div></Panel>;
  }

  const isStart = context.nextAction === 'StartOfDay';
  const crew = isStart ? context.crew.map((m) => ({ MemberId: m.Id, FirstName: m.FirstName, LastName: m.LastName })) : context.openStart.crew;
  const leftOff = !isStart && crew.some((m) => !selected.includes(m.MemberId));
  const toggle = (memberId) => setSelected((s) => (s.includes(memberId) ? s.filter((x) => x !== memberId) : [...s, memberId]));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await withWait(async () => {
        const where = await getLocation();
        const data = isStart
          ? { type: 'StartOfDay', projectId: Number(projectId), memberIds: selected, notes: notes || null, ...where }
          : {
              type: 'EndOfDay',
              members: selected.map((memberId) => {
                const hhmm = departures[memberId];
                if (!hhmm) return { memberId };
                const [h, m] = hhmm.split(':').map(Number);
                const out = new Date();
                out.setHours(h, m, 0, 0);
                return { memberId, timeOut: out.toISOString() };
              }),
              notes: notes || null,
              ...where,
            };
        const form = new FormData();
        form.append('data', JSON.stringify(data));
        form.append('photo', photo);
        return { ...(await api('/activities', { method: 'POST', form })), type: data.type };
      }, 'Saving…');
      setDone(result);
    } catch (e) {
      setError(e);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title={isStart ? 'Start of day' : 'End of day'}>
      <ErrorMessage error={error} />
      <form className="form-stack" onSubmit={submit}>
        {isStart ? (
          <Field label="Project">
            <select value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
              <option value="">Choose a project</option>
              {context.projects.map((p) => <option key={p.Id} value={p.Id}>{p.Name}</option>)}
            </select>
          </Field>
        ) : (
          <p className="muted">Started at {time(context.openStart.activityWhen)}. Untick anyone who is not here at the end, or give an early departure time.</p>
        )}
        <div className="field" role="group" aria-labelledby="crew-label">
          <span className="label" id="crew-label">Crew</span>
          <div className="crew-pick">
            {crew.length === 0 && <span className="faint">No crew members to choose.</span>}
            {crew.map((m) => (
              <label key={m.MemberId}>
                <input type="checkbox" checked={selected.includes(m.MemberId)} onChange={() => toggle(m.MemberId)} />
                <span>{m.FirstName} {m.LastName}</span>
                {!isStart && selected.includes(m.MemberId) && (
                  <input
                    type="time"
                    aria-label={`Early departure for ${m.FirstName} ${m.LastName}`}
                    title="Early departure"
                    value={departures[m.MemberId] || ''}
                    onChange={(e) => setDepartures({ ...departures, [m.MemberId]: e.target.value })}
                  />
                )}
              </label>
            ))}
          </div>
        </div>
        <Field label="Photo" hint="Take a photo of the crew or site.">
          <input type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files[0] || null)} required />
        </Field>
        {preview && <img className="photo-preview" src={preview} alt="Photo to upload" />}
        <Field label={`Notes${leftOff ? ' (required: someone is left off)' : ''}`}>
          <textarea value={notes} maxLength={context.notesMaxLength} onChange={(e) => setNotes(e.target.value)} required={leftOff} rows={3} />
        </Field>
        <button className="btn btn-primary btn-big" disabled={busy}>{busy ? 'Saving…' : `Save ${isStart ? 'start' : 'end'} of day`}</button>
      </form>
    </Panel>
  );
}
