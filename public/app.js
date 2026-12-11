function loadServerBranding() {
  const exts = ['png', 'jpg', 'jpeg', 'webp'];
  const logo = document.getElementById('serverLogoImg');
  if (logo) {
    let i = 0;
    logo.onload = () => { logo.style.display = 'block'; };
    logo.onerror = () => { if (++i < exts.length) logo.src = `/server-logo.${exts[i]}?v=${Date.now()}`; };
    logo.src = `/server-logo.${exts[0]}?v=${Date.now()}`;
  }
  let j = 0;
  const probe = new Image();
  probe.onload = () => {
    const hdr = document.getElementById('mainHeader');
    if (hdr) {
      hdr.style.backgroundImage = `linear-gradient(180deg, rgba(7,5,4,0.72) 0%, rgba(7,5,4,0.96) 100%), url('${probe.src}')`;
    }
  };
  probe.onerror = () => { if (++j < exts.length) probe.src = `/server-banner.${exts[j]}?v=${Date.now()}`; };
  probe.src = `/server-banner.${exts[0]}?v=${Date.now()}`;
}

function buildAutoStreamUrl(item, type, season, episode, provider) {
  if (!item || !item.id) return '';
  if (provider === 'vidsrcme') {
    return type === 'tv'
      ? `https://vidsrc.me/embed/tv?tmdb=${item.id}&season=${season || 1}&episode=${episode || 1}`
      : `https://vidsrc.me/embed/movie?tmdb=${item.id}`;
  }
  return type === 'tv'
    ? `https://vidsrc.to/embed/tv/${item.id}/${season || 1}/${episode || 1}`
    : `https://vidsrc.to/embed/movie/${item.id}`;
}
function loadServerBranding() {
  const exts = ['png', 'jpg', 'jpeg', 'webp'];
  const logo = document.getElementById('serverLogoImg');
  if (logo) {
    let i = 0;
    logo.onload = () => { logo.style.display = 'block'; };
    logo.onerror = () => { if (++i < exts.length) logo.src = `/server-logo.${exts[i]}?v=${Date.now()}`; };
    logo.src = `/server-logo.${exts[0]}?v=${Date.now()}`;
  }
  let j = 0;
  const probe = new Image();
  probe.onload = () => {
    const hdr = document.getElementById('mainHeader');
    if (hdr) {
      hdr.style.backgroundImage = `linear-gradient(180deg, rgba(7,5,4,0.72) 0%, rgba(7,5,4,0.96) 100%), url('${probe.src}')`;
    }
  };
  probe.onerror = () => { if (++j < exts.length) probe.src = `/server-banner.${exts[j]}?v=${Date.now()}`; };
  probe.src = `/server-banner.${exts[0]}?v=${Date.now()}`;
}
import { DiscordSDK } from '/vendor/discord-sdk.js';

const MOVIE_GENRES = [
  { id: '', name: 'الكل' }, { id: '28', name: 'أكشن' }, { id: '878', name: 'خيال علمي' },
  { id: '53', name: 'إثارة' }, { id: '18', name: 'دراما' }, { id: '27', name: 'رعب' },
  { id: '35', name: 'كوميديا' }, { id: '80', name: 'جريمة' }, { id: '16', name: 'أنيميشن' }
];
const TV_GENRES = [
  { id: '', name: 'الكل' }, { id: '10759', name: 'أكشن ومغامرة' }, { id: '10765', name: 'خيال علمي وفانتازيا' },
  { id: '9648', name: 'غموض' }, { id: '18', name: 'دراما' }, { id: '80', name: 'جريمة' },
  { id: '35', name: 'كوميديا' }, { id: '16', name: 'أنيميشن' }
];

let state = { category: 'movie', genre: '', sort: 'popularity.desc', page: 1, guildId: null, channelId: 'one-zone-main', selectedItem: null, activeRoomState: null, results: [] };
let ws = null, hlsInstance = null, suppressPlayerEvents = false, searchTimeout = null;

