import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { config } from './config.js';
import { openDb, postRepo } from './db.js';
import { createInstagramClient, createDryRunClient } from './instagram.js';
import { startScheduler } from './scheduler.js';

const MAX_VIDEO_BYTES = 300 * 1024 * 1024; // limite do Instagram para Reels: 300 MB

export function createApp({ posts, ig, cfg, scheduler }) {
  const app = express();
  app.use(express.json());

  // Vídeos precisam ficar públicos: o Instagram baixa por esta rota.
  app.use('/media', express.static(cfg.uploadsDir, { fallthrough: false }));

  // Proteção simples do painel/API com senha (HTTP Basic, usuário qualquer).
  if (cfg.adminPassword) {
    app.use((req, res, next) => {
      const [, b64 = ''] = (req.headers.authorization || '').split(' ');
      const pass = Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':');
      const hash = (s) => crypto.createHash('sha256').update(s).digest();
      const ok = crypto.timingSafeEqual(hash(pass), hash(cfg.adminPassword));
      if (ok) return next();
      res.set('WWW-Authenticate', 'Basic realm="Painel Reels"').status(401).send('Autenticação necessária');
    });
  }

  app.use(express.static(path.join(cfg.root, 'public')));

  const upload = multer({
    storage: multer.diskStorage({
      destination: cfg.uploadsDir,
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
        cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: MAX_VIDEO_BYTES },
    fileFilter: (_req, file, cb) => {
      const ok = ['video/mp4', 'video/quicktime'].includes(file.mimetype);
      cb(ok ? null : new Error('Envie um vídeo MP4 ou MOV'), ok);
    },
  });

  app.get('/api/status', async (_req, res) => {
    let account = null;
    let accountError = null;
    try {
      account = await ig.getAccount();
    } catch (err) {
      accountError = err.message;
    }
    res.json({ dryRun: cfg.dryRun, publicBaseUrl: cfg.publicBaseUrl, account, accountError });
  });

  app.get('/api/media', async (_req, res) => {
    try {
      res.json(await ig.getRecentMedia(12));
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/posts', (_req, res) => res.json(posts.list()));

  app.post('/api/posts', upload.single('video'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Vídeo obrigatório' });
    const when = req.body.scheduledAt ? new Date(req.body.scheduledAt) : new Date();
    if (Number.isNaN(when.getTime())) {
      fs.rmSync(req.file.path, { force: true });
      return res.status(400).json({ error: 'Data de agendamento inválida' });
    }
    const caption = String(req.body.caption ?? '');
    if (caption.length > 2200) {
      fs.rmSync(req.file.path, { force: true });
      return res.status(400).json({ error: 'Legenda passa de 2200 caracteres' });
    }
    const post = posts.create({
      videoFile: req.file.filename,
      originalName: req.file.originalname,
      caption,
      shareToFeed: req.body.shareToFeed !== 'false',
      scheduledAt: when.toISOString(),
    });
    scheduler?.tick();
    res.status(201).json(post);
  });

  app.patch('/api/posts/:id', (req, res) => {
    const post = posts.get(Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Post não encontrado' });
    if (post.status === 'publishing' || post.status === 'published') {
      return res.status(409).json({ error: 'Post já publicado ou em publicação' });
    }
    const fields = {};
    if (req.body.caption !== undefined) fields.caption = String(req.body.caption);
    if (req.body.shareToFeed !== undefined) fields.share_to_feed = req.body.shareToFeed ? 1 : 0;
    if (req.body.scheduledAt !== undefined) {
      const d = new Date(req.body.scheduledAt);
      if (Number.isNaN(d.getTime())) return res.status(400).json({ error: 'Data inválida' });
      fields.scheduled_at = d.toISOString();
    }
    res.json(posts.update(post.id, fields));
  });

  // Recoloca na fila (retry de falha ou "publicar agora").
  app.post('/api/posts/:id/publish-now', (req, res) => {
    const post = posts.get(Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Post não encontrado' });
    if (post.status === 'publishing' || post.status === 'published') {
      return res.status(409).json({ error: 'Post já publicado ou em publicação' });
    }
    const updated = posts.update(post.id, { status: 'scheduled', error: null, scheduled_at: new Date().toISOString() });
    scheduler?.tick();
    res.json(updated);
  });

  app.delete('/api/posts/:id', (req, res) => {
    const post = posts.get(Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Post não encontrado' });
    if (post.status === 'publishing') return res.status(409).json({ error: 'Post em publicação' });
    posts.remove(post.id);
    fs.rmSync(path.join(cfg.uploadsDir, post.video_file), { force: true });
    res.status(204).end();
  });

  app.use((err, _req, res, _next) => {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.status || 400;
    res.status(status).json({ error: err.message });
  });

  return app;
}

// Execução direta: `node src/server.js`
if (import.meta.url === `file://${process.argv[1]}`) {
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const posts = postRepo(openDb(config.dbFile));
  const ig = config.dryRun ? createDryRunClient() : createInstagramClient(config.ig);
  const scheduler = startScheduler({ posts, ig, publicBaseUrl: config.publicBaseUrl, intervalMs: config.schedulerIntervalMs });
  createApp({ posts, ig, cfg: config, scheduler }).listen(config.port, () => {
    console.log(`Painel rodando em http://localhost:${config.port}`);
    if (config.dryRun) console.log('⚠ Modo SIMULAÇÃO (DRY_RUN): nada será postado no Instagram de verdade.');
    if (config.adminPassword === '') console.log('⚠ ADMIN_PASSWORD vazio: painel sem senha.');
  });
}
