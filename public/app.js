const $ = (s) => document.querySelector(s);
const STATUS = { scheduled: 'Agendado', publishing: 'Publicando…', published: 'Publicado', failed: 'Erro' };
let filter = 'all';

async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

async function loadStatus() {
  try {
    const s = await api('/api/status');
    $('#dry-banner').hidden = !s.dryRun;
    const a = s.account;
    $('#account').innerHTML = a
      ? `${a.profile_picture_url ? `<img src="${esc(a.profile_picture_url)}" alt="">` : ''}
         <div><b>@${esc(a.username)}</b><br>${a.followers_count ?? 0} seguidores · ${a.media_count ?? 0} posts</div>`
      : `<span class="msg err">Conta não conectada: ${esc(s.accountError)}</span>`;
  } catch (e) {
    $('#account').textContent = e.message;
  }
}

async function loadPosts() {
  const posts = await api('/api/posts');
  const list = filter === 'all' ? posts : posts.filter((p) => p.status === filter);
  $('#posts').innerHTML = list.length
    ? list.map(renderPost).join('')
    : '<li class="empty" style="display:block;border:none">Nada por aqui ainda.</li>';
}

function renderPost(p) {
  const editable = p.status === 'scheduled' || p.status === 'failed';
  const when = p.status === 'published' ? `Publicado em ${fmt(p.published_at)}` : `Agendado para ${fmt(p.scheduled_at)}`;
  return `<li>
    <video src="/media/${encodeURIComponent(p.video_file)}" muted preload="metadata"></video>
    <div>
      <span class="badge ${p.status}">${STATUS[p.status] ?? p.status}</span>
      <div class="cap">${esc(p.caption) || '<i>(sem legenda)</i>'}</div>
      <div class="meta">${when} · ${esc(p.original_name)}${p.permalink ? ` · <a href="${esc(p.permalink)}" target="_blank" rel="noopener">ver no Instagram</a>` : ''}</div>
      ${p.error ? `<div class="err">${esc(p.error)}</div>` : ''}
    </div>
    <div class="actions">
      ${editable ? `<button data-act="now" data-id="${p.id}">${p.status === 'failed' ? 'Tentar de novo' : 'Publicar agora'}</button>` : ''}
      ${editable ? `<button data-act="edit" data-id="${p.id}" data-caption="${esc(p.caption)}">Editar legenda</button>` : ''}
      ${p.status !== 'publishing' ? `<button data-act="del" data-id="${p.id}">Excluir</button>` : ''}
    </div>
  </li>`;
}

async function loadMedia() {
  try {
    const media = await api('/api/media');
    $('#media').innerHTML = media.length
      ? media
          .map(
            (m) => `<a href="${esc(m.permalink)}" target="_blank" rel="noopener" style="background-image:url('${esc(m.thumbnail_url || m.media_url)}')">
              <span>♥ ${m.like_count ?? 0} · 💬 ${m.comments_count ?? 0}</span></a>`,
          )
          .join('')
      : '<p class="empty">Nenhuma publicação para mostrar.</p>';
  } catch (e) {
    $('#media').innerHTML = `<p class="msg err">${esc(e.message)}</p>`;
  }
}

// ---- Formulário ----
const form = $('#new-post');
const fileInput = form.video;
const drop = $('#drop');

function showPreview(file) {
  const v = $('#preview');
  v.src = URL.createObjectURL(file);
  v.hidden = false;
  $('#drop-text').textContent = file.name;
}
fileInput.addEventListener('change', () => fileInput.files[0] && showPreview(fileInput.files[0]));
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  if (e.dataTransfer.files[0]) {
    fileInput.files = e.dataTransfer.files;
    showPreview(e.dataTransfer.files[0]);
  }
});
form.caption.addEventListener('input', () => ($('#cap-count').textContent = form.caption.value.length));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#form-msg');
  msg.className = 'msg';
  const fd = new FormData();
  fd.append('video', fileInput.files[0]);
  fd.append('caption', form.caption.value);
  fd.append('shareToFeed', String(form.shareToFeed.checked));
  // datetime-local vem no fuso do navegador; convertemos para ISO (UTC).
  if (form.scheduledAt.value) fd.append('scheduledAt', new Date(form.scheduledAt.value).toISOString());
  $('#submit').disabled = true;
  msg.textContent = 'Enviando vídeo…';
  try {
    await api('/api/posts', { method: 'POST', body: fd });
    msg.textContent = 'Reel agendado!';
    form.reset();
    $('#preview').hidden = true;
    $('#drop-text').textContent = 'Clique ou arraste um vídeo (MP4/MOV, 9:16)';
    $('#cap-count').textContent = '0';
    loadPosts();
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  } finally {
    $('#submit').disabled = false;
  }
});

// ---- Ações da fila ----
$('#posts').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  try {
    if (btn.dataset.act === 'now') await api(`/api/posts/${id}/publish-now`, { method: 'POST' });
    if (btn.dataset.act === 'del' && confirm('Excluir este post e o vídeo?')) await api(`/api/posts/${id}`, { method: 'DELETE' });
    if (btn.dataset.act === 'edit') {
      const current = btn.dataset.caption;
      const caption = prompt('Nova legenda:', current);
      if (caption !== null) {
        await api(`/api/posts/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ caption }),
        });
      }
    }
  } catch (err) {
    alert(err.message);
  }
  loadPosts();
});

$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  filter = b.dataset.f;
  document.querySelectorAll('#filters button').forEach((x) => x.classList.toggle('active', x === b));
  loadPosts();
});

loadStatus();
loadPosts();
loadMedia();
setInterval(loadPosts, 10_000);