function bindUI() {
  document.getElementById('btnMovies').addEventListener('click', () => switchCategory('movie'));
  document.getElementById('btnSeries').addEventListener('click', () => switchCategory('tv'));
  document.getElementById('btnActiveRoom').addEventListener('click', () => { if (state.activeRoomState) applyRemoteState(state.activeRoomState); });
  document.getElementById('searchInput').addEventListener('input', () => { clearTimeout(searchTimeout); searchTimeout = setTimeout(() => { state.page = 1; loadCatalog(); }, 350); });
  document.getElementById('lockGuildBtn').addEventListener('click', lockToCurrentGuild);
  document.getElementById('sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; state.page = 1; loadCatalog(); });
  document.getElementById('submitTmdbBtn').addEventListener('click', submitTmdbKey);
  document.getElementById('prevPageBtn').addEventListener('click', () => { if (state.page > 1) { state.page--; loadCatalog(); window.scrollTo({ top: 0, behavior: 'smooth' }); } });
  document.getElementById('nextPageBtn').addEventListener('click', () => { state.page++; loadCatalog(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  document.getElementById('closeModalBtn').addEventListener('click', closeCinemaModal);
  document.getElementById('trailerBtn').addEventListener('click', playOfficialTrailer);
  document.getElementById('subtitleInput').addEventListener('change', handleSubtitleUpload);
  document.getElementById('startStreamBtn').addEventListener('click', () => { const url = document.getElementById('cloudUrlInput').value.trim(); if (url) loadStreamUrl(url, true); });

  document.getElementById('genreBar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-genre]');
    if (!btn) return;
    state.genre = btn.dataset.genre; state.page = 1; renderGenres(); loadCatalog();
  });

  document.getElementById('catalogGrid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-idx]');
    if (!card) return;
    const item = state.results[Number(card.dataset.idx)];
    if (item) openMediaModal(item);
  });

  document.getElementById('seasonsContainer').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-season]');
    if (!btn || !state.selectedItem) return;
    fetchEpisodes(state.selectedItem.id, Number(btn.dataset.season), btn);
  });

  document.getElementById('episodesContainer').addEventListener('click', (e) => {
    const box = e.target.closest('[data-ep]');
    if (!box || !state.selectedItem) return;
    document.querySelectorAll('.ep-box').forEach(c => c.classList.remove('active'));
    box.classList.add('active');
    const full = `${state.selectedItem.title} - S${box.dataset.season}E${box.dataset.ep}: ${box.dataset.name}`;
    document.getElementById('modalHeaderTitle').textContent = full;
    document.getElementById('heroTitle').textContent = full;
  });
}

async function boot() {
  bindUI(); loadServerBranding();
  const cfg = await (await fetch('/api/config')).json();
  // keep styled title
  if (!cfg.hasTmdb) document.getElementById('tmdbCard').style.display = 'block';

  let insideDiscord = false;
  try {
    if (cfg.clientId && window.location.search.includes('frame_id')) {
      const sdk = new DiscordSDK(cfg.clientId);
      await sdk.ready();
      insideDiscord = true;
      state.guildId = sdk.guildId;
      state.channelId = sdk.channelId || 'one-zone-main';
    }
  } catch (e) { console.warn(e); }

  if (cfg.allowedGuildId) {
    if (!insideDiscord || state.guildId !== cfg.allowedGuildId) {
      document.getElementById('lockedScreen').style.display = 'flex';
      return;
    }
  } else if (insideDiscord && state.guildId) {
    document.getElementById('lockGuildBtn').style.display = 'inline-block';
  }

  connectRoomSocket();
  renderGenres();
  loadCatalog();
  bindVideoEvents();
}

function connectRoomSocket() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'JOIN', channelId: state.channelId }));
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'VIEWERS') document.getElementById('roomBadge').textContent = `👥 ${msg.viewers} في الصالة`;
    else if (msg.type === 'SYNC_STATE') {
      document.getElementById('roomBadge').textContent = `👥 ${msg.viewers} في الصالة`;
      state.activeRoomState = msg.state;
      if (msg.state?.streamUrl) {
        document.getElementById('btnActiveRoom').style.display = 'inline-block';
        applyRemoteState(msg.state);
      }
    } else if (msg.type === 'SUBTITLE_UPDATED' && msg.subtitleVtt) applySubtitleVtt(msg.subtitleVtt);
    else if (msg.type === 'PLAYER_EVENT') {
      const video = document.getElementById('videoPlayer');
      if (!video) return;
      suppressPlayerEvents = true;
      if (Math.abs(video.currentTime - msg.currentTime) > 1.5) video.currentTime = msg.currentTime;
      if (msg.action === 'play') video.play().catch(() => {});
      if (msg.action === 'pause') video.pause();
      setTimeout(() => { suppressPlayerEvents = false; }, 350);
    }
  };
  ws.onclose = () => setTimeout(connectRoomSocket, 3000);
}

function applyRemoteState(rs) {
  document.getElementById('modalHeaderTitle').textContent = rs.title || 'صالة العرض';
  document.getElementById('heroTitle').textContent = rs.title || '';
  document.getElementById('heroOverview').textContent = rs.overview || '';
  const poster = document.getElementById('modalPoster');
  if (rs.poster) { poster.src = rs.poster; poster.style.display = 'block'; }
  document.getElementById('cloudUrlInput').value = rs.streamUrl;
  document.getElementById('cinemaModal').style.display = 'block';
  loadStreamUrl(rs.streamUrl, false);
  if (rs.subtitleVtt) applySubtitleVtt(rs.subtitleVtt);
}

