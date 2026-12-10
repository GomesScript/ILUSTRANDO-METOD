import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS posts (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      video_file    TEXT    NOT NULL,
      original_name TEXT,
      caption       TEXT    NOT NULL DEFAULT '',
      share_to_feed INTEGER NOT NULL DEFAULT 1,
      scheduled_at  TEXT    NOT NULL,           -- ISO 8601 UTC
      status        TEXT    NOT NULL DEFAULT 'scheduled', -- scheduled | publishing | published | failed
      attempts      INTEGER NOT NULL DEFAULT 0,
      container_id  TEXT,
      media_id      TEXT,
      permalink     TEXT,
      error         TEXT,
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      published_at  TEXT
    );
  `);
  return db;
}

export function postRepo(db) {
  return {
    list() {
      return db.prepare('SELECT * FROM posts ORDER BY scheduled_at DESC').all();
    },
    get(id) {
      return db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
    },
    create({ videoFile, originalName, caption, shareToFeed, scheduledAt }) {
      const r = db
        .prepare(
          `INSERT INTO posts (video_file, original_name, caption, share_to_feed, scheduled_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(videoFile, originalName ?? null, caption ?? '', shareToFeed ? 1 : 0, scheduledAt);
      return this.get(Number(r.lastInsertRowid));
    },
    update(id, fields) {
      const keys = Object.keys(fields);
      if (!keys.length) return this.get(id);
      const sets = keys.map((k) => `${k} = ?`).join(', ');
      db.prepare(`UPDATE posts SET ${sets} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
      return this.get(id);
    },
    remove(id) {
      db.prepare('DELETE FROM posts WHERE id = ?').run(id);
    },
    /** Marca atomicamente como "publishing" os posts vencidos e devolve-os. */
    claimDue(nowIso) {
      const due = db
        .prepare(`SELECT * FROM posts WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at`)
        .all(nowIso);
      const claim = db.prepare(`UPDATE posts SET status = 'publishing', attempts = attempts + 1 WHERE id = ? AND status = 'scheduled'`);
      return due.filter((p) => claim.run(p.id).changes === 1).map((p) => this.get(p.id));
    },
    /** Posts que ficaram presos em "publishing" (ex.: servidor reiniciou) voltam para a fila. */
    recoverStuck() {
      db.prepare(`UPDATE posts SET status = 'scheduled' WHERE status = 'publishing'`).run();
    },
  };
}
