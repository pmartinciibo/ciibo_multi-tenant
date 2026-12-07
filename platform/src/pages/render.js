import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR } from '../config.js';
import { escapeHtml, scriptJson } from '../security.js';
import { hasRight, Rights } from '../rights.js';

const TEMPLATE_FILE = path.join(ROOT_DIR, 'platform', 'templates', 'platform.html');
let cachedTemplate = null;

function template() {
  if (!cachedTemplate || process.env.ENVIRONMENT === 'Development') cachedTemplate = fs.readFileSync(TEMPLATE_FILE, 'utf8');
  return cachedTemplate;
}

// Wraps a page (already wrapped in its application template, for application pages) in the platform template.
export function renderShell({ ctx, user, title, body, bootstrap = {}, scripts = [], styles = [], logoUrl = null }) {
  const brand = ctx.tenant ? ctx.tenant.Name : ctx.application ? ctx.application.Name : 'Ciibo';
  const home = `${ctx.basePath}/`;
  const nav = [];
  if (user) {
    if (!user.isRoot && hasRight(user, Rights.ManageUsers)) nav.push(`<a href="${ctx.basePath}/users">Users</a>`);
    nav.push(`<span class="shell-user">${escapeHtml(user.email || user.phone || '')}</span>`);
    nav.push('<button type="button" class="shell-logout" data-logout>Sign out</button>');
  }
  const values = {
    title: escapeHtml(title ? `${title} · ${brand}` : brand),
    brand: escapeHtml(brand),
    homeHref: escapeHtml(home),
    logo: logoUrl ? `<img class="shell-logo" src="${escapeHtml(logoUrl)}" alt="">` : '',
    nav: nav.join(''),
    body,
    bootstrap: scriptJson({ basePath: ctx.basePath, scope: ctx.scope, ...bootstrap }),
    scripts: scripts.map((src) => `<script type="module" src="${escapeHtml(src)}"></script>`).join('\n  '),
    styles: styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('\n  '),
  };
  return template().replace(/\{\{(\w+)\}\}/g, (match, key) => (key in values ? values[key] : match));
}

export function messagePage(heading, message) {
  return `<section class="shell-message"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(message)}</p></section>`;
}
