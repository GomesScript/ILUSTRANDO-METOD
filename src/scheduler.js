/**
 * Publica um post: cria o container, espera o processamento e publica.
 * Atualiza o registro no banco a cada etapa.
 */
export async function publishPost(post, { posts, ig, publicBaseUrl, log = console }) {
  const videoUrl = `${publicBaseUrl}/media/${encodeURIComponent(post.video_file)}`;
  try {
    let containerId = post.container_id;
    if (!containerId) {
      containerId = await ig.createReelContainer({ videoUrl, caption: post.caption, shareToFeed: !!post.share_to_feed });
      posts.update(post.id, { container_id: containerId });
    }
    await ig.waitUntilReady(containerId);
    const mediaId = await ig.publishContainer(containerId);
    let permalink = null;
    try {
      permalink = await ig.getPermalink(mediaId);
    } catch {
      /* permalink é opcional */
    }
    log.info?.(`[post ${post.id}] publicado: ${mediaId}`);
    return posts.update(post.id, {
      status: 'published',
      media_id: mediaId,
      permalink,
      error: null,
      published_at: new Date().toISOString(),
    });
  } catch (err) {
    log.error?.(`[post ${post.id}] erro: ${err.message}`);
    // Container com erro não pode ser reaproveitado numa nova tentativa.
    return posts.update(post.id, { status: 'failed', error: err.message, container_id: null });
  }
}

export function startScheduler({ posts, ig, publicBaseUrl, intervalMs, log = console }) {
  posts.recoverStuck();
  let running = false;

  async function tick() {
    if (running) return;
    running = true;
    try {
      const due = posts.claimDue(new Date().toISOString());
      for (const post of due) await publishPost(post, { posts, ig, publicBaseUrl, log });
    } finally {
      running = false;
    }
  }

  const timer = setInterval(tick, intervalMs);
  tick();
  return { tick, stop: () => clearInterval(timer) };
}
