import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.js';
import { escapeHtml, scriptJson } from '../security.js';

const TEMPLATE_FILE = path.join(ROOT_DIR, 'platform', 'templates', 'platform.html');
let cachedTemplate = null;

function template() {
  if (!cachedTemplate || process.env.ENVIRONMENT === 'Development') cachedTemplate = fs.readFileSync(TEMPLATE_FILE, 'utf8');
  return cachedTemplate;
}

// The "Ciibo Platform" mark at the top right of every page; it links to the dashboard ("/").
const PLATFORM_MARK = `<svg class="platform-brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
<rect width="32" height="32" rx="8" fill="currentColor" opacity="0.18"/>
<path d="M21.5 11.2A7 7 0 1 0 21.5 20.8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
<circle cx="22.5" cy="16" r="2" fill="currentColor"/></svg>`;

// The page one step up from `path`: drop the last segment until what is left is a page (isPage),
// ending at "/". /applications/3/tenants/7/users -> /applications/3/tenants/7.
export function parentPath(path, isPage = () => true) {
  let parent = path.replace(/\/+$/, '');
  while (parent) {
    parent = parent.slice(0, parent.lastIndexOf('/'));
    if (parent && isPage(parent)) return parent;
  }
  return '/';
}

// Wraps a page (already wrapped in its application template, for application pages) in the platform template.
// The header bar shows the page title, then on the right "← Back to <page>" to the page one step up (backTo,
// a path under the base path, named by backLabel; "/" is the Dashboard) or, on the dashboard (isHome), the
// user and Logout; then the Ciibo Platform mark, which goes to the dashboard. There is no persistent navigation.
// The Back button always names where it goes, never a bare "Back".
export function renderShell({ ctx, user, title, body, isHome = false, backTo = '/', backLabel = null, bootstrap = {}, scripts = [], styles = [], logoUrl = null }) {
  const brand = ctx.tenant ? ctx.tenant.Name : ctx.application ? ctx.application.Name : 'Ciibo';
  const home = `${ctx.basePath}/`;
  const actions = [];
  if (user && isHome) {
    actions.push(`<span class="header-user">${escapeHtml(user.email || user.phone || '')}</span>`);
    actions.push('<button type="button" class="header-button" data-logout>Logout</button>');
  } else if (user) {
    const href = backTo === '/' ? home : `${ctx.basePath}${backTo}`;
    const label = backTo === '/' ? 'Dashboard' : backLabel || 'previous page';
    actions.push(`<a class="back-button" id="back-button" href="${escapeHtml(href)}">← Back to <span id="back-label">${escapeHtml(label)}</span></a>`);
  }
  const values = {
    title: escapeHtml(title && title !== brand ? `${title} · ${brand}` : brand),
    heading: escapeHtml(title || brand),
    logo: logoUrl ? `<img class="header-logo" src="${escapeHtml(logoUrl)}" alt="">` : '',
    actions: actions.join(''),
    platformBrand: `<a class="platform-brand" href="${escapeHtml(home)}" title="Go to the dashboard">${PLATFORM_MARK}<span>Ciibo <strong>Platform</strong></span></a>`,
    body,
    bootstrap: scriptJson({ basePath: ctx.basePath, scope: ctx.scope, ...bootstrap }),
    scripts: scripts.map((src) => `<script type="module" src="${escapeHtml(src)}"></script>`).join('\n  '),
    styles: styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('\n  '),
  };
  return template().replace(/\{\{(\w+)\}\}/g, (match, key) => (key in values ? values[key] : match));
}

export function messagePage(heading, message) {
  return `<section class="panel shell-message"><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(message)}</p></section>`;
}