async function lockToCurrentGuild() {
  const btn = document.getElementById('lockGuildBtn');
  if (!state.guildId) { btn.textContent = '⚠️ افتحه من الروم'; return; }
  btn.textContent = '⏳ جاري القفل...';
  try {
    const r = await fetch(`/api/lock-guild?guildId=${encodeURIComponent(state.guildId)}`);
    if (r.ok) {
      btn.style.background = 'rgba(16,185,129,0.2)';
      btn.style.color = '#34d399';
      btn.style.borderColor = '#34d399';
      btn.textContent = '✅ مقفل على ONE ZONE';
      btn.disabled = true;
    } else btn.textContent = '❌ خطأ ' + r.status;
  } catch { btn.textContent = '❌ تعذر الاتصال'; }
}

async function submitTmdbKey() {
  const apiKey = document.getElementById('tmdbKeyInput').value.trim();
  if (!apiKey) return;
  const r = await fetch('/api/tmdb-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey }) });
  if (r.ok) { document.getElementById('tmdbCard').style.display = 'none'; loadCatalog(); }
}

function renderGenres() {
  const list = state.category === 'movie' ? MOVIE_GENRES : TV_GENRES;
  document.getElementById('genreBar').innerHTML = list.map(g => `<button type="button" class="pill ${state.genre === g.id ? 'active' : ''}" data-genre="${g.id}">${g.name}</button>`).join('');
}

function switchCategory(cat) {
  state.category = cat; state.genre = ''; state.page = 1;
  document.getElementById('btnMovies').classList.toggle('active', cat === 'movie');
  document.getElementById('btnSeries').classList.toggle('active', cat === 'tv');
  renderGenres(); loadCatalog();
}

async function loadCatalog() {
  const q = document.getElementById('searchInput').value.trim();
  const data = await (await fetch(`/api/catalog?type=${state.category}&genre=${state.genre}&sort=${state.sort}&q=${encodeURIComponent(q)}&page=${state.page}`)).json();
  if (data.needsKey) { document.getElementById('tmdbCard').style.display = 'block'; document.getElementById('paginationBar').style.display = 'none'; return; }
  document.getElementById('tmdbCard').style.display = 'none';
  document.getElementById('paginationBar').style.display = 'flex';
  document.getElementById('pageIndicator').textContent = `صفحة ${state.page}`;
  state.results = (data.results || []).map(item => ({
    id: item.id,
    type: state.category,
    title: item.title || item.name || 'Untitled',
    year: (item.release_date || item.first_air_date || '').slice(0, 4),
    rating: item.vote_average ? item.vote_average.toFixed(1) : 'N/A',
    overview: item.overview || '',
    poster: item.poster_path ? `/api/img?path=${encodeURIComponent('/w342' + item.poster_path)}` : ''
  }));
  document.getElementById('catalogGrid').innerHTML = state.results.map((item, idx) =>
    `<div class="card" data-idx="${idx}"><span class="rating-tag">⭐ ${item.rating}</span><img src="${item.poster}" alt="" loading="lazy" /><div class="card-body"><div class="card-title">${item.title}</div><div class="card-meta">${item.year}</div></div></div>`
  ).join('');
}

async function openMediaModal(item) {
  state.selectedItem = item;
  document.getElementById('modalHeaderTitle').textContent = item.title;
  document.getElementById('heroTitle').textContent = item.title;
  document.getElementById('heroOverview').textContent = item.overview || 'لا يوجد وصف متاح.';
  const poster = document.getElementById('modalPoster');
  poster.src = item.poster; poster.style.display = item.poster ? 'block' : 'none';
  document.getElementById('cloudUrlInput').value = '';
  document.getElementById('cinemaModal').style.display = 'block';
  const sp = document.getElementById('seriesPicker');
  if (item.type === 'tv') {
    sp.style.display = 'block';
    const tvData = await (await fetch(`/api/tv/${item.id}`)).json();
    const seasons = (tvData.seasons || []).filter(s => s.season_number > 0);
    const c = document.getElementById('seasonsContainer');
    c.innerHTML = seasons.map((s, i) => `<button type="button" class="pill ${i === 0 ? 'active' : ''}" data-season="${s.season_number}">الموسم ${s.season_number}</button>`).join('');
    if (seasons.length) fetchEpisodes(item.id, seasons[0].season_number, c.firstChild);
  } else sp.style.display = 'none';
}

async function fetchEpisodes(tvId, seasonNum, btn) {
  document.querySelectorAll('#seasonsContainer .pill').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const data = await (await fetch(`/api/tv/${tvId}/season/${seasonNum}`)).json();
  document.getElementById('episodesContainer').innerHTML = (data.episodes || []).map(ep =>
    `<div class="ep-box" data-season="${seasonNum}" data-ep="${ep.episode_number}" data-name="${(ep.name || '').replace(/"/g, '&quot;')}"><strong>الحلقة ${ep.episode_number}</strong><div style="color:#94a3b8; margin-top:4px; direction:ltr; text-align:right;">${ep.name || ''}</div></div>`
  ).join('');
}

async function playOfficialTrailer() {
  if (!state.selectedItem) return;
  const data = await (await fetch(`/api/trailer/${state.selectedItem.type}/${state.selectedItem.id}`)).json();
  if (!data.key) return;
  const ytUrl = `https://www.youtube.com/watch?v=${data.key}`;
  document.getElementById('cloudUrlInput').value = ytUrl;
  loadStreamUrl(ytUrl, true);
}

function loadStreamUrl(rawUrl, broadcastChange) {
  const stage = document.getElementById('playerStage');
  const ytMatch = rawUrl.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; }
  if (ytMatch) {
    stage.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${ytMatch[1]}?autoplay=1" allow="autoplay; fullscreen" allowfullscreen></iframe>`;
  } else {
    if (!document.getElementById('videoPlayer')) {
      stage.innerHTML = `<video id="videoPlayer" controls crossorigin="anonymous"></video>`;
      bindVideoEvents();
    }
    const video = document.getElementById('videoPlayer');
    const useProxy = document.getElementById('proxyToggle').checked;
    const finalUrl = (useProxy && /^https?:\/\//i.test(rawUrl)) ? `/api/proxy?url=${encodeURIComponent(rawUrl)}` : rawUrl;
    if (rawUrl.split('?')[0].endsWith('.m3u8') && window.Hls?.isSupported()) {
      hlsInstance = new window.Hls();
      hlsInstance.loadSource(finalUrl);
      hlsInstance.attachMedia(video);
      hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
    } else { video.src = finalUrl; video.play().catch(() => {}); }
  }
  if (broadcastChange && ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'SET_MEDIA', title: document.getElementById('heroTitle').textContent, overview: document.getElementById('heroOverview').textContent, poster: document.getElementById('modalPoster').src, streamUrl: rawUrl }));
  }
}

