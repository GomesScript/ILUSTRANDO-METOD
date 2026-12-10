/**
 * Cliente mínimo da Instagram Graph API para publicar Reels.
 *
 * Fluxo oficial de publicação de Reels:
 *   1. POST /{ig-user-id}/media  (media_type=REELS, video_url, caption)  -> container id
 *   2. GET  /{container-id}?fields=status_code  até FINISHED (o Instagram baixa e processa o vídeo)
 *   3. POST /{ig-user-id}/media_publish (creation_id=container id)       -> media id
 */
export class InstagramError extends Error {
  constructor(message, details) {
    super(message);
    this.details = details;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createInstagramClient({ userId, token, host, version, fetchImpl = fetch, pollIntervalMs = 5000, pollTimeoutMs = 10 * 60_000 }) {
  const base = `https://${host}/${version}`;

  async function call(method, pathname, params = {}) {
    const url = new URL(`${base}/${pathname}`);
    const body = new URLSearchParams({ ...params, access_token: token });
    let res;
    if (method === 'GET') {
      for (const [k, v] of body) url.searchParams.set(k, v);
      res = await fetchImpl(url, { method });
    } else {
      res = await fetchImpl(url, { method, body });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const msg = data.error?.error_user_msg || data.error?.message || `HTTP ${res.status}`;
      throw new InstagramError(msg, data.error);
    }
    return data;
  }

  return {
    async getAccount() {
      return call('GET', userId, {
        fields: 'id,username,name,profile_picture_url,followers_count,follows_count,media_count',
      });
    },

    async getRecentMedia(limit = 12) {
      const r = await call('GET', `${userId}/media`, {
        fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count',
        limit: String(limit),
      });
      return r.data ?? [];
    },

    async createReelContainer({ videoUrl, caption, shareToFeed = true }) {
      const r = await call('POST', `${userId}/media`, {
        media_type: 'REELS',
        video_url: videoUrl,
        caption: caption ?? '',
        share_to_feed: String(Boolean(shareToFeed)),
      });
      return r.id;
    },

    async waitUntilReady(containerId) {
      const start = Date.now();
      for (;;) {
        const r = await call('GET', containerId, { fields: 'status_code,status' });
        if (r.status_code === 'FINISHED') return;
        if (r.status_code === 'ERROR' || r.status_code === 'EXPIRED') {
          throw new InstagramError(`Falha ao processar vídeo: ${r.status || r.status_code}`, r);
        }
        if (Date.now() - start > pollTimeoutMs) throw new InstagramError('Tempo esgotado aguardando o Instagram processar o vídeo');
        await sleep(pollIntervalMs);
      }
    },

    async publishContainer(containerId) {
      const r = await call('POST', `${userId}/media_publish`, { creation_id: containerId });
      return r.id;
    },

    async getPermalink(mediaId) {
      const r = await call('GET', mediaId, { fields: 'permalink' });
      return r.permalink;
    },
  };
}

/** Cliente falso usado em modo DRY_RUN: simula tudo sem tocar na internet. */
export function createDryRunClient() {
  let n = 0;
  return {
    async getAccount() {
      return { id: 'dry-run', username: 'modo_simulacao', name: 'Modo simulação', followers_count: 0, follows_count: 0, media_count: 0 };
    },
    async getRecentMedia() {
      return [];
    },
    async createReelContainer() {
      return `dry-container-${++n}`;
    },
    async waitUntilReady() {},
    async publishContainer(containerId) {
      return containerId.replace('container', 'media');
    },
    async getPermalink() {
      return null;
    },
  };
}
