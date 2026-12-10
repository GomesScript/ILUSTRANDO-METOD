# Painel de Reels

Painel web para gerenciar uma conta do Instagram e **publicar Reels automaticamente** em data e hora agendadas.

![Painel](docs/painel.png)

## O que já faz

- Upload de vídeo (MP4/MOV, até 300 MB) com pré-visualização
- Legenda (até 2200 caracteres), opção de mostrar no feed
- Agendamento: publica sozinho na hora marcada (ou na hora, se deixar a data vazia)
- Fila com status: Agendado → Publicando → Publicado / Erro, com "Tentar de novo", editar legenda e excluir
- Dados da conta (foto, seguidores, nº de posts) e grade das publicações recentes com curtidas/comentários
- **Modo simulação**: sem credenciais, tudo funciona localmente sem postar de verdade
- Senha opcional para o painel (`ADMIN_PASSWORD`)

## Rodar localmente

Requer Node.js 22.5+ (usa o SQLite embutido do Node).

```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:3000
npm test
```

## Postar de verdade no Instagram

A publicação usa a **API oficial do Instagram (Graph API)**. É preciso:

1. **Conta Profissional** no Instagram (Empresa ou Criador de conteúdo).
2. Um **app no Meta for Developers** (developers.facebook.com) com o produto Instagram e a permissão
   `instagram_content_publish` (além de `instagram_basic` / `instagram_business_basic`).
3. Gerar um **token de acesso de longa duração** e pegar o **ID do usuário do Instagram**.
   Coloque no `.env` em `IG_ACCESS_TOKEN` e `IG_USER_ID`.
   - Login pelo Facebook (conta ligada a uma Página): `IG_GRAPH_HOST=graph.facebook.com`
   - Login pelo Instagram: `IG_GRAPH_HOST=graph.instagram.com`
4. **Hospedar o app numa URL pública com HTTPS** e configurar `PUBLIC_BASE_URL`.
   O Instagram baixa o vídeo dessa URL (`/media/...`), então `localhost` não funciona para postar de verdade.
   Para testar do seu computador, dá para usar um túnel (ex.: ngrok / Cloudflare Tunnel).

Limites da API: ~50 publicações via API a cada 24 h por conta. Vídeo recomendado: 9:16, 1080×1920, H.264 + AAC, 3 s a 15 min.

## Como funciona a publicação

`src/scheduler.js` verifica a fila a cada 30 s. Para cada post vencido:

1. `POST /{ig-user-id}/media` com `media_type=REELS` e `video_url` → cria o container
2. `GET /{container-id}?fields=status_code` até `FINISHED` (o Instagram processa o vídeo)
3. `POST /{ig-user-id}/media_publish` → o Reel vai ao ar

## Estrutura

```
src/config.js      configuração via .env
src/db.js          banco SQLite (tabela posts)
src/instagram.js   cliente da Graph API + cliente de simulação
src/scheduler.js   fila/agendador de publicações
src/server.js      servidor Express (API + painel)
public/            painel web (HTML/CSS/JS puro)
test/              testes (node --test)
```

## Próximos passos sugeridos

- Login com o Instagram pelo próprio painel (OAuth) e renovação automática do token
- Suporte a várias contas
- Calendário visual de postagens
- Capa personalizada do Reel (`cover_url` / `thumb_offset`)
- Armazenar vídeos em um bucket (S3/R2) em vez do disco do servidor
- Deploy (Render, Railway, Fly.io ou VPS)
