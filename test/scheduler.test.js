import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, postRepo } from '../src/db.js';
import { publishPost } from '../src/scheduler.js';
import { createInstagramClient } from '../src/instagram.js';

const quiet = { info() {}, error() {} };

function fakeGraph(responses) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), method: opts.method, body: opts.body ? Object.fromEntries(opts.body) : null });
    const next = responses.shift();
    return { ok: !next.error, status: next.error ? 400 : 200, json: async () => next };
  };
  return { calls, fetchImpl };
}

test('publica um reel seguindo o fluxo container -> status -> publish', async () => {
  const posts = postRepo(openDb(':memory:'));
  const { calls, fetchImpl } = fakeGraph([
    { id: 'C1' },
    { status_code: 'IN_PROGRESS' },
    { status_code: 'FINISHED' },
    { id: 'M1' },
    { permalink: 'https://instagram.com/reel/abc' },
  ]);
  const ig = createInstagramClient({ userId: 'U', token: 'T', host: 'graph.facebook.com', version: 'v23.0', fetchImpl, pollIntervalMs: 1 });
  posts.create({ videoFile: 'v.mp4', caption: 'oi #reels', shareToFeed: true, scheduledAt: new Date(0).toISOString() });
  const [post] = posts.claimDue(new Date().toISOString());

  const done = await publishPost(post, { posts, ig, publicBaseUrl: 'https://exemplo.com', log: quiet });

  assert.equal(done.status, 'published');
  assert.equal(done.media_id, 'M1');
  assert.equal(done.permalink, 'https://instagram.com/reel/abc');
  assert.equal(calls[0].body.media_type, 'REELS');
  assert.equal(calls[0].body.video_url, 'https://exemplo.com/media/v.mp4');
  assert.equal(calls[0].body.caption, 'oi #reels');
  assert.match(calls[3].url, /U\/media_publish$/);
  assert.equal(calls[3].body.creation_id, 'C1');
});

test('marca como falha quando o Instagram devolve erro', async () => {
  const posts = postRepo(openDb(':memory:'));
  const { fetchImpl } = fakeGraph([{ error: { message: 'Token inválido' } }]);
  const ig = createInstagramClient({ userId: 'U', token: 'T', host: 'h', version: 'v', fetchImpl });
  posts.create({ videoFile: 'v.mp4', caption: '', shareToFeed: true, scheduledAt: new Date(0).toISOString() });
  const [post] = posts.claimDue(new Date().toISOString());

  const done = await publishPost(post, { posts, ig, publicBaseUrl: 'https://x', log: quiet });

  assert.equal(done.status, 'failed');
  assert.equal(done.error, 'Token inválido');
});

test('claimDue só pega posts vencidos e não pega duas vezes', () => {
  const posts = postRepo(openDb(':memory:'));
  posts.create({ videoFile: 'a.mp4', scheduledAt: '2000-01-01T00:00:00.000Z' });
  posts.create({ videoFile: 'b.mp4', scheduledAt: '2999-01-01T00:00:00.000Z' });
  const now = new Date().toISOString();
  assert.deepEqual(posts.claimDue(now).map((p) => p.video_file), ['a.mp4']);
  assert.equal(posts.claimDue(now).length, 0);
});
