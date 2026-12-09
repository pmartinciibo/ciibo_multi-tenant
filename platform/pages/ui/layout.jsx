import React, { useEffect, useRef, useState } from 'react';

// Sets the header bar's page title (rendered by the server) and the tab title, for pages whose
// title is a record's name that loads after the page.
export function setHeading(text) {
  const heading = document.getElementById('page-title');
  if (heading && text) heading.textContent = text;
  if (text) document.title = document.title.replace(/^[^·]*/, `${text} `);
}

// Names the header's "← Back to …" destination when it is the page one step up and that page is a record
// that loads after this one. When Back follows the tab's trail (static/shell.js), its label is already the
// page you came from, and this leaves it alone.
export function setBackLabel(text) {
  const button = document.getElementById('back-button');
  const label = document.getElementById('back-label');
  if (label && text && !button?.hasAttribute('data-trail')) label.textContent = text;
}

export function Panel({ title, actions, children, className = '' }) {
  return (
    <section className={`panel ${className}`.trim()}>
      {(title || actions) && (
        <div className="panel-head">
          {title ? <h2 className="panel-title">{title}</h2> : <span />}
          {actions && <div className="panel-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

// Links back up a drill-down, for example Applications › Crewline › Tenants. items: [[label, href?], ...]
export function Crumbs({ items }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {items.map(([label, href], i) => (
        <React.Fragment key={i}>
          {i > 0 && ' › '}
          {href ? <a href={href}>{label}</a> : <span aria-current="page">{label}</span>}
        </React.Fragment>
      ))}
    </nav>
  );
}

// A record's values, read-only. items: [[label, value], ...]
export function Details({ items }) {
  return (
    <dl className="details">
      {items.map(([term, value]) => (
        <React.Fragment key={term}>
          <dt>{term}</dt>
          <dd>{value === null || value === undefined || value === '' ? '—' : value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

const BADGE_KINDS = {
  Active: 'success', Enabled: 'success', Open: 'success', Completed: 'success', OK: 'success', Inside: 'success',
  Invited: 'info', Pending: 'info', InProgress: 'info', Paid: 'info', Locked: 'neutral', Free: 'neutral',
  Suspended: 'warning', Outside: 'danger', Disabled: 'danger',
};

export function StatusBadge({ value, kind }) {
  const tone = kind || BADGE_KINDS[value] || 'neutral';
  return <span className={tone === 'neutral' ? 'status-badge' : `status-badge ${tone}`}>{value}</span>;
}

// Dashboard hub: rows of section groups, each a titled stack of nav buttons. Groups with no
// buttons (the user's role cannot use any) are left out; a row with no groups is left out.
export function SectionRow({ children }) {
  const groups = React.Children.toArray(children).filter(Boolean);
  if (!groups.length) return null;
  const size = ['one', '', 'three', 'four', 'five'][Math.min(groups.length, 5) - 1];
  return <div className={`section-group-row ${size}`.trim()}>{groups}</div>;
}

export function SectionGroup({ title, children }) {
  const buttons = React.Children.toArray(children).filter(Boolean);
  if (!buttons.length) return null;
  return (
    <section className="section-group">
      <h2 className="section-group-title">{title}</h2>
      <div className="section-buttons">{buttons}</div>
    </section>
  );
}

// A nav button: a link to a page (href) or an action (onClick). caption/value show side by side.
export function SectionButton({ href, onClick, children, value, valueTone, primary = false }) {
  const className = ['section-btn', value !== undefined && 'with-value', primary && 'primary'].filter(Boolean).join(' ');
  const content = value !== undefined ? (
    <>
      <span>{children}</span>
      <span className={`value ${valueTone || ''}`.trim()}>{value}</span>
    </>
  ) : children;
  return href ? <a className={className} href={href}>{content}</a> : <button type="button" className={className} onClick={onClick}>{content}</button>;
}

// "+ Add ▾": a create button with several modes. items: [{ label, onClick }]. Closes on an outside click.
export function AddMenu({ label = '+ Add', items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => !ref.current?.contains(event.target) && setOpen(false);
    const escape = (event) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <div className="menu-wrap" ref={ref}>
      <button type="button" className="btn btn-primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label} ▾</button>
      {open && (
        <div className="menu" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
