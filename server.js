import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';

dotenv.config();
const app = express();
const server = http.createServer(app);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

app.use(express.json({ limit: '5mb' }));
app.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

// --- TMDB PROXY START ---
app.get('/api/tmdb-proxy', async (req, res) => {
  try {
    const endpoint = String(req.query.endpoint || 'movie/popular').replace(/[^a-zA-Z0-9_/-]/g, '');
    const page = parseInt(req.query.page, 10) || 1;
    const apiKey = String(req.query.api_key || '').trim();
    const lang = String(req.query.language || 'en-US').replace(/[^a-zA-Z-]/g, '');
    if (!apiKey) {
      return res.status(400).json({ error: 'Missing TMDB API key' });
    }
    const url = `https://api.themoviedb.org/3/${endpoint}?api_key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&page=${page}`;
    const response = await fetch(url);
    const text = await response.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(response.status).send(text);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Proxy fetch failed' });
  }
});

app.get('/api/tmdb-image', async (req, res) => {
  try {
    const rawPath = String(req.query.path || '');
    const cleanPath = rawPath.replace(/[^a-zA-Z0-9_./-]/g, '');
    if (!cleanPath || !cleanPath.startsWith('/')) {
      return res.status(400).end();
    }
    const size = String(req.query.size || 'w342').replace(/[^a-zA-Z0-9_]/g, '');
    const imgUrl = `https://image.tmdb.org/t/p/${size}${cleanPath}`;
    const response = await fetch(imgUrl);
    if (!response.ok) return res.status(response.status).end();
    const buf = Buffer.from(await response.arrayBuffer());
    res.setHeader('Content-Type', response.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    res.status(502).end();
  }
});
// --- TMDB PROXY END ---

app.use(express.static(path.join(__dirname, 'public'), { etag: false, maxAge: 0 }));

function updateEnvVar(key, value) {
  process.env[key] = value;
  const envPath = path.join(__dirname, '.env');
  let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const regex = new RegExp(`^${key}=.*$`, 'm');
  content = regex.test(content) ? content.replace(regex, `${key}=${value}`) : content + `\n${key}=${value}\n`;
  fs.writeFileSync(envPath, content.trim() + '\n', 'utf8');
}

app.get('/api/config', (req, res) => {
  res.json({
    clientId: process.env.DISCORD_CLIENT_ID || '',
    serverName: process.env.SERVER_NAME || 'ONE ZONE Cinema',
    hasTmdb: Boolean(process.env.TMDB_API_KEY),
    allowedGuildId: process.env.ALLOWED_GUILD_ID || ''
  });
});

app.all('/api/lock-guild', (req, res) => {
  const guildId = String((req.body?.guildId || req.query?.guildId) || '').trim();
  if (!guildId) return res.status(400).json({ error: 'Guild ID required' });
  if (process.env.ALLOWED_GUILD_ID && process.env.ALLOWED_GUILD_ID !== guildId) {
    return res.status(403).json({ error: 'Locked to another server' });
  }
  updateEnvVar('ALLOWED_GUILD_ID', guildId);
  res.json({ ok: true });
});

app.post('/api/tmdb-key', (req, res) => {
  const apiKey = String(req.body?.apiKey || '').trim();
  if (!apiKey) return res.status(400).json({ error: 'API key required' });
  updateEnvVar('TMDB_API_KEY', apiKey);
  res.json({ ok: true });
});

app.get('/api/catalog', async (req, res) => {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.json({ needsKey: true, results: [] });
  const type = req.query.type === 'tv' ? 'tv' : 'movie';
  const q = String(req.query.q || '').trim();
  const genre = String(req.query.genre || '').trim();
  const sort = String(req.query.sort || 'popularity.desc').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  try {
    let url = '';
    if (q) {
      url = `https://api.themoviedb.org/3/search/${type}?api_key=${apiKey}&language=en-US&query=${encodeURIComponent(q)}&page=${page}&include_adult=false`;
    } else if (sort === 'trending') {
      url = `https://api.themoviedb.org/3/trending/${type}/week?api_key=${apiKey}&language=en-US&page=${page}`;
    } else {
      const extra = sort === 'vote_average.desc' ? '&vote_count.gte=300' : '';
      url = `https://api.themoviedb.org/3/discover/${type}?api_key=${apiKey}&language=en-US&sort_by=${encodeURIComponent(sort)}&page=${page}&include_adult=false${extra}${genre ? `&with_genres=${encodeURIComponent(genre)}` : ''}`;
    }
    const r = await fetch(url);
    const data = await r.json();
    if (data.status_code === 7) return res.json({ needsKey: true, results: [] });
    res.json({ needsKey: false, results: data.results || [] });
  } catch { res.status(500).json({ error: 'TMDB error' }); }
});

app.get('/api/tv/:id', async (req, res) => {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.status(400).end();
  try {
    const r = await fetch(`https://api.themoviedb.org/3/tv/${encodeURIComponent(req.params.id)}?api_key=${apiKey}&language=en-US`);
    res.json(await r.json());
  } catch { res.status(500).end(); }
});

app.get('/api/tv/:id/season/:season', async (req, res) => {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.status(400).end();
  try {
    const r = await fetch(`https://api.themoviedb.org/3/tv/${encodeURIComponent(req.params.id)}/season/${encodeURIComponent(req.params.season)}?api_key=${apiKey}&language=en-US`);
    res.json(await r.json());
  } catch { res.status(500).end(); }
});

app.get('/api/trailer/:type/:id', async (req, res) => {
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.status(400).end();
  const type = req.params.type === 'tv' ? 'tv' : 'movie';
  try {
    const r = await fetch(`https://api.themoviedb.org/3/${type}/${encodeURIComponent(req.params.id)}/videos?api_key=${apiKey}&language=en-US`);
    const data = await r.json();
    const vids = data.results || [];
    const t = vids.find(v => v.site === 'YouTube' && v.type === 'Trailer') || vids.find(v => v.site === 'YouTube');
    res.json({ key: t ? t.key : null });
  } catch { res.status(500).end(); }
});

app.get('/api/img', async (req, res) => {
  const imgPath = String(req.query.path || '');
  if (!imgPath.startsWith('/')) return res.status(400).end();
  try {
    const up = await fetch(`https://image.tmdb.org/t/p${imgPath}`);
    if (!up.ok) return res.status(up.status).end();
    res.setHeader('Content-Type', up.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(await up.arrayBuffer()));
  } catch { res.status(502).end(); }
});

app.get('/api/proxy', async (req, res) => {
  const targetUrl = String(req.query.url || '').trim();
  if (!/^https?:\/\//i.test(targetUrl)) return res.status(400).send('Invalid URL');
  try {
    const headers = { 'User-Agent': 'Mozilla/5.0' };
    if (req.headers.range) headers['Range'] = req.headers.range;
    const up = await fetch(targetUrl, { headers });
    const ct = up.headers.get('content-type') || '';
    if (ct.includes('mpegurl') || targetUrl.split('?')[0].endsWith('.m3u8')) {
      const text = await up.text();
      const base = new URL(targetUrl);
      const rewritten = text.split('\n').map(line => {
        const tr = line.trim();
        if (!tr || tr.startsWith('#')) return line;
        return `/api/proxy?url=${encodeURIComponent(new URL(tr, base).toString())}`;
      }).join('\n');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
      return res.send(rewritten);
    }
    res.status(up.status);
    ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach(h => {
      const v = up.headers.get(h);
      if (v) res.setHeader(h, v);
    });
    if (!up.body) return res.end();
    const reader = up.body.getReader();
    req.on('close', () => reader.cancel().catch(() => {}));
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch { if (!res.headersSent) res.status(502).send('Proxy error'); }
});

const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map();
function getRoom(id) {
  if (!rooms.has(id)) rooms.set(id, { clients: new Set(), state: { title: '', overview: '', poster: '', streamUrl: '', subtitleVtt: '', playing: false, currentTime: 0 } });
  return rooms.get(id);
}
function broadcast(id, payload, exclude = null) {
  const room = rooms.get(id);
  if (!room) return;
  const msg = JSON.stringify(payload);
  for (const c of room.clients) if (c !== exclude && c.readyState === 1) c.send(msg);
}

wss.on('connection', (ws) => {
  let ch = null;
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'JOIN') {
        ch = String(msg.channelId || 'one-zone-main');
        const room = getRoom(ch);
        room.clients.add(ws);
        ws.send(JSON.stringify({ type: 'SYNC_STATE', state: room.state, viewers: room.clients.size }));
        broadcast(ch, { type: 'VIEWERS', viewers: room.clients.size }, ws);
        return;
      }
      if (!ch) return;
      const room = getRoom(ch);
      if (msg.type === 'SET_MEDIA') {
        room.state = { ...room.state, title: msg.title || '', overview: msg.overview || '', poster: msg.poster || '', streamUrl: msg.streamUrl || '', playing: true, currentTime: 0 };
        broadcast(ch, { type: 'SYNC_STATE', state: room.state, viewers: room.clients.size }, ws);
      } else if (msg.type === 'SET_SUBTITLE') {
        room.state.subtitleVtt = msg.subtitleVtt || '';
        broadcast(ch, { type: 'SUBTITLE_UPDATED', subtitleVtt: room.state.subtitleVtt }, ws);
      } else if (msg.type === 'PLAYER_EVENT') {
        room.state.playing = msg.action === 'play';
        room.state.currentTime = Number(msg.currentTime) || 0;
        broadcast(ch, { type: 'PLAYER_EVENT', action: msg.action, currentTime: room.state.currentTime }, ws);
      }
    } catch {}
  });
  ws.on('close', () => {
    if (!ch || !rooms.has(ch)) return;
    const room = rooms.get(ch);
    room.clients.delete(ws);
    if (room.clients.size === 0) rooms.delete(ch);
    else broadcast(ch, { type: 'VIEWERS', viewers: room.clients.size });
  });
});

