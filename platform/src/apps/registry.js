import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT_DIR } from '../config.js';
import { notFound } from '../errors.js';

const FOLDER_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const CACHE_MS = 60_000;

export function appFolderPath(folderIdentifier) {
  if (!FOLDER_PATTERN.test(folderIdentifier || '') || folderIdentifier === 'platform') return null;
  return path.join(ROOT_DIR, 'apps', folderIdentifier);
}

export function readManifest(folderIdentifier) {
  const folder = appFolderPath(folderIdentifier);
  if (!folder) return null;
  const file = path.join(folder, 'manifest.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// The app loader. Platform code reaches apps/ only through this class.
export class Registry {
  constructor({ db, createAppServices, logger }) {
    this.db = db;
    this.createAppServices = createAppServices;
    this.logger = logger;
    this.applications = [];
    this.loadedAt = 0;
    this.modules = new Map();
  }

  async refresh() {
    const [rows] = await this.db.query('SELECT * FROM platform_Applications ORDER BY Id');
    this.applications = rows;
    this.loadedAt = Date.now();
    return rows;
  }

  async listApplications() {
    if (!this.loadedAt || Date.now() - this.loadedAt > CACHE_MS) await this.refresh();
    return this.applications;
  }

  async findTenant(applicationId, slug) {
    const [rows] = await this.db.query('SELECT * FROM platform_Tenants WHERE ApplicationId = ? AND Slug = ?', [
      applicationId,
      slug,
    ]);
    return rows[0] || null;
  }

  // Loads apps/{FolderIdentifier}/app.js once and hands it its scoped platform services.
  async appModule(application) {
    const key = application.FolderIdentifier;
    if (this.modules.has(key)) return this.modules.get(key);
    const folder = appFolderPath(key);
    const entry = folder && path.join(folder, 'app.js');
    if (!entry || !fs.existsSync(entry)) throw notFound(`Application folder "${key}" is missing.`, 'AppFolderMissing');
    const { default: AppClass } = await import(pathToFileURL(entry).href);
    const instance = new AppClass({
      application,
      manifest: readManifest(key),
      services: this.createAppServices(application),
    });
    this.modules.set(key, instance);
    return instance;
  }
}
