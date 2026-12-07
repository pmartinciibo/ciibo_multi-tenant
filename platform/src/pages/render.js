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

// Wraps a page (already wrapped in its application template, for application pages) in the platform template.
// The header bar shows the page title. The dashboard (isHome) shows the user and Logout on the right;
// every other page shows "← Back to Dashboard". There is no persistent navigation.
export function renderShell({ ctx, user, title, body, isHome = false, bootstrap = {}, scripts = [], styles = [], logoUrl = null }) {
  const brand = ctx.tenant ? ctx.tenant.Name : ctx.application ? ctx.application.Name : 'Ciibo';
  const home = `${ctx.basePath}/`;
  const actions = [];
  if (user && isHome) {
    actions.push(`<span class="header-user">${escapeHtml(user.email || user.phone || '')}</span>`);
    actions.push('<button type="button" class="header-button" data-logout>Logout</button>');
  } else if (user) {
    actions.push(`<a class="back-button" href="${escapeHtml(home)}">← Back to Dashboard</a>`);
  }
  const values = {
    title: escapeHtml(title && title !== brand ? `${title} · ${brand}` : brand),
    heading: escapeHtml(title || brand),
    logo: logoUrl ? `<img class="header-logo" src="${escapeHtml(logoUrl)}" alt="">` : '',
    actions: actions.join(''),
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
