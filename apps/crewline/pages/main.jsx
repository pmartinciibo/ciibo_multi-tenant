import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, boot, can, dateTime, errorText, label, money, Rights, url } from './api.js';
import { Entry } from './Entry.jsx';
import { Crew, PayPeriods, Projects } from './Manage.jsx';
import { Activities, LaborCost, Locations } from './Insights.jsx';

function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api('/dashboard').then(setData, setError);
  }, []);
  if (error) return <p className="error">{errorText(error)}</p>;
  if (!data) return <p className="muted">Loading…</p>;

  return (
    <div>
      {data.nextAction && (
        <div className="card">
          {data.nextAction === 'CallOwner' ? (
            <p className="flag">Your last start of day has no end. Call the owner to add the missing end of day.</p>
          ) : (
            <a href={url('/entry')}><button className="big-action">{data.nextAction === 'StartOfDay' ? 'Start of day' : 'End of day'}</button></a>
          )}
        </div>
      )}
      {data.weekCost && (
        <div className="card">
          <div className="muted">Labor cost this week ({data.weekCost.from} to {data.weekCost.to})</div>
          <div className="stat">{money(data.weekCost.total)}</div>
          {data.weekCost.crewWithoutRate.length > 0 && <p className="flag">{data.weekCost.crewWithoutRate.length} crew member(s) have no rate and count as $0.</p>}
        </div>
      )}
      {data.recent && (
        <div className="card">
          <h3>Recent entries</h3>
          <table>
            <thead><tr><th>When</th><th>Type</th><th>Foreman</th><th>Project</th><th>Crew</th><th>Site</th></tr></thead>
            <tbody>
              {data.recent.map((a) => (
                <tr key={a.Id}>
                  <td>{dateTime(a.ActivityWhen)}</td><td>{label(a.ActivityType)}</td><td>{a.ForemanName}</td><td>{a.ProjectName}</td><td>{a.CrewCount}</td>
                  <td>{a.OutsideSite ? <span className="flag">Outside site</span> : 'OK'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.history && (
        <div className="card">
          <h3>My entries (last 30 days)</h3>
          <table>
            <thead><tr><th>When</th><th>Type</th><th>Project</th><th>Crew</th><th>Photo</th></tr></thead>
            <tbody>
              {data.history.map((a) => (
                <tr key={a.Id}>
                  <td>{dateTime(a.ActivityWhen)}</td><td>{label(a.ActivityType)}</td><td>{a.ProjectName}</td><td>{a.CrewCount}</td>
                  <td><a href={url(`/api/v1/crewline/activities/${a.Id}/photo?size=full`)} target="_blank" rel="noreferrer">View</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!data.nextAction && !data.recent && !can(Rights.ViewCosts) && <p className="muted">Nothing to show yet.</p>}
    </div>
  );
}

const screens = { dashboard: Dashboard, entry: Entry, activities: Activities, crew: Crew, projects: Projects, payPeriods: PayPeriods, reports: LaborCost, map: Locations };
const element = document.getElementById('app');
const Screen = screens[element?.dataset.page || boot.page];
if (element && Screen) createRoot(element).render(<Screen />);
