import { createApiRouter } from './api/index.js';
import { DashboardPage } from './dashboard.js';
import { CrewlineRights as R } from './rights.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

// A simple page: a React screen in the Crewline bundle that needs one of the listed rights.
const simplePage = (mount, title, rights) => ({ mount, title, rights });

// Crewline's common class. The platform calls it for every request to the application.
export default class App {
  constructor({ application, manifest, services }) {
    this.application = application;
    this.manifest = manifest;
    this.services = services;
    this.dashboard = new DashboardPage(services);
    this.pageList = {
      '/': this.dashboard,
      '/entry': simplePage('entry', 'Clock in or out', [R.Foreman]),
      '/activities': simplePage('activities', 'Entries', [R.ManageUsers]),
      '/crew': simplePage('crew', 'Crew', [R.ManageUsers]),
      '/projects': simplePage('projects', 'Projects', [R.ManageProjects]),
      '/pay-periods': simplePage('payPeriods', 'Pay periods', [R.ManageProjects]),
      '/reports': simplePage('reports', 'Labor cost', [R.ViewCosts]),
      '/map': simplePage('map', 'Locations', [R.ManageUsers]),
    };
  }

  // Application-level paths that a tenant slug may not use. Crewline has none.
  topLevelPaths() {
    return [];
  }

  // The page for a request, or null for an unknown path.
  async getPage(ctx) {
    const page = this.pageList[ctx.path];
    if (!page) return null;
    const rights = page === this.dashboard ? DashboardPage.rights : page.rights;
    if (!rights.some((bit) => this.services.hasRight(ctx.user, bit))) return { forbidden: true };
    if (page === this.dashboard) return this.dashboard.build(ctx);
    return { title: page.title, mount: page.mount, props: {} };
  }

  // The application template, placed inside the platform template.
  template(ctx, content) {
    const can = (bit) => this.services.hasRight(ctx.user, bit);
    const links = [['/', 'Dashboard', true]];
    links.push(['/entry', 'Clock in/out', can(R.Foreman)]);
    links.push(['/activities', 'Entries', can(R.ManageUsers)]);
    links.push(['/crew', 'Crew', can(R.ManageUsers)]);
    links.push(['/projects', 'Projects', can(R.ManageProjects)]);
    links.push(['/pay-periods', 'Pay periods', can(R.ManageProjects)]);
    links.push(['/reports', 'Labor cost', can(R.ViewCosts)]);
    links.push(['/map', 'Locations', can(R.ManageUsers)]);
    const nav = links
      .filter(([, , show]) => show)
      .map(([path, label]) => `<a href="${escapeHtml(ctx.basePath + path)}"${ctx.path === path ? ' class="active"' : ''}>${escapeHtml(label)}</a>`)
      .join('');
    return `<div class="crewline"><nav class="crewline-nav">${nav}</nav>${content}</div>`;
  }

  scripts() {
    return ['/apps/crewline/build/main.js'];
  }

  styles() {
    return ['/apps/crewline/static.css'];
  }

  createRouter() {
    return createApiRouter(this.services);
  }
}