app.get('/privacy', (req, res) => res.send('<html dir="rtl"><body style="background:#080a0f;color:#fff;font-family:sans-serif;padding:40px"><h1>سياسة الخصوصية - ONE ZONE Cinema</h1><p>يُستخدم التطبيق حصرياً لمزامنة المشاهدة الجماعية داخل سيرفر ONE ZONE ولا يتم تخزين أو بيع أي بيانات شخصية للمستخدمين.</p></body></html>'));
app.get('/terms', (req, res) => res.send('<html dir="rtl"><body style="background:#080a0f;color:#fff;font-family:sans-serif;padding:40px"><h1>شروط الاستخدام - ONE ZONE Cinema</h1><p>تطبيق ترفيهي خاص بأعضاء سيرفر ONE ZONE لمشاهدة العروض والروابط السحابية المشتركة داخل الرومات الصوتية.</p></body></html>'));
app.get('/api/room-link', async (req, res) => {
  const token = String(req.query.token || process.env.DISCORD_BOT_TOKEN || '').trim();
  const channelId = String(req.query.channelId || '').trim();
  if (!token || !channelId) return res.status(400).json({ error: 'token and channelId required' });
  const r = await fetch(`https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/invites`, {
    method: 'POST',
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ max_age: 0, max_uses: 0, target_type: 2, target_application_id: process.env.DISCORD_CLIENT_ID })
  });
  const data = await r.json();
  res.status(r.status).json(data.code ? { url: `https://discord.gg/${data.code}` } : data);
});
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`[OK] Server ready on http://localhost:${PORT}`));

