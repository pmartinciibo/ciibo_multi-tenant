import express from 'express';
import multer from 'multer';
import { registerAdminRoutes } from './admin.js';
import { registerForemanRoutes } from './foreman.js';
import { registerManageRoutes } from './manage.js';
import { registerReportRoutes } from './reports.js';

// Crewline's REST API, mounted by the platform under /api/v1/crewline/ after its session and scope checks.
// Success returns the object directly; errors use the platform error body.
export function createApiRouter(services) {
  const router = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
  registerForemanRoutes(router, { services, upload });
  registerAdminRoutes(router, { services });
  registerManageRoutes(router, { services });
  registerReportRoutes(router, { services });
  return router;
}
