import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  api, can, count, DataList, dateTime, ErrorMessage, label, Loading, money, Panel, Rights, SectionButton, SectionGroup, SectionRow, StatusBadge, url,
} from './api.js';
import { Entry } from './Entry.jsx';
import { Crew, PayPeriods, Projects } from './Manage.jsx';
import { Activities, LaborCost, Locations } from './Insights.jsx';
import { AllEntries } from './AllEntries.jsx';

// The dashboard hub: grouped buttons to each page the user's rights allow (others are hidden),
// then the foreman's next step and recent activity.
function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api('/dashboard').then(setData, setError);
  }, []);
  if (error) return <ErrorMessage error={error} />;
  if (!data) return <Loading />;

  const entryButton = data.nextAction === 'StartOfDay' || data.nextAction === 'EndOfDay';
  return (
    <>
      <SectionRow>
        {data.nextAction && (
          <SectionGroup title="Today">
            {entryButton && <SectionButton href={url('/entry')} primary>{data.nextAction === 'StartOfDay' ? 'Start of day' : 'End of day'}</SectionButton>}
            {data.nextAction === 'CallOwner' && <div className="error-message" role="alert">Your last start of day has no end. Call the owner to add the missing end of day.</div>}          </SectionGroup>
        )}
        <SectionGroup title="Time">
          {can(Rights.ManageUsers) && <SectionButton href={url('/activities')}>Entries</SectionButton>}
          {can(Rights.ManageUsers) && <SectionButton href={url('/map')}>Locations</SectionButton>}
        </SectionGroup>
        <SectionGroup title="Manage">
          {can(Rights.ManageUsers) && <SectionButton href={url('/crew')}>Crew</SectionButton>}
          {can(Rights.ManageProjects) && <SectionButton href={url('/projects')}>Projects</SectionButton>}
          {can(Rights.ManageProjects) && <SectionButton href={url('/pay-periods')}>Pay periods</SectionButton>}
          {can(Rights.ManageUsers) && <SectionButton href={url('/users')}>Users</SectionButton>}
        </SectionGroup>
        <SectionGroup title="Costs">
          {can(Rights.ViewCosts) && (
            <SectionButton href={url('/reports')} value={data.weekCost ? money(data.weekCost.total) : undefined}>Labor cost this week</SectionButton>
          )}
          {data.weekCost?.crewWithoutRate.length > 0 && (
            <p className="section-note flag">{count(data.weekCost.crewWithoutRate.length)} crew member(s) have no rate and count as $0.</p>
          )}
        </SectionGroup>
      </SectionRow>

      {data.recent && (
        <Panel
          title="Recent entries (last 7 days)"
          actions={can(Rights.ManageUsers) && <a className="btn btn-primary btn-sm" href={url('/entries')}>View All</a>}
        >
          <DataList
            rows={data.recent}
            urlState={false}
            noun={['entry', 'entries']}
            defaultSort={{ key: 'when', dir: 'desc' }}
            columns={[
              { key: 'when', label: 'When', render: (a) => dateTime(a.ActivityWhen), value: (a) => a.ActivityWhen, className: 'num', card: 'title' },
              { key: 'type', label: 'Type', render: (a) => label(a.ActivityType), value: (a) => a.ActivityType },
              { key: 'foreman', label: 'Foreman', field: 'ForemanName' },
              { key: 'project', label: 'Project', field: 'ProjectName' },
              { key: 'crew', label: 'Crew', render: (a) => count(a.CrewCount), value: (a) => Number(a.CrewCount), className: 'num' },
              { key: 'site', label: 'Site', render: (a) => <StatusBadge value={a.OutsideSite ? 'Outside' : 'OK'} />, value: (a) => a.OutsideSite },
            ]}
          />
        </Panel>
      )}
      {data.history && (
        <Panel title="My entries (last 30 days)">
          <DataList
            rows={data.history}
            urlState={false}
            noun={['entry', 'entries']}
            defaultSort={{ key: 'when', dir: 'desc' }}
            columns={[
              { key: 'when', label: 'When', render: (a) => dateTime(a.ActivityWhen), value: (a) => a.ActivityWhen, className: 'num', card: 'title' },
              { key: 'type', label: 'Type', render: (a) => label(a.ActivityType), value: (a) => a.ActivityType },
              { key: 'project', label: 'Project', field: 'ProjectName' },
              { key: 'crew', label: 'Crew', render: (a) => count(a.CrewCount), value: (a) => Number(a.CrewCount), className: 'num' },
              { key: 'photo', label: 'Photo', sortable: false, render: (a) => <a href={url(`/api/v1/crewline/activities/${a.Id}/photo?size=full`)} target="_blank" rel="noreferrer">View</a> },
            ]}
          />
        </Panel>
      )}
    </>
  );
}

const screens = { dashboard: Dashboard, entry: Entry, activities: Activities, allEntries: AllEntries, crew: Crew, projects: Projects, payPeriods: PayPeriods, reports: LaborCost, map: Locations };
const element = document.getElementById('app');
const Screen = screens[element?.dataset.page || boot()];
function boot() {
  return JSON.parse(document.getElementById('ciibo-bootstrap')?.textContent || '{}').page;
}
if (element && Screen) createRoot(element).render(<Screen />);
