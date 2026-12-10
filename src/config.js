import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const token = process.env.IG_ACCESS_TOKEN || '';
const userId = process.env.IG_USER_ID || '';

export const config = {
  root,
  port: Number(process.env.PORT || 3000),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),
  uploadsDir: path.join(root, 'uploads'),
  dbFile: process.env.DB_FILE || path.join(root, 'data', 'app.db'),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  schedulerIntervalMs: Number(process.env.SCHEDULER_INTERVAL_MS || 30_000),
  ig: {
    userId,
    token,
    host: process.env.IG_GRAPH_HOST || 'graph.facebook.com',
    version: process.env.IG_API_VERSION || 'v23.0',
  },
  // Sem credenciais, o app roda em modo simulação para dar pra testar tudo localmente.
  dryRun: process.env.DRY_RUN ? process.env.DRY_RUN === 'true' : !(token && userId),
};