// --- LEGAL ROUTES START ---
app.get('/terms', (req, res) => {
  res.send('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>Terms of Service - ONE ZONE Cinema</title><style>body{background:#070504;color:#fff7ed;font-family:Segoe UI,Tahoma,sans-serif;max-width:720px;margin:50px auto;padding:24px;line-height:1.8}h1{color:#fb923c}</style></head><body><h1>شروط الاستخدام - ONE ZONE Cinema</h1><p>هذا التطبيق مخصص لأعضاء سيرفر ONE ZONE على ديسكورد لغرض المشاهدة الجماعية والتفاعل الصوتي.</p><p>يُمنع إساءة استخدام الخدمة أو بث أي محتوى مخالف لقوانين ديسكورد.</p></body></html>');
});

app.get('/privacy', (req, res) => {
  res.send('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>Privacy Policy - ONE ZONE Cinema</title><style>body{background:#070504;color:#fff7ed;font-family:Segoe UI,Tahoma,sans-serif;max-width:720px;margin:50px auto;padding:24px;line-height:1.8}h1{color:#fb923c}</style></head><body><h1>سياسة الخصوصية - ONE ZONE Cinema</h1><p>تطبيق ONE ZONE Cinema يحترم خصوصية الأعضاء ولا يقوم بجمع أو تخزين أو مشاركة أي بيانات شخصية مع أي طرف ثالث.</p><p>يُستخدم معرّف المستخدم في ديسكورد فقط للتحقق من العضوية داخل سيرفر ONE ZONE ومزامنة العرض.</p></body></html>');
});
// --- LEGAL ROUTES END ---