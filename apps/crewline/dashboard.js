import { CrewlineRights as R } from './rights.js';

// The dashboard page. The platform calls it to build the dashboard; App lists it as one of its pages.
export class DashboardPage {
  static mount = 'dashboard';
  static title = 'Dashboard';
  static rights = [R.Foreman, R.ManageUsers, R.ViewCosts, R.ManageProjects];

  constructor(services) {
    this.services = services;
  }

  async build(ctx) {
    return { title: DashboardPage.title, mount: DashboardPage.mount, props: { userName: ctx.user.email || ctx.user.phone } };
  }
}