function handleSubtitleUpload(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    let text = e.target.result;
    if (file.name.toLowerCase().endsWith('.srt')) text = 'WEBVTT\n\n' + text.replace(/\r+/g, '').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    applySubtitleVtt(text);
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'SET_SUBTITLE', subtitleVtt: text }));
  };
  reader.readAsText(file, 'UTF-8');
}

function applySubtitleVtt(vttText) {
  const video = document.getElementById('videoPlayer');
  if (!video) return;
  const url = URL.createObjectURL(new Blob([vttText], { type: 'text/vtt' }));
  video.querySelectorAll('track').forEach(t => t.remove());
  const track = document.createElement('track');
  track.kind = 'subtitles'; track.label = 'العربية'; track.srclang = 'ar'; track.src = url; track.default = true;
  video.appendChild(track);
  if (video.textTracks[0]) video.textTracks[0].mode = 'showing';
}

function bindVideoEvents() {
  const video = document.getElementById('videoPlayer');
  if (!video) return;
  ['play', 'pause', 'seeked'].forEach(evt => {
    video.addEventListener(evt, () => {
      if (suppressPlayerEvents || ws?.readyState !== 1) return;
      ws.send(JSON.stringify({ type: 'PLAYER_EVENT', action: video.paused ? 'pause' : 'play', currentTime: video.currentTime }));
    });
  });
}

function closeCinemaModal() {
  const video = document.getElementById('videoPlayer');
  if (video) { video.pause(); video.src = ''; }
  document.getElementById('cinemaModal').style.display = 'none';
}

boot();
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.id === 'startStreamBtn' ? e.target : null;
  if (!btn) return;
  const urlInput = document.getElementById('cloudUrlInput');
  const provSel = document.getElementById('serverSourceSelect');
  const stage = document.getElementById('playerStage');
  if (!urlInput || urlInput.value.trim() || !stage) return;
  const curItem = window.__currentCinemaItem || (typeof selectedItem !== 'undefined' ? selectedItem : null);
  const curType = window.__currentCinemaType || (typeof currentType !== 'undefined' ? currentType : 'movie');
  const curSeason = window.__currentCinemaSeason || (typeof activeSeason !== 'undefined' ? activeSeason : 1);
  const curEp = window.__currentCinemaEpisode || (typeof activeEpisode !== 'undefined' ? activeEpisode : 1);
  if (curItem && curItem.id) {
    const embedSrc = buildAutoStreamUrl(curItem, curType, curSeason, curEp, provSel ? provSel.value : 'vidsrc');
    stage.innerHTML = `<iframe src="${embedSrc}" allowfullscreen allow="autoplay; fullscreen"></iframe>`;
    e.stopImmediatePropagation();
  }
}, true);