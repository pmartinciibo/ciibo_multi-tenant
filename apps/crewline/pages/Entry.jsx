import React, { useEffect, useState } from 'react';
import { api, errorText, label, time, url } from './api.js';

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

  useEffect(() => {
    api('/entry-context').then((ctx) => {
      setContext(ctx);
      if (ctx.openStart) setSelected(ctx.openStart.crew.map((m) => m.MemberId));
    }, setError);
  }, []);

  if (error && !context) return <p className="error">{errorText(error)}</p>;
  if (!context) return <p className="muted">Loading…</p>;
  if (done) {
    return (
      <div className="card">
        <p className="ok">{label(done.type)} saved.{done.outsideSite ? ' The location was outside the project site.' : ''}</p>
        <a href={url('/')}>Back to the dashboard</a>
      </div>
    );
  }
  if (context.nextAction === 'CallOwner') {
    return <p className="card flag">Your last start of day has no end. Call the owner to add the missing end of day.</p>;
  }

  const isStart = context.nextAction === 'StartOfDay';
  const crew = isStart ? context.crew.map((m) => ({ MemberId: m.Id, FirstName: m.FirstName, LastName: m.LastName })) : context.openStart.crew;
  const leftOff = !isStart && crew.some((m) => !selected.includes(m.MemberId));
  const toggle = (memberId) => setSelected((s) => (s.includes(memberId) ? s.filter((x) => x !== memberId) : [...s, memberId]));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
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
      const result = await api('/activities', { method: 'POST', form });
      setDone({ ...result, type: data.type });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>{isStart ? 'Start of day' : 'End of day'}</h2>
      {isStart ? (
        <label>
          Project
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} required>
            <option value="">Choose a project</option>
            {context.projects.map((p) => <option key={p.Id} value={p.Id}>{p.Name}</option>)}
          </select>
        </label>
      ) : (
        <p className="muted">Started at {time(context.openStart.activityWhen)}. Untick anyone who is not here at the end, or give an early departure time.</p>
      )}
      <div className="crew-list">
        {crew.map((m) => (
          <label key={m.MemberId}>
            <input type="checkbox" checked={selected.includes(m.MemberId)} onChange={() => toggle(m.MemberId)} />
            <span>{m.FirstName} {m.LastName}</span>
            {!isStart && selected.includes(m.MemberId) && (
              <input type="time" title="Early departure" value={departures[m.MemberId] || ''} onChange={(e) => setDepartures({ ...departures, [m.MemberId]: e.target.value })} />
            )}
          </label>
        ))}
      </div>
      <label>
        Photo
        <input type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files[0] || null)} required />
      </label>
      {photo && <img className="photo-preview" src={URL.createObjectURL(photo)} alt="" />}
      <label>
        Notes{leftOff ? ' (required: someone is left off)' : ''}
        <textarea value={notes} maxLength={context.notesMaxLength} onChange={(e) => setNotes(e.target.value)} required={leftOff} rows={3} />
      </label>
      <button className="big-action" disabled={busy}>{busy ? 'Saving…' : `Save ${isStart ? 'start' : 'end'} of day`}</button>
      {error && <p className="error">{errorText(error)}</p>}
    </form>
  );
}
