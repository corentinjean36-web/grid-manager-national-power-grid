(() => {
  'use strict';

  const SAVE_KEY = 'grid-manager-national-v1';
  const BACKUP_KEY = 'grid-manager-national-backups-v1';
  const DB_NAME = 'grid-manager-national';
  const DB_VERSION = 1;
  const CLOUD_CONFIG_KEY = 'grid-manager-cloud-config-v1';
  const CLOUD_SESSION_KEY = 'grid-manager-cloud-session-v1';
  const CLOUD_TABLE = 'grid_saves';
  const CLOUD_DEFAULT_CONFIG = {
    projectUrl: 'https://xswzrsdjvegifyeqkjlm.supabase.co',
    anonKey: 'sb_publishable_-WSuCtKa4Pj8SiQedXQW5Q_4WnyKq9K'
  };
  const STEP_MINUTES = 10;
  const DAY_STEPS = 144;
  const MAX_CATCHUP_STEPS = 144;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const fmt = (n, digits = 1) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(Number.isFinite(n) ? n : 0);
  const compact = n => new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
  const euro = n => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(n || 0))} €`;
  const shortEuro = n => `${compact(Math.round(n || 0))} €`;
  const byId = id => document.getElementById(id);
  const $ = (sel, parent = document) => parent.querySelector(sel);
  const $$ = (sel, parent = document) => Array.from(parent.querySelectorAll(sel));
  const esc = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const colors = { nuclear: '#65beec', hydro: '#6688f2', wind: '#6edca0', solar: '#b7de72', biomass: '#9bc78b', thermal: '#e8a35e', battery: '#c49aff' };
  const typeNames = { nuclear: 'Nucléaire', hydro: 'Hydraulique', wind: 'Éolien', solar: 'Solaire', biomass: 'Biomasse', thermal: 'Thermique', battery: 'Batterie' };
  const typeIcons = { nuclear: '⚛', hydro: '◉', wind: '✣', solar: '☼', biomass: '♧', thermal: '♨', battery: '▣' };

  const REGION_BASE = [
    { id: 'nordouest', name: 'Nord-Ouest', short: 'N-OUEST', x: 232, y: 112, load: 5100, temp: 13, weather: 'Nuageux', wind: .73, solar: .28, regions: 'Normandie · Bretagne' },
    { id: 'nord', name: 'Hauts-de-France', short: 'NORD', x: 420, y: 75, load: 6900, temp: 12, weather: 'Vent soutenu', wind: .88, solar: .34, regions: 'Hauts-de-France' },
    { id: 'idf', name: 'Île-de-France', short: 'ÎLE-DE-FRANCE', x: 374, y: 167, load: 11300, temp: 14, weather: 'Éclaircies', wind: .32, solar: .50, regions: 'Île-de-France' },
    { id: 'ouest', name: 'Centre-Ouest', short: 'OUEST', x: 208, y: 242, load: 6600, temp: 15, weather: 'Éclaircies', wind: .50, solar: .55, regions: 'Pays de la Loire · Centre-Val de Loire' },
    { id: 'centre', name: 'Grand Est', short: 'EST', x: 530, y: 177, load: 7000, temp: 13, weather: 'Nuageux', wind: .42, solar: .34, regions: 'Grand Est · Bourgogne-Franche-Comté' },
    { id: 'sudouest', name: 'Sud-Ouest', short: 'SUD-OUEST', x: 275, y: 354, load: 8500, temp: 19, weather: 'Ensoleillé', wind: .42, solar: .83, regions: 'Nouvelle-Aquitaine · Occitanie ouest' },
    { id: 'sudest', name: 'Sud-Est', short: 'SUD-EST', x: 495, y: 315, load: 10400, temp: 21, weather: 'Ensoleillé', wind: .38, solar: .76, regions: 'Auvergne-Rhône-Alpes · PACA · Occitanie est' }
  ];
  const LINE_BASE = [
    { id: 'L01', from: 'nordouest', to: 'nord', capacity: 2400, x: .07 },
    { id: 'L02', from: 'nordouest', to: 'idf', capacity: 4200, x: .10 },
    { id: 'L03', from: 'nordouest', to: 'ouest', capacity: 2800, x: .12 },
    { id: 'L04', from: 'nord', to: 'idf', capacity: 3500, x: .08 },
    { id: 'L05', from: 'nord', to: 'centre', capacity: 4100, x: .10 },
    { id: 'L06', from: 'idf', to: 'centre', capacity: 3900, x: .09 },
    { id: 'L07', from: 'idf', to: 'ouest', capacity: 3600, x: .11 },
    { id: 'L08', from: 'idf', to: 'sudest', capacity: 2700, x: .14 },
    { id: 'L09', from: 'ouest', to: 'centre', capacity: 2100, x: .09 },
    { id: 'L10', from: 'ouest', to: 'sudouest', capacity: 2900, x: .10 },
    { id: 'L11', from: 'centre', to: 'sudouest', capacity: 2500, x: .13 },
    { id: 'L12', from: 'centre', to: 'sudest', capacity: 4800, x: .08 }
  ];

  function makeUnit(id, name, region, type, capacity, output, ramp, cost, options = {}) {
    return { id, name, region, type, capacityMW: capacity, outputMW: output, rampUp: ramp, rampDown: ramp * (type === 'nuclear' ? .75 : 1), minMW: options.minMW ?? (type === 'nuclear' ? capacity * .55 : 0), costMWh: cost, status: 'online', availableUntil: 0, repairSteps: 0, variableFactor: 1, built: false, ...options };
  }

  function makeInitialState() {
    const regions = REGION_BASE.map(r => ({ ...r, temp: r.temp, wind: r.wind, solar: r.solar, weather: r.weather, loadMW: r.load, loadShedMW: 0, frequencyHz: 50, alert: false }));
    const units = [
      makeUnit('u-no-n1', 'Paluel 1–2', 'nordouest', 'nuclear', 2600, 2160, 78, 15),
      makeUnit('u-no-n2', 'Penly 1–2', 'nordouest', 'nuclear', 2600, 2180, 78, 15),
      makeUnit('u-no-h1', 'Orne hydro', 'nordouest', 'hydro', 550, 330, 180, 20),
      makeUnit('u-no-w1', 'Parc éolien Manche', 'nordouest', 'wind', 1800, 1060, 600, 0),
      makeUnit('u-no-t1', 'Flamanville thermique', 'nordouest', 'thermal', 520, 160, 260, 92),
      makeUnit('u-n-n1', 'Gravelines 1–6', 'nord', 'nuclear', 5460, 4350, 164, 16),
      makeUnit('u-n-w1', 'Éolien des Hauts-de-France', 'nord', 'wind', 2950, 2290, 1000, 0),
      makeUnit('u-n-t1', 'Bouchain gaz', 'nord', 'thermal', 605, 120, 300, 104),
      makeUnit('u-idf-h1', 'Seine hydraulique', 'idf', 'hydro', 480, 240, 180, 20),
      makeUnit('u-idf-t1', 'Gennevilliers gaz', 'idf', 'thermal', 1660, 480, 830, 105),
      makeUnit('u-idf-s1', 'Boucle biomasse', 'idf', 'biomass', 280, 155, 110, 62),
      makeUnit('u-o-n1', 'Chinon 1–4', 'ouest', 'nuclear', 3600, 2860, 108, 15),
      makeUnit('u-o-n2', 'Dampierre 1–4', 'ouest', 'nuclear', 3600, 2910, 108, 15),
      makeUnit('u-o-h1', 'Vienne hydraulique', 'ouest', 'hydro', 540, 275, 180, 20),
      makeUnit('u-o-w1', 'Éolien Atlantique', 'ouest', 'wind', 2250, 1160, 750, 0),
      makeUnit('u-o-t1', 'Cordemais gaz', 'ouest', 'thermal', 720, 200, 360, 94),
      makeUnit('u-c-n1', 'Cattenom 1–4', 'centre', 'nuclear', 5200, 4180, 156, 16),
      makeUnit('u-c-n2', 'Chooz 1–2', 'centre', 'nuclear', 3000, 2430, 90, 16),
      makeUnit('u-c-h1', 'Rhin hydraulique', 'centre', 'hydro', 800, 410, 260, 19),
      makeUnit('u-c-w1', 'Éolien du Grand Est', 'centre', 'wind', 1490, 610, 500, 0),
      makeUnit('u-so-n1', 'Civaux 1–2', 'sudouest', 'nuclear', 3000, 2430, 90, 15),
      makeUnit('u-so-n2', 'Golfech 1–2', 'sudouest', 'nuclear', 2600, 2110, 78, 15),
      makeUnit('u-so-h1', 'Garonne hydraulique', 'sudouest', 'hydro', 1200, 740, 390, 18),
      makeUnit('u-so-w1', 'Éolien d’Occitanie', 'sudouest', 'wind', 1640, 660, 550, 0),
      makeUnit('u-so-s1', 'Solaire aquitain', 'sudouest', 'solar', 2850, 1710, 900, 0),
      makeUnit('u-se-n1', 'Bugey · Saint-Alban', 'sudest', 'nuclear', 4900, 3880, 147, 15),
      makeUnit('u-se-n2', 'Cruas 1–4', 'sudest', 'nuclear', 3600, 2900, 108, 15),
      makeUnit('u-se-h1', 'Alpes hydraulique', 'sudest', 'hydro', 5300, 3650, 1750, 18),
      makeUnit('u-se-w1', 'Éolien méditerranéen', 'sudest', 'wind', 1120, 425, 370, 0),
      makeUnit('u-se-s1', 'Solaire provençal', 'sudest', 'solar', 3320, 2310, 1050, 0),
      makeUnit('u-se-t1', 'Fos gaz', 'sudest', 'thermal', 1270, 390, 635, 105),
      makeUnit('u-se-b1', 'Méthanisation alpine', 'sudest', 'biomass', 230, 175, 90, 61)
    ];
    const initialOutput = units.reduce((s, u) => s + u.outputMW, 0);
    const totalDemand = regions.reduce((s, r) => s + r.loadMW, 0);
    const timestamp = new Date(2026, 0, 12, 10, 0, 0).getTime();
    return {
      schema: 1, paceVersion: 2, createdAt: Date.now(), timestamp, step: 0, running: false, speed: 4,
      score: 1000, grade: 'A', level: 1, experience: 0, campaignIndex: 0, operatorStreak: 0, bestOperatorStreak: 0,
      cash: 185000000, dayIncome: 0, dayExpense: 0, dayRevenue: 0,
      frequencyHz: 50, demandMW: totalDemand, servedMW: totalDemand, generationMW: initialOutput,
      exchangeTargetMW: 1200, exchangeMW: 1200, curtailmentMW: 0, congestionCost: 0,
      demandReductionFactor: 1, demandReductionUntilStep: 0,
      loadShedMWh: 0, blackoutSteps: 0, totalBlackoutSteps: 0,
      regions, units, lines: LINE_BASE.map(x => ({ ...x, inService: true, outageSteps: 0, repairSteps: 0, flowMW: 0, overloadSteps: 0, temporaryDerate: 1, temporaryDerateUntilStep: 0 })),
      projects: [], decisions: [], events: [{ step: 0, time: '10:00', icon: '✓', type: 'success', title: 'Prise de quart effectuée', detail: 'Le réseau national est équilibré. Bonne conduite, opérateur.' }],
      history: { frequency: [], demand: [], production: [], cash: [] }, ledger: [{ step: 0, label: 'Dotation initiale', amount: 185000000, kind: 'income' }],
      dayStats: { day: 0, frequencySecondsInBand: 0, secondsObserved: 0, interruptions: 0, events: 0 },
      challenges: [
        { id: 'frequency', title: 'Une fréquence exemplaire', text: 'Gardez la fréquence entre 49,90 et 50,10 Hz pendant 2 heures.', goal: 12, progress: 0, reward: 180000, icon: '∿', done: false },
        { id: 'clean', title: 'Miser sur le bas-carbone', text: 'Atteignez au moins 75 % de production bas-carbone pendant une heure.', goal: 6, progress: 0, reward: 125000, icon: '♧', done: false },
        { id: 'exchange', title: 'La solidarité européenne', text: 'Assurez une exportation nette pendant les 60 prochaines minutes.', goal: 6, progress: 0, reward: 90000, icon: '↗', done: false }
      ],
      settings: { autosave: true, motion: true, alerts: true, effects: true },
      selectedRegion: 'idf', weatherFront: 'stable', seed: (Date.now() ^ 0x5f3759df) >>> 0
    };
  }

  function primeInitialDispatch() {
    const date = new Date(state.timestamp);
    for (const region of state.regions) region.loadMW = loadAt(region, date);
    for (const unit of state.units) {
      if (unit.type === 'wind' || unit.type === 'solar') unit.outputMW = Math.min(unit.outputMW, unitAvailability(unit));
    }
    state.demandMW = totalDemand();
    state.exchangeMW = state.exchangeTargetMW;
    const ramps = state.units.map(unit => [unit.rampUp, unit.rampDown]);
    state.units.forEach(unit => { unit.rampUp = unit.capacityMW; unit.rampDown = unit.capacityMW; });
    let mismatch = adjustDispatch(state.demandMW + state.exchangeMW);
    if (mismatch > 0) {
      state.exchangeMW -= Math.min(mismatch, 4200);
      mismatch = adjustDispatch(state.demandMW + state.exchangeMW);
    }
    state.units.forEach((unit, index) => { unit.rampUp = ramps[index][0]; unit.rampDown = ramps[index][1]; });
    state.generationMW = totalGeneration();
    state.servedMW = state.demandMW;
    state.frequencyHz = 50;
    updateRegionalState(powerFlow());
  }

  let state = makeInitialState();
  let database = null;
  let runtimeTimer = null;
  let saveTimer = null;
  let currentView = 'overview';
  let fleetFilter = 'all';
  let deferredInstallPrompt = null;
  let lastSavedAt = 0;
  let mutationLock = false;
  let caughtUpSteps = 0;
  let deviceSaveFoundAtBoot = false;
  let cloudConfig = { ...CLOUD_DEFAULT_CONFIG, ...readStoredObject(CLOUD_CONFIG_KEY, {}) };
  let cloudSession = readStoredObject(CLOUD_SESSION_KEY, null);
  let cloudRevision = null;
  let cloudUploadTimer = null;
  let cloudPendingSnapshot = null;
  let cloudForceUpload = false;
  let cloudUploadBusy = false;
  let cloudConflictRow = null;
  primeInitialDispatch();

  function readStoredObject(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch (_) { return fallback; }
  }

  function cloudIsConfigured() { return !!(cloudConfig?.projectUrl && cloudConfig?.anonKey); }
  function cloudStatusText() {
    if (cloudConflictRow) return 'Deux versions en attente de votre choix';
    if (cloudSession?.access_token) return `Connecté · ${cloudSession.email || 'compte actif'}`;
    if (cloudIsConfigured()) return 'Service prêt · connexion à effectuer';
    return 'Cloud non configuré · sauvegarde locale active';
  }

  function updateCloudStatus() {
    const label = byId('saveStateLabel');
    if (label) label.textContent = cloudStatusText();
    const detail = byId('cloudSettingsStatus');
    if (detail) detail.textContent = cloudStatusText();
  }

  function cloudApiKeyIsUnsafe(key) {
    if (/service_role|sb_secret_/i.test(key)) return true;
    try {
      const part = key.split('.')[1];
      if (!part) return false;
      const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
      return claims.role === 'service_role';
    } catch (_) { return false; }
  }

  function normalizedCloudUrl(value) {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) throw new Error('Utilisez l’adresse HTTPS de votre projet Supabase.');
    return parsed.href.replace(/\/$/, '');
  }

  async function cloudFetch(path, { method = 'GET', body, authenticated = true, prefer = '', retryAuth = true } = {}) {
    if (!cloudIsConfigured()) throw new Error('Ajoutez d’abord l’adresse et la clé publique de votre projet.');
    const headers = { apikey: cloudConfig.anonKey, 'Content-Type': 'application/json' };
    if (authenticated) {
      if (!cloudSession?.access_token) throw new Error('Connectez-vous à votre compte cloud.');
      headers.Authorization = `Bearer ${cloudSession.access_token}`;
    }
    if (prefer) headers.Prefer = prefer;
    let response = await fetch(`${cloudConfig.projectUrl}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.status === 401 && authenticated && retryAuth && cloudSession?.refresh_token) {
      await refreshCloudSession();
      return cloudFetch(path, { method, body, authenticated, prefer, retryAuth: false });
    }
    const raw = await response.text();
    let result = null;
    try { result = raw ? JSON.parse(raw) : null; } catch (_) { result = raw; }
    if (!response.ok) throw new Error(result?.msg || result?.message || result?.error_description || result?.hint || `Service cloud indisponible (${response.status}).`);
    return result;
  }

  function storeCloudSession(session) {
    const providerExpiry = Number(session?.expires_at || 0);
    const expiryMs = providerExpiry ? (providerExpiry < 1000000000000 ? providerExpiry * 1000 : providerExpiry) : Date.now() + (session?.expires_in || 3600) * 1000;
    cloudSession = session?.access_token ? { ...session, expires_at: expiryMs } : null;
    try { if (cloudSession) localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(cloudSession)); else localStorage.removeItem(CLOUD_SESSION_KEY); } catch (_) { /* Local saves remain available if browser storage is full. */ }
    updateCloudStatus();
  }

  async function refreshCloudSession() {
    if (!cloudSession?.refresh_token || !cloudIsConfigured()) { storeCloudSession(null); return false; }
    try {
      const session = await cloudFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: cloudSession.refresh_token }, authenticated: false, retryAuth: false });
      storeCloudSession({ ...session, email: session.user?.email || cloudSession.email });
      return true;
    } catch (error) { storeCloudSession(null); throw error; }
  }

  async function ensureCloudSession() {
    if (!cloudSession?.access_token) return false;
    if (Number(cloudSession.expires_at || 0) < Date.now() + 30000) await refreshCloudSession();
    return !!cloudSession?.access_token;
  }

  function cloudSavePath() {
    return `/rest/v1/${CLOUD_TABLE}?select=save_data,updated_at&user_id=eq.${encodeURIComponent(cloudSession.user.id)}&limit=1`;
  }

  async function getCloudSave() {
    if (!await ensureCloudSession()) throw new Error('Votre session cloud a expiré. Reconnectez-vous.');
    const rows = await cloudFetch(cloudSavePath());
    return Array.isArray(rows) ? rows[0] || null : null;
  }

  function queueCloudSnapshot(snapshot, { force = false, immediate = false } = {}) {
    if (!cloudIsConfigured() || !cloudSession?.access_token) return;
    cloudPendingSnapshot = JSON.parse(JSON.stringify(snapshot));
    cloudForceUpload = cloudForceUpload || force;
    if (cloudUploadTimer) clearTimeout(cloudUploadTimer);
    cloudUploadTimer = window.setTimeout(() => { cloudUploadTimer = null; uploadPendingCloudSave(); }, immediate ? 0 : 1800);
  }

  async function uploadPendingCloudSave() {
    if (cloudUploadBusy || !cloudPendingSnapshot || !cloudSession?.access_token || cloudConflictRow) return;
    cloudUploadBusy = true;
    let failed = false;
    const snapshot = cloudPendingSnapshot;
    const force = cloudForceUpload;
    cloudPendingSnapshot = null;
    cloudForceUpload = false;
    try {
      const current = await getCloudSave();
      if (current && cloudRevision && current.updated_at !== cloudRevision && !force) {
        cloudConflictRow = current;
        cloudPendingSnapshot = snapshot;
        renderCloudConflict(snapshot);
        updateCloudStatus();
        return;
      }
      if (current && !cloudRevision && !force) {
        cloudConflictRow = current;
        cloudPendingSnapshot = snapshot;
        renderCloudConflict(snapshot);
        updateCloudStatus();
        return;
      }
      await cloudFetch(`/rest/v1/${CLOUD_TABLE}?on_conflict=user_id`, {
        method: 'POST', body: { user_id: cloudSession.user.id, save_data: snapshot, updated_at: new Date().toISOString() },
        prefer: 'resolution=merge-duplicates,return=minimal'
      });
      const confirmed = await getCloudSave();
      cloudRevision = confirmed?.updated_at || new Date().toISOString();
      updateCloudStatus();
    } catch (error) {
      failed = true;
      cloudPendingSnapshot = snapshot;
      if (!quietCloudError(error)) toast(`Sauvegarde locale faite · cloud en attente : ${error.message}`, 'warn');
      updateCloudStatus();
    } finally {
      cloudUploadBusy = false;
      if (cloudPendingSnapshot && !cloudConflictRow && !failed && navigator.onLine) queueCloudSnapshot(cloudPendingSnapshot, { force: cloudForceUpload });
    }
  }

  function quietCloudError(error) { return /Failed to fetch|NetworkError|Load failed/i.test(error?.message || ''); }

  function renderCloudConflict(localSnapshot) {
    if (!cloudConflictRow) return;
    const remote = cloudConflictRow.save_data;
    const remoteDate = cloudConflictRow.updated_at ? new Date(cloudConflictRow.updated_at).toLocaleString('fr-FR') : 'date inconnue';
    const body = `<div class="cloud-conflict"><p>Une sauvegarde cloud plus récente existe (${esc(remoteDate)}). Choisissez la version à garder pour éviter d’écraser votre progression.</p><div class="cloud-conflict-actions"><button class="primary-button" id="cloudUseRemote">Charger la sauvegarde cloud · jour ${Math.floor((remote?.step || 0) / DAY_STEPS) + 1}</button><button class="secondary-button" id="cloudKeepLocal">Conserver cette partie · jour ${Math.floor((localSnapshot?.step || 0) / DAY_STEPS) + 1}</button></div></div>`;
    openModal('Deux sauvegardes en présence', 'Choisissez la progression qui doit continuer sur tous vos appareils.', body);
    byId('cloudUseRemote').onclick = async () => { closeModal(); const row = cloudConflictRow; cloudConflictRow = null; await restoreCloudSave(row); };
    byId('cloudKeepLocal').onclick = () => { closeModal(); const row = cloudConflictRow; cloudConflictRow = null; cloudRevision = row?.updated_at || null; queueCloudSnapshot(state, { force: true, immediate: true }); updateCloudStatus(); };
  }

  async function restoreCloudSave(row) {
    if (!row || !isValidSave(row.save_data)) { toast('La sauvegarde cloud est invalide.', 'danger'); return; }
    const saved = row.save_data;
    const fresh = makeInitialState();
    const wasRunning = !!saved.running;
    const elapsedMs = Math.max(0, Date.now() - (saved.lastSimWallTime || saved.savedAt || Date.now()));
    const speedDelay = ({ 1: 1300, 2: 700, 4: 360, 8: 180 })[saved.speed] || 360;
    const requestedSteps = wasRunning ? Math.floor(elapsedMs / speedDelay) : 0;
    caughtUpSteps = Math.min(MAX_CATCHUP_STEPS, requestedSteps);
    state = { ...fresh, ...saved, running: false, lastSimWallTime: 0, speed: saved.paceVersion ? saved.speed : 4, paceVersion: 2, settings: { ...fresh.settings, ...(saved.settings || {}) } };
    state.regions = REGION_BASE.map(base => ({ ...base, ...(saved.regions.find(r => r.id === base.id) || {}) }));
    state.lines = LINE_BASE.map(base => ({ ...base, inService: true, temporaryDerate: 1, temporaryDerateUntilStep: 0, ...(saved.lines.find(l => l.id === base.id) || {}) }));
    state.units = saved.units;
    cloudRevision = row.updated_at;
    deviceSaveFoundAtBoot = true;
    if (caughtUpSteps) {
      for (let i = 0; i < caughtUpSteps; i++) simulationStep({ silent: true });
      addEvent(requestedSteps > MAX_CATCHUP_STEPS ? 'Rattrapage hors ligne plafonné à 24 heures' : 'Rattrapage cloud effectué', `${caughtUpSteps} pas de 10 minutes ont été simulés depuis la dernière sauvegarde.`, 'warning', '◷');
    }
    render();
    await saveState();
    toast('Partie cloud restaurée sur cet appareil.');
  }

  function saveCloudConfigFromForm() {
    const url = normalizedCloudUrl(byId('cloudProjectUrl').value);
    const anonKey = byId('cloudAnonKey').value.trim();
    if (!anonKey || cloudApiKeyIsUnsafe(anonKey)) throw new Error('Collez la clé publique du projet. N’utilisez jamais une clé « secret » ou « service_role ».');
    if (url !== cloudConfig.projectUrl) {
      storeCloudSession(null);
      cloudRevision = null;
    }
    cloudConfig = { projectUrl: url, anonKey };
    localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cloudConfig));
    updateCloudStatus();
  }

  async function cloudAuthenticate({ email, password, createAccount = false }) {
    saveCloudConfigFromForm();
    if (!email || !password) throw new Error('Saisissez votre adresse e-mail et un mot de passe.');
    const endpoint = createAccount ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password';
    const result = await cloudFetch(endpoint, { method: 'POST', body: { email, password }, authenticated: false });
    if (!result?.access_token) {
      toast('Compte créé. Confirmez l’adresse e-mail reçue, puis revenez vous connecter.');
      return;
    }
    storeCloudSession({ ...result, email: result.user?.email || email });
    toast(createAccount ? 'Compte créé et connecté.' : 'Connexion cloud réussie.');
    closeModal();
    await cloudAfterLogin();
  }

  async function cloudAfterLogin() {
    try {
      const remote = await getCloudSave();
      if (!remote || !isValidSave(remote.save_data)) {
        cloudRevision = remote?.updated_at || null;
        queueCloudSnapshot(state, { force: !!remote, immediate: true });
        return;
      }
      cloudRevision = remote.updated_at;
      const localSaved = readStoredObject(SAVE_KEY, null);
      if (!deviceSaveFoundAtBoot && state.step === 0) {
        await restoreCloudSave(remote);
      } else if (Number(remote.save_data.savedAt || 0) === Number(localSaved?.savedAt || 0)) {
        updateCloudStatus();
      } else if (Number(remote.save_data.savedAt || 0) > Number(localSaved?.savedAt || 0)) {
        cloudConflictRow = remote;
        renderCloudConflict(state);
        updateCloudStatus();
      } else {
        queueCloudSnapshot(state, { immediate: true });
      }
    } catch (error) {
      toast(`Connexion cloud établie, synchronisation à vérifier : ${error.message}`, 'warn');
      updateCloudStatus();
    }
  }

  async function openCloudManager() {
    if (cloudConflictRow) { renderCloudConflict(cloudPendingSnapshot || state); return; }
    const connected = !!cloudSession?.access_token;
    const body = `<div class="cloud-intro">La partie reste enregistrée sur cet appareil. Connectez votre compte GRID MANAGER pour la retrouver sur vos autres navigateurs.</div><div class="cloud-form"><label>Adresse du projet<input id="cloudProjectUrl" type="url" inputmode="url" autocomplete="url" placeholder="https://votre-projet.supabase.co" value="${esc(cloudConfig.projectUrl || '')}"></label><label>Clé publique du projet<input id="cloudAnonKey" type="text" autocomplete="off" spellcheck="false" placeholder="sb_publishable_… ou clé anon" value="${esc(cloudConfig.anonKey || '')}"></label><button class="secondary-button" id="cloudConfigSave">Enregistrer le projet</button></div>${connected ? `<div class="cloud-connected"><strong>Connecté : ${esc(cloudSession.email || 'compte actif')}</strong><p>Vos modifications locales sont envoyées automatiquement quand la connexion est disponible.</p><div class="modal-actions"><button class="secondary-button" id="cloudSyncNow">Synchroniser maintenant</button><button class="secondary-button" id="cloudSignOut">Se déconnecter</button></div></div>` : `<div class="cloud-form"><label>Adresse e-mail<input id="cloudEmail" type="email" autocomplete="email" placeholder="vous@exemple.fr"></label><label>Mot de passe<input id="cloudPassword" type="password" autocomplete="current-password" placeholder="Mot de passe du compte GRID MANAGER"></label><div class="modal-actions"><button class="primary-button" id="cloudSignIn">Se connecter</button><button class="secondary-button" id="cloudSignUp">Créer un compte</button></div></div>`}<div class="cloud-footnote">Le projet GRID MANAGER est déjà relié et chaque compte ne peut lire et modifier que sa propre partie. Créez ici votre compte de jeu. <a href="./README.md#synchronisation-cloud" target="_blank" rel="noreferrer">En savoir plus</a>.</div>`;
    openModal('Sauvegarde cloud', cloudStatusText(), body, true);
    byId('cloudConfigSave').onclick = () => { try { saveCloudConfigFromForm(); toast('Projet cloud enregistré sur cet appareil.'); openCloudManager(); } catch (error) { toast(error.message, 'danger'); } };
    if (connected) {
      byId('cloudSyncNow').onclick = () => { queueCloudSnapshot(state, { immediate: true }); closeModal(); toast('Synchronisation en cours…'); };
      byId('cloudSignOut').onclick = async () => {
        try { await cloudFetch('/auth/v1/logout', { method: 'POST' }); } catch (_) { /* Local disconnection still completes. */ }
        storeCloudSession(null); cloudRevision = null; cloudConflictRow = null; cloudPendingSnapshot = null; closeModal(); toast('Déconnecté du cloud. La partie locale reste disponible.');
      };
    } else {
      byId('cloudSignIn').onclick = async () => { try { await cloudAuthenticate({ email: byId('cloudEmail').value.trim(), password: byId('cloudPassword').value }); } catch (error) { toast(`Connexion impossible : ${error.message}`, 'danger'); } };
      byId('cloudSignUp').onclick = async () => { try { await cloudAuthenticate({ email: byId('cloudEmail').value.trim(), password: byId('cloudPassword').value, createAccount: true }); } catch (error) { toast(`Création du compte impossible : ${error.message}`, 'danger'); } };
    }
  }

  function random() {
    let x = state.seed >>> 0;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    state.seed = x >>> 0;
    return (state.seed >>> 0) / 4294967296;
  }

  function dbOpen() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB indisponible'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves');
        if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Ouverture de la sauvegarde impossible'));
    });
  }

  function requestToPromise(req) {
    return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  }

  async function saveState({ quiet = true } = {}) {
    if (mutationLock) return false;
    mutationLock = true;
    const snapshot = JSON.parse(JSON.stringify(state));
    snapshot.savedAt = Date.now();
    let saved = false;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(snapshot));
      const prior = JSON.parse(localStorage.getItem(BACKUP_KEY) || '[]');
      const packed = JSON.stringify(snapshot);
      if (!prior.length || Date.now() - Number(prior[0]?.savedAt || 0) > 60000) {
        prior.unshift({ savedAt: snapshot.savedAt, data: packed });
        localStorage.setItem(BACKUP_KEY, JSON.stringify(prior.slice(0, 4)));
      }
      saved = true;
    } catch (error) {
      console.warn('La sauvegarde locale de secours est pleine ou indisponible.', error);
    }
    try {
      if (!database) database = await dbOpen();
      const tx = database.transaction(['saves', 'backups'], 'readwrite');
      tx.objectStore('saves').put(snapshot, 'current');
      tx.objectStore('backups').put({ id: `backup-${snapshot.savedAt}`, savedAt: snapshot.savedAt, data: snapshot });
      const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      await done;
      saved = true;
      try {
        await new Promise(resolve => {
          const tx2 = database.transaction('backups', 'readwrite');
          tx2.oncomplete = resolve; tx2.onerror = resolve; tx2.onabort = resolve;
          const store = tx2.objectStore('backups');
          const request = store.getAll();
          request.onsuccess = () => request.result.sort((a, b) => b.savedAt - a.savedAt).slice(4).forEach(row => store.delete(row.id));
          request.onerror = resolve;
        });
      } catch (_) { /* The primary save is already committed. */ }
    } catch (error) {
      console.warn('IndexedDB indisponible, la copie locale reste active.', error);
    }
    lastSavedAt = Date.now();
    mutationLock = false;
    if (saved) queueCloudSnapshot(snapshot);
    if (saved) updateCloudStatus();
    else byId('saveStateLabel').textContent = 'Sauvegarde à vérifier';
    if (!quiet) toast(saved ? 'Sauvegarde enregistrée sur cet appareil.' : 'Impossible d’enregistrer. Libérez de l’espace de stockage.', saved ? 'success' : 'danger');
    return saved;
  }

  function isValidSave(data) {
    return !!data && data.schema === 1 && Number.isFinite(data.step) && Array.isArray(data.regions) && data.regions.length === 7 && Array.isArray(data.units) && Array.isArray(data.lines) && data.lines.length === 12 && Number.isFinite(data.cash);
  }

  async function loadState() {
    let candidates = [];
    try { if (!database) database = await dbOpen(); } catch (_) { /* The browser can continue using local storage. */ }
    if (database) {
      try {
        const tx = database.transaction(['saves', 'backups'], 'readonly');
        candidates.push(await requestToPromise(tx.objectStore('saves').get('current')));
        const rows = await requestToPromise(tx.objectStore('backups').getAll());
        rows.sort((a, b) => b.savedAt - a.savedAt).forEach(x => candidates.push(x.data));
      } catch (_) { /* Restore from the local JSON copies below. */ }
    }
    try { candidates.push(JSON.parse(localStorage.getItem(SAVE_KEY) || 'null')); } catch (_) { /* Corrupt current copy; try a backup. */ }
    try {
      const backups = JSON.parse(localStorage.getItem(BACKUP_KEY) || '[]');
      backups.forEach(x => { try { candidates.push(JSON.parse(x.data)); } catch (_) { /* Continue to older copies. */ } });
    } catch (_) { /* A damaged backup index should not prevent starting a fresh game. */ }
    for (const saved of candidates) {
      if (isValidSave(saved)) {
        const fresh = makeInitialState();
        deviceSaveFoundAtBoot = true;
        const wasRunning = !!saved.running;
        const elapsedMs = Math.max(0, Date.now() - (saved.lastSimWallTime || saved.savedAt || Date.now()));
        const speedDelay = ({ 1: 1300, 2: 700, 4: 360, 8: 180 })[saved.speed] || 360;
        const requestedSteps = wasRunning ? Math.floor(elapsedMs / speedDelay) : 0;
        caughtUpSteps = Math.min(MAX_CATCHUP_STEPS, requestedSteps);
        state = { ...fresh, ...saved, speed: saved.paceVersion ? saved.speed : 4, paceVersion: 2, running: false, lastSimWallTime: 0, settings: { ...fresh.settings, ...(saved.settings || {}) } };
        state.regions = REGION_BASE.map(base => ({ ...base, ...(saved.regions.find(r => r.id === base.id) || {}) }));
        state.lines = LINE_BASE.map(base => ({ ...base, inService: true, temporaryDerate: 1, temporaryDerateUntilStep: 0, ...(saved.lines.find(l => l.id === base.id) || {}) }));
        state.units = saved.units;
        if (caughtUpSteps) {
          for (let i = 0; i < caughtUpSteps; i++) simulationStep({ silent: true });
          addEvent(requestedSteps > MAX_CATCHUP_STEPS ? 'Rattrapage hors ligne plafonné à 24 heures' : 'Rattrapage hors ligne effectué', `${caughtUpSteps} pas de 10 minutes ont été simulés pendant l’absence.`, 'warning', '◷');
        }
        return true;
      }
    }
    state = makeInitialState();
    primeInitialDispatch();
    return false;
  }

  function addEvent(title, detail, type = 'success', icon = '✓') {
    state.events.unshift({ step: state.step, time: clockLabel(), title, detail, type, icon });
    state.events = state.events.slice(0, 160);
    state.dayStats.events++;
    if (state.settings.alerts && (type === 'warning' || type === 'danger')) toast(title, type === 'danger' ? 'danger' : 'warn');
  }

  function toast(message, kind = 'success') {
    const node = document.createElement('div');
    node.className = `toast ${kind === 'warn' ? 'warn' : kind === 'danger' ? 'danger' : ''}`;
    node.textContent = message;
    byId('toastStack').appendChild(node);
    window.setTimeout(() => node.remove(), 3500);
  }

  function clockLabel() {
    const date = new Date(state.timestamp);
    return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(date);
  }

  function dateLabel() {
    const date = new Date(state.timestamp);
    const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' }).format(date).replace('.', '');
    return `${day.charAt(0).toUpperCase()}${day.slice(1)}. ${clockLabel()}`;
  }

  function loadAt(region, date) {
    const hour = date.getHours() + date.getMinutes() / 60;
    const daily = .92 + .09 * Math.cos((hour - 19) * Math.PI / 12) + .045 * Math.cos((hour - 8) * Math.PI / 12);
    const tempShift = Math.max(0, 18 - region.temp) * .006 + Math.max(0, region.temp - 23) * .007;
    const weekday = date.getDay() === 0 ? .86 : date.getDay() === 6 ? .94 : 1;
    return region.load * daily * (1 + tempShift) * weekday;
  }

  function unitAvailability(unit) {
    if (unit.status === 'offline' || unit.status === 'outage' || unit.repairSteps > 0 || state.step < (unit.availableUntil || 0)) return 0;
    if (unit.type === 'battery') return Math.min(unit.capacityMW, Math.max(0, (unit.energyRemainingMWh || 0) * 6));
    let factor = unit.variableFactor ?? 1;
    if (unit.type === 'wind') factor = clamp((state.regions.find(r => r.id === unit.region)?.wind || .5) * 1.08, .08, 1);
    if (unit.type === 'solar') {
      const region = state.regions.find(r => r.id === unit.region);
      const hour = new Date(state.timestamp).getHours() + new Date(state.timestamp).getMinutes() / 60;
      const daylight = clamp(Math.sin((hour - 6) / 13 * Math.PI), 0, 1);
      factor = clamp((region?.solar || .5) * daylight * 1.15, 0, 1);
    }
    return Math.max(0, unit.capacityMW * factor);
  }

  function totalGeneration() { return state.units.reduce((sum, u) => sum + u.outputMW, 0); }
  function lineLimit(line) { return line.capacity * (state.step < (line.temporaryDerateUntilStep || 0) ? (line.temporaryDerate || 1) : 1); }
  function groupedGeneration() {
    const out = Object.fromEntries(Object.keys(typeNames).map(k => [k, 0]));
    state.units.forEach(u => { out[u.type] = (out[u.type] || 0) + u.outputMW; });
    return out;
  }

  function totalDemand() { return state.regions.reduce((sum, r) => sum + r.loadMW, 0); }

  function adjustDispatch(requiredMW) {
    const generation = totalGeneration();
    let error = requiredMW - generation;
    state.curtailmentMW = 0;
    if (error < 0) {
      for (const battery of state.units.filter(unit => unit.type === 'battery')) {
        const energyRoom = Math.max(0, battery.energyCapacityMWh - (battery.energyRemainingMWh || 0));
        const charge = Math.min(-error, battery.capacityMW, energyRoom * 6, battery.rampDown);
        if (charge > 1) { battery.outputMW -= charge; error += charge; }
        if (error >= -1) break;
      }
      const order = state.units.slice().sort((a, b) => {
        const priority = { wind: 0, solar: 0, thermal: 1, biomass: 2, hydro: 3, nuclear: 4 };
        return (priority[a.type] ?? 5) - (priority[b.type] ?? 5) || b.costMWh - a.costMWh;
      });
      for (const unit of order) {
        if (error >= -1) break;
        const floor = unit.type === 'nuclear' && unit.status === 'online' ? Math.min(unit.minMW, unitAvailability(unit)) : 0;
        const room = Math.max(0, unit.outputMW - floor);
        const change = Math.min(-error, room, unit.rampDown);
        unit.outputMW -= change;
        error += change;
        if (unit.type === 'wind' || unit.type === 'solar') state.curtailmentMW += change;
      }
    } else {
      const order = state.units.slice().sort((a, b) => a.costMWh - b.costMWh);
      for (const unit of order) {
        if (error <= 1) break;
        const room = Math.max(0, unitAvailability(unit) - unit.outputMW);
        const change = Math.min(error, room, unit.rampUp);
        unit.outputMW += change;
        error -= change;
      }
    }
    return error;
  }

  function solveLinear(matrix, rhs) {
    const n = rhs.length;
    const a = matrix.map((row, i) => [...row, rhs[i]]);
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
      if (Math.abs(a[pivot][col]) < 1e-9) return new Array(n).fill(0);
      [a[col], a[pivot]] = [a[pivot], a[col]];
      const divisor = a[col][col];
      for (let c = col; c <= n; c++) a[col][c] /= divisor;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = a[r][col];
        for (let c = col; c <= n; c++) a[r][c] -= factor * a[col][c];
      }
    }
    return a.map(row => row[n]);
  }

  function powerFlow(extraInjection = null) {
    const ids = state.regions.map(r => r.id);
    const slack = ids.indexOf('idf');
    const injections = ids.map(() => 0);
    for (const unit of state.units) injections[ids.indexOf(unit.region)] += unit.outputMW;
    for (const region of state.regions) injections[ids.indexOf(region.id)] -= region.loadMW - region.loadShedMW;
    injections[slack] -= state.exchangeMW;
    if (extraInjection) for (let i = 0; i < injections.length; i++) injections[i] += extraInjection[i] || 0;
    const net = injections.reduce((a, b) => a + b, 0);
    injections[slack] -= net;
    const active = state.lines.filter(line => line.inService && state.step >= (line.outageUntil || 0));
    const nonSlack = ids.map((_, i) => i).filter(i => i !== slack);
    const reducedIndex = new Map(nonSlack.map((node, i) => [node, i]));
    const matrix = nonSlack.map(() => new Array(nonSlack.length).fill(0));
    for (const line of active) {
      const a = ids.indexOf(line.from), b = ids.indexOf(line.to), susceptance = 1 / line.x;
      if (a !== slack) matrix[reducedIndex.get(a)][reducedIndex.get(a)] += susceptance;
      if (b !== slack) matrix[reducedIndex.get(b)][reducedIndex.get(b)] += susceptance;
      if (a !== slack && b !== slack) {
        matrix[reducedIndex.get(a)][reducedIndex.get(b)] -= susceptance;
        matrix[reducedIndex.get(b)][reducedIndex.get(a)] -= susceptance;
      }
    }
    const thetaReduced = solveLinear(matrix, nonSlack.map(i => injections[i]));
    const theta = new Array(ids.length).fill(0);
    nonSlack.forEach((i, j) => { theta[i] = thetaReduced[j]; });
    for (const line of state.lines) {
      if (!active.includes(line)) { line.flowMW = 0; continue; }
      line.flowMW = (theta[ids.indexOf(line.from)] - theta[ids.indexOf(line.to)]) / line.x;
    }
    return { theta, injections, netMismatchMW: net, ids };
  }

  function ptdfTransfer(fromId, toId) {
    const vector = new Array(state.regions.length).fill(0);
    vector[state.regions.findIndex(r => r.id === fromId)] = 1;
    vector[state.regions.findIndex(r => r.id === toId)] -= 1;
    const base = state.lines.map(l => l.flowMW);
    powerFlow(vector);
    const delta = state.lines.map((l, i) => l.flowMW - base[i]);
    powerFlow();
    return delta;
  }

  function congestionRedispatch() {
    state.congestionCost = 0;
    for (let pass = 0; pass < 5; pass++) {
      powerFlow();
      const overloaded = state.lines.filter(l => l.inService && Math.abs(l.flowMW) > lineLimit(l) * .985).sort((a, b) => Math.abs(b.flowMW / lineLimit(b)) - Math.abs(a.flowMW / lineLimit(a)));
      let moved = false;
      for (const line of overloaded) {
        const sign = Math.sign(line.flowMW);
        const pairs = [];
        for (const source of state.regions) for (const sink of state.regions) {
          if (source.id === sink.id) continue;
          const sensitivity = ptdfTransfer(source.id, sink.id)[state.lines.indexOf(line)] * sign;
          if (sensitivity >= -0.015) continue;
          const ups = state.units.filter(u => u.region === source.id).map(u => ({ unit: u, room: Math.min(unitAvailability(u) - u.outputMW, u.rampUp) })).filter(x => x.room > 1);
          const downs = state.units.filter(u => u.region === sink.id).map(u => ({ unit: u, room: Math.min(xDownRoom(u), u.rampDown) })).filter(x => x.room > 1);
          for (const up of ups) for (const down of downs) {
            const flowBenefit = Math.abs(sensitivity);
            const penalty = Math.max(.05, up.unit.costMWh - down.unit.costMWh + 8);
            pairs.push({ up: up.unit, down: down.unit, room: Math.min(up.room, down.room), sensitivity, score: penalty / flowBenefit });
          }
        }
        pairs.sort((a, b) => a.score - b.score);
        const best = pairs[0];
        if (!best) continue;
        const overload = Math.abs(line.flowMW) - lineLimit(line) * .95;
        const shift = clamp(overload / Math.abs(best.sensitivity), 0, Math.min(best.room, 320));
        if (shift < 1) continue;
        best.up.outputMW += shift;
        best.down.outputMW -= shift;
        state.congestionCost += shift * (best.up.costMWh - best.down.costMWh) / 6;
        moved = true;
      }
      if (!moved) break;
    }
    powerFlow();
  }

  function xDownRoom(unit) {
    const floor = unit.type === 'nuclear' && unit.status === 'online' ? Math.min(unit.minMW, unitAvailability(unit)) : 0;
    return Math.max(0, unit.outputMW - floor);
  }

  function updateWeatherAndDemand() {
    const date = new Date(state.timestamp);
    for (const region of state.regions) {
      if (state.step % 6 === 0) {
        region.wind = clamp(region.wind + (random() - .48) * .14, .08, 1);
        region.solar = clamp(region.solar + (random() - .50) * .09, .1, 1);
        if (random() < .018) {
          region.temp = clamp(region.temp + (random() - .5) * 2.4, -8, 37);
          const weatherSet = ['Éclaircies', 'Nuageux', 'Vent soutenu', 'Pluie', 'Ensoleillé'];
          region.weather = weatherSet[Math.floor(random() * weatherSet.length)];
        }
      }
      region.loadMW = loadAt(region, date) * (state.step < state.demandReductionUntilStep ? state.demandReductionFactor : 1);
    }
  }

  function advanceRepairsAndProjects() {
    for (const unit of state.units) {
      if (unit.repairSteps > 0) {
        unit.repairSteps--;
        if (unit.repairSteps === 0) {
          unit.status = 'online'; unit.outputMW = Math.min(unitAvailability(unit), Math.max(unit.minMW, unit.capacityMW * .4));
          addEvent(`${unit.name} est de nouveau disponible`, 'La réparation du groupe est terminée. Sa puissance remonte au rythme autorisé.', 'success', '✓');
        }
      }
    }
    for (const line of state.lines) {
      if (line.repairSteps > 0) {
        line.repairSteps--;
        if (line.repairSteps === 0) { line.inService = true; line.outageUntil = 0; addEvent(`${line.id} remise en service`, 'La réparation est terminée. Les capacités nominales sont rétablies.', 'success', '✓'); }
      }
    }
    const finished = [];
    for (const project of state.projects) {
      if (project.status !== 'construction') continue;
      project.stepsRemaining--;
      if (project.stepsRemaining <= 0) finished.push(project);
    }
    for (const project of finished) completeProject(project);
  }

  function plantForProject(project) {
    const type = project.type;
    return makeUnit(`built-${Date.now()}-${Math.floor(random() * 1e6)}`, project.name, project.region, type, project.capacityMW, 0, type === 'nuclear' ? project.capacityMW * .03 : project.capacityMW * (type === 'battery' ? .8 : .3), type === 'nuclear' ? 18 : type === 'thermal' ? 90 : 0, { minMW: 0, built: true, ...(type === 'battery' ? { energyCapacityMWh: project.capacityMW * 2, energyRemainingMWh: 0, battery: true } : {}) });
  }

  function completeProject(project) {
    project.status = 'complete';
    if (project.kind === 'line') {
      const line = state.lines.find(l => l.id === project.lineId);
      if (line) line.capacity += project.capacityMW;
      addEvent(`${project.name} livré`, `La capacité de ${project.lineId} augmente durablement de ${project.capacityMW} MW.`, 'success', '＋');
    } else {
      const unit = plantForProject(project);
      unit.outputMW = Math.min(unit.capacityMW, unit.type === 'wind' ? unitAvailability(unit) * .72 : unit.type === 'solar' ? unitAvailability(unit) * .65 : unit.type === 'hydro' ? unit.capacityMW * .38 : unit.type === 'battery' ? 0 : unit.capacityMW * .5);
      state.units.push(unit);
      addEvent(`${project.name} mis en service`, `${typeNames[project.type]} · ${project.capacityMW} MW ajoutés au parc ${project.region}.`, 'success', '＋');
    }
    project.status = 'complete';
  }

  function randomIncident() {
    if (state.decisions.length >= 2 || random() > .005) return;
    const types = [
      { title: 'Vague de froid en approche', description: 'Une arrivée d’air froid va accroître la demande résidentielle des prochaines heures.', accept: 'Activer l’effacement volontaire', decline: 'Gérer la pointe par le marché', cost: 95000, effect: 'reserve', icon: '❄' },
      { title: 'Réserve hydraulique sollicitée', description: 'Les équipes proposent de mobiliser les réserves hydrauliques afin de sécuriser la pointe du soir.', accept: 'Mobiliser les réserves', decline: 'Préserver les stocks', cost: 70000, effect: 'hydro', icon: '≈' },
      { title: 'Alerte sur un couloir de transit', description: 'Un contrôle de sûreté recommande une réduction préventive du transit sur une ligne du réseau.', accept: 'Réduire temporairement le transit', decline: 'Maintenir le programme', cost: 28000, effect: 'line', icon: '⌁' }
    ];
    const incident = types[Math.floor(random() * types.length)];
    state.decisions.unshift({ id: `d-${state.step}-${Math.floor(random() * 1e5)}`, createdAtStep: state.step, expiresAtStep: state.step + 18, ...incident });
    addEvent(incident.title, incident.description, 'warning', incident.icon);
  }

  function expireDecisions() {
    const expired = state.decisions.filter(decision => decision.expiresAtStep && state.step >= decision.expiresAtStep);
    for (const decision of expired) {
      state.decisions = state.decisions.filter(item => item.id !== decision.id);
      state.score = Math.max(0, state.score - 8);
      addEvent(`Délai dépassé · ${decision.title}`, 'La cellule de crise a laissé expirer cette proposition. La mesure n’a pas été activée.', 'warning', '⌛');
    }
  }

  function processEquipmentIncidents() {
    expireDecisions();
    if (random() < .0007) {
      const candidates = state.lines.filter(l => l.inService && l.repairSteps === 0);
      if (candidates.length) {
        const line = candidates[Math.floor(random() * candidates.length)];
        line.inService = false;
        line.repairSteps = 12 + Math.floor(random() * 25);
        line.outageUntil = state.step + line.repairSteps;
        addEvent(`Incident sur ${line.id}`, `Défaut de protection entre ${regionName(line.from)} et ${regionName(line.to)}. Réparation estimée : ${Math.ceil(line.repairSteps * 10 / 60)} h.`, 'danger', '⌁');
      }
    }
    if (random() < .0008) {
      const candidates = state.units.filter(u => u.status === 'online' && u.outputMW > 150 && !u.built);
      if (candidates.length) {
        const unit = candidates[Math.floor(random() * candidates.length)];
        unit.status = 'outage';
        unit.repairSteps = 18 + Math.floor(random() * 24);
        unit.availableUntil = state.step + unit.repairSteps;
        unit.outputMW = 0;
        addEvent(`Arrêt automatique · ${unit.name}`, `Le groupe s’est mis en sûreté. Une équipe est mobilisée pour le remettre en service.`, 'danger', 'ϟ');
      }
    }
    randomIncident();
  }

  function chooseDecision(id, accept) {
    const index = state.decisions.findIndex(d => d.id === id);
    if (index < 0) return;
    const decision = state.decisions.splice(index, 1)[0];
    if (accept) {
      state.cash -= decision.cost;
      state.dayExpense += decision.cost;
      state.ledger.unshift({ step: state.step, label: decision.title, amount: -decision.cost, kind: 'expense' });
      if (decision.effect === 'reserve') { state.demandReductionFactor = .975; state.demandReductionUntilStep = state.step + 6; }
      if (decision.effect === 'hydro') state.units.filter(u => u.type === 'hydro').forEach(u => { u.outputMW = Math.min(unitAvailability(u), u.outputMW + Math.min(u.rampUp, 120)); });
      if (decision.effect === 'line') {
        const target = state.lines.slice().sort((a, b) => Math.abs(b.flowMW) - Math.abs(a.flowMW))[0];
        if (target) { target.temporaryDerate = .82; target.temporaryDerateUntilStep = state.step + 6; }
      }
      state.score = clamp(state.score + 8, 0, 2500);
      addEvent('Décision validée', `${decision.title} · mesure activée, coût ${shortEuro(decision.cost)}.`, 'success', '✓');
    } else {
      state.score = Math.max(0, state.score - 12);
      addEvent('Décision refusée', `${decision.title} · la conduite continue selon le programme courant.`, 'warning', '↳');
    }
    render();
    saveState();
  }

  function addLoadShedding(deficitMW) {
    if (deficitMW <= 50) return 0;
    const frequencyFactor = state.frequencyHz < 49.55 ? 1 : state.frequencyHz < 49.7 ? .65 : .2;
    const shed = Math.min(deficitMW, 4200 * frequencyFactor);
    if (shed <= 0) return 0;
    const sorted = state.regions.slice().sort((a, b) => b.loadMW - a.loadMW);
    let left = shed;
    for (const region of sorted) {
      const piece = Math.min(left, region.loadMW * .22);
      region.loadShedMW = piece;
      left -= piece;
      if (left <= 1) break;
    }
    return shed - left;
  }

  function clearLoadShed() { state.regions.forEach(r => { r.loadShedMW = 0; }); }

  function updateRegionalState(flow) {
    const generationByRegion = Object.fromEntries(state.regions.map(r => [r.id, 0]));
    for (const u of state.units) generationByRegion[u.region] += u.outputMW;
    const totalInjections = flow.injections;
    state.regions.forEach((r, i) => {
      r.productionMW = generationByRegion[r.id];
      r.balanceMW = totalInjections[i];
      r.frequencyHz = state.frequencyHz + clamp(r.balanceMW / 9000, -.12, .12);
      const worstFlow = state.lines.filter(l => l.from === r.id || l.to === r.id).reduce((m, l) => Math.max(m, Math.abs(l.flowMW / l.capacity)), 0);
      r.alert = worstFlow > .92 || r.frequencyHz < 49.85 || state.frequencyHz < 49.85;
    });
  }

  function updateChallenges() {
    const mix = groupedGeneration();
    const lowCarbonShare = (mix.nuclear + mix.hydro + mix.wind + mix.solar + mix.biomass) / Math.max(1, totalGeneration());
    for (const challenge of state.challenges) {
      if (challenge.done) continue;
      let qualifies = false;
      if (challenge.id === 'frequency') qualifies = state.frequencyHz >= 49.90 && state.frequencyHz <= 50.10;
      else if (challenge.id === 'clean') qualifies = lowCarbonShare >= .75;
      else if (challenge.id === 'exchange') qualifies = state.exchangeMW > 20;
      challenge.progress = qualifies ? challenge.progress + 1 : Math.max(0, challenge.progress - .45);
      if (challenge.progress >= challenge.goal) {
        challenge.progress = challenge.goal;
        challenge.done = true;
        state.cash += challenge.reward;
        state.dayIncome += challenge.reward;
        state.score += 30;
        state.experience += 60;
        state.ledger.unshift({ step: state.step, label: `Récompense · ${challenge.title}`, amount: challenge.reward, kind: 'income' });
        addEvent(`Défi relevé · ${challenge.title}`, `Récompense versée : ${shortEuro(challenge.reward)}.`, 'success', '⚑');
      }
    }
  }

  function updateOperatorStreak(served) {
    const qualifies = Math.abs(state.frequencyHz - 50) <= .1 && served >= state.demandMW - 50;
    state.operatorStreak = qualifies ? (state.operatorStreak || 0) + 1 : 0;
    state.bestOperatorStreak = Math.max(state.bestOperatorStreak || 0, state.operatorStreak);
    if (state.operatorStreak > 0 && state.operatorStreak % 12 === 0) {
      const reward = 150000;
      const streakMinutes = state.operatorStreak * STEP_MINUTES;
      state.cash += reward;
      state.dayIncome += reward;
      state.score = clamp(state.score + 18, 0, 2500);
      state.experience += 25;
      addEvent(`Série parfaite · ${Math.floor(streakMinutes / 60)} h`, `Deux heures sans délestage avec une fréquence maîtrisée. Bonus opérateur : ${shortEuro(reward)} et +18 points.`, 'success', '🔥');
    }
  }

  function settleDay() {
    const net = state.dayRevenue - state.dayExpense;
    state.ledger.unshift({ step: state.step, label: 'Clôture journalière', amount: net, kind: net >= 0 ? 'income' : 'expense' });
    state.ledger = state.ledger.slice(0, 80);
    state.history.cash.push({ step: state.step, value: state.cash });
    state.history.cash = state.history.cash.slice(-48);
    addEvent(`Bilan de la journée : ${net >= 0 ? '+' : ''}${shortEuro(net)}`, `Revenus ${shortEuro(state.dayRevenue)} · charges ${shortEuro(state.dayExpense)}.`, net >= 0 ? 'success' : 'warning', '€');
    state.dayIncome = 0; state.dayExpense = 0; state.dayRevenue = 0;
    state.dayStats = { day: state.dayStats.day + 1, frequencySecondsInBand: 0, secondsObserved: 0, interruptions: 0, events: 0 };
    if (state.campaignIndex === 0 && state.step >= DAY_STEPS) {
      state.campaignIndex = 1;
      state.cash += 350000;
      addEvent('Campagne · première journée assurée', 'Le réseau a été tenu jusqu’à la clôture du premier jour. Bonus de campagne : 350 000 €.', 'success', '⚑');
    }
    if (state.challenges.every(challenge => challenge.done)) {
      state.challenges = [
        { id: 'frequency', title: 'Marge de sécurité', text: 'Gardez la fréquence dans sa plage nominale pendant 4 heures.', goal: 24, progress: 0, reward: 280000, icon: '∿', done: false },
        { id: 'clean', title: 'Transition bas-carbone', text: 'Atteignez 82 % de production bas-carbone pendant une heure.', goal: 6, progress: 0, reward: 180000, icon: '♧', done: false },
        { id: 'exchange', title: 'Marché européen', text: 'Maintenez une exportation nette pendant 3 heures.', goal: 18, progress: 0, reward: 210000, icon: '↗', done: false }
      ];
    }
  }

  function simulationStep({ renderAfter = false, silent = false } = {}) {
    if (mutationLock) return;
    state.step++;
    state.timestamp += STEP_MINUTES * 60 * 1000;
    state.lastSimWallTime = Date.now();
    for (const battery of state.units.filter(unit => unit.type === 'battery')) {
      battery.energyRemainingMWh = clamp((battery.energyRemainingMWh || 0) - battery.outputMW / 6, 0, battery.energyCapacityMWh);
      battery.outputMW = 0;
    }
    for (const line of state.lines) if (line.temporaryDerateUntilStep && state.step >= line.temporaryDerateUntilStep) { line.temporaryDerate = 1; line.temporaryDerateUntilStep = 0; }
    advanceRepairsAndProjects();
    updateWeatherAndDemand();
    processEquipmentIncidents();
    clearLoadShed();
    state.demandMW = totalDemand();
    const targetExchange = state.exchangeTargetMW;
    state.exchangeMW = clamp(targetExchange, -4200, 5000);
    const required = state.demandMW + state.exchangeMW;
    let mismatch = adjustDispatch(required);
    if (mismatch < -30 && state.exchangeMW > -4200) {
      const extraImport = Math.min(-mismatch, 850, state.exchangeMW + 4200);
      state.exchangeMW -= extraImport;
      mismatch += extraImport;
    } else if (mismatch > 30 && state.exchangeMW < 5000) {
      const extraExport = Math.min(mismatch, 650, 5000 - state.exchangeMW);
      state.exchangeMW += extraExport;
      mismatch -= extraExport;
    }
    let served = state.demandMW;
    let residual = mismatch;
    const previousFrequency = state.frequencyHz;
    const rawFrequency = 50 + (residual / 14000) + (previousFrequency - 50) * .22;
    state.frequencyHz = clamp(rawFrequency, 48.5, 51.5);
    if (residual > 800 || state.frequencyHz < 49.68) {
      const shed = addLoadShedding(residual);
      if (shed > 50) {
        served -= shed;
        state.loadShedMWh += shed / 6;
        mismatch -= shed;
        state.frequencyHz = clamp(50 + (mismatch / 14000) + (previousFrequency - 50) * .2, 48.5, 50.25);
        if (state.step % 3 === 1) addEvent(`Délestage automatique · ${fmt(shed / 1000, 2)} GW`, 'Les protections fréquence ont interrompu des charges afin de stabiliser le réseau.', 'danger', '⚡');
      }
    }
    state.servedMW = served;
    if (served < state.demandMW - 50) { state.blackoutSteps++; state.totalBlackoutSteps++; state.dayStats.interruptions++; }
    state.generationMW = totalGeneration();
    congestionRedispatch();
    const flow = powerFlow();
    const overloads = state.lines.filter(line => Math.abs(line.flowMW) > lineLimit(line)).length;
    for (const line of state.lines) line.overloadSteps = Math.abs(line.flowMW) > lineLimit(line) ? line.overloadSteps + 1 : Math.max(0, line.overloadSteps - 1);
    if (overloads && state.step % 6 === 0) addEvent(`${overloads} ligne${overloads > 1 ? 's' : ''} en surcharge`, 'Le calcul DC a redistribué les transits. Examinez les capacités dans le synoptique.', 'warning', '⌁');
    if (Math.abs(state.frequencyHz - 50) < .1) state.dayStats.frequencySecondsInBand += STEP_MINUTES * 60;
    state.dayStats.secondsObserved += STEP_MINUTES * 60;
    const mix = groupedGeneration();
    const generatedMWh = state.generationMW / 6;
    const servedMWh = served / 6;
    const price = clamp(78 + Math.max(0, 50 - state.frequencyHz) * 620 + (overloads ? 7 : 0), 45, 900);
    const revenue = servedMWh * price + Math.max(0, state.exchangeMW) / 6 * (price + 4);
    const variableCosts = state.units.reduce((sum, u) => sum + u.outputMW / 6 * u.costMWh, 0);
    const maintenance = state.units.reduce((sum, u) => sum + u.capacityMW / 6 * (u.built ? 1.6 : 2.1), 0);
    const imbalancePenalty = Math.abs(mismatch) / 6 * (state.frequencyHz < 49.8 ? 175 : 18);
    const stepExpense = variableCosts + maintenance + imbalancePenalty + state.congestionCost;
    state.dayRevenue += revenue;
    state.dayIncome += revenue;
    state.dayExpense += stepExpense;
    state.cash += revenue - stepExpense;
    state.experience += 1;
    const frequencyPenalty = Math.max(0, Math.abs(state.frequencyHz - 50) - .04) * 3;
    const shedPenalty = served < state.demandMW ? (state.demandMW - served) / 800 : 0;
    state.score = clamp(state.score + .15 - frequencyPenalty - shedPenalty - overloads * .08, 0, 2500);
    updateOperatorStreak(served);
    state.grade = state.score > 1700 ? 'S' : state.score > 1200 ? 'A' : state.score > 750 ? 'B' : state.score > 350 ? 'C' : 'D';
    updateRegionalState(flow);
    updateChallenges();
    state.history.frequency.push(state.frequencyHz);
    state.history.demand.push(state.demandMW / 1000);
    state.history.production.push(state.generationMW / 1000);
    state.history.frequency = state.history.frequency.slice(-72);
    state.history.demand = state.history.demand.slice(-72);
    state.history.production = state.history.production.slice(-72);
    if (state.step % 12 === 0) {
      const unitCost = Math.round(variableCosts + maintenance);
      state.ledger.unshift({ step: state.step, label: 'Conduite et maintenance', amount: -unitCost * 12, kind: 'expense' });
      state.ledger.unshift({ step: state.step, label: 'Énergie et échanges', amount: Math.round(revenue * 12), kind: 'income' });
      state.ledger = state.ledger.slice(0, 80);
      if (state.step % 144 === 0) settleDay();
    }
    if (!silent && (renderAfter || state.step % 4 === 0)) render();
    if (!silent && state.step % 6 === 0 && state.settings.autosave) saveState();
  }

  function regionName(id) { return state.regions.find(r => r.id === id)?.name || id; }

  function svgNode(x, y) { return { x, y }; }

  function drawMap(targetId) {
    const svg = byId(targetId);
    if (!svg) return;
    const pointMap = Object.fromEntries(state.regions.map(r => [r.id, svgNode(r.x, r.y)]));
    const watermark = `<text x="365" y="233" class="map-watermark" text-anchor="middle">FRANCE</text>`;
    const grid = [120, 180, 240, 300, 360, 420, 480, 540, 600].map(x => `<path class="map-gridline" d="M${x},20V430"/>`).join('') + [75,135,195,255,315,375].map(y => `<path class="map-gridline" d="M40,${y}H680"/>`).join('');
    const edges = state.lines.map((line, i) => {
      const a = pointMap[line.from], b = pointMap[line.to];
      const flow = line.flowMW || 0, loading = Math.abs(flow) / lineLimit(line);
      let cls = `map-edge ${flow >= 0 ? 'flow-positive' : 'flow-negative'}`;
      if (!line.inService) cls += ' down'; else if (loading > .9) cls += ' overload';
      const bend = (i % 3 - 1) * 10;
      const midx = (a.x + b.x) / 2 + bend, midy = (a.y + b.y) / 2 - bend;
      return `<g data-line="${line.id}" tabindex="0" role="button" aria-label="${line.id}, ${Math.round(Math.abs(flow))} mégawatts sur ${line.capacity} mégawatts"><path class="${cls}" d="M${a.x},${a.y} Q${midx},${midy} ${b.x},${b.y}"/><path class="map-edge-hit" d="M${a.x},${a.y} Q${midx},${midy} ${b.x},${b.y}"/><text class="map-edge-label" x="${midx}" y="${midy - 4}" text-anchor="middle">${line.id} · ${Math.round(Math.abs(flow))}</text></g>`;
    }).join('');
    const nodes = state.regions.map(region => {
      const p = pointMap[region.id], selected = state.selectedRegion === region.id;
      const hasAlert = region.alert;
      return `<g class="map-node ${selected ? 'selected' : ''} ${hasAlert ? 'map-node-alert' : ''}" data-region="${region.id}" tabindex="0" role="button" aria-label="${esc(region.name)} · ${fmt(region.productionMW / 1000, 1)} gigawatts"><circle class="map-node-halo" cx="${p.x}" cy="${p.y}" r="21"/><circle class="map-node-core" cx="${p.x}" cy="${p.y}" r="11"/><circle cx="${p.x}" cy="${p.y}" r="3" fill="#91f5b4"/><text class="map-node-name" x="${p.x}" y="${p.y - 25}">${esc(region.short)}</text><text class="map-node-mw" x="${p.x}" y="${p.y + 31}">${fmt((region.productionMW || 0) / 1000, 1)} GW</text></g>`;
    }).join('');
    svg.innerHTML = `<defs><filter id="softGlow"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${grid}${watermark}<g>${edges}</g><g>${nodes}</g>`;
    svg.onclick = event => {
      const node = event.target.closest('[data-region]');
      if (node) { selectRegion(node.dataset.region); return; }
      const line = event.target.closest('[data-line]');
      if (line) showLineAction(line.dataset.line);
    };
    svg.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); } };
  }

  function selectRegion(id) {
    if (!state.regions.some(r => r.id === id)) return;
    state.selectedRegion = id;
    renderNetworkDetails();
    drawMap('gridMap'); drawMap('gridMapLarge');
  }

  function showLineAction(lineId) {
    const line = state.lines.find(l => l.id === lineId);
    if (!line) return;
    const title = line.inService ? `${line.id} · ${regionName(line.from)} ↔ ${regionName(line.to)}` : `${line.id} hors service`;
    openModal(title, 'Capacité et transit calculés par le modèle de flux DC.', `<div class="region-stat-grid"><div class="region-stat-box"><span>TRANSIT ACTUEL</span><strong>${fmt(line.flowMW)} <small>MW</small></strong></div><div class="region-stat-box"><span>CAPACITÉ NOMINALE</span><strong>${fmt(line.capacity)} <small>MW</small></strong></div><div class="region-stat-box"><span>LIMITE OPÉRATIONNELLE</span><strong>${fmt(lineLimit(line))} <small>MW</small></strong></div><div class="region-stat-box"><span>CHARGE DU COULOIR</span><strong>${fmt(Math.abs(line.flowMW) / lineLimit(line) * 100, 1)} <small>%</small></strong></div><div class="region-stat-box"><span>ÉTAT</span><strong>${line.inService ? 'EN SERVICE' : 'RÉPARATION'}</strong></div></div><div class="modal-actions"><button class="secondary-button" data-modal-close>Fermer</button>${!line.inService ? `<button class="primary-button" data-repair-line="${line.id}">Accélérer la réparation</button>` : ''}</div>`);
    const repair = $('[data-repair-line]', byId('modalRoot'));
    if (repair) repair.onclick = () => { closeModal(); repairLine(line.id); };
  }

  function renderMix() {
    const mix = groupedGeneration();
    const max = Math.max(1, totalGeneration());
    const rows = [
      ['nuclear', 'Nucléaire'], ['hydro', 'Hydraulique'], ['wind', 'Éolien'], ['solar', 'Solaire'], ['biomass', 'Biomasse'], ['thermal', 'Thermique']
    ];
    byId('mixList').innerHTML = rows.map(([type, name]) => `<div class="mix-row"><div class="mix-name"><i class="dot" style="background:${colors[type]}"></i>${name}</div><div class="mix-track"><span style="width:${clamp(mix[type] / max * 100, 0, 100)}%;background:${colors[type]}"></span></div><div class="mix-number">${fmt(mix[type] / 1000, 1)} GW</div></div>`).join('');
    const bar = { nuclear: byId('barNuclear'), hydro: byId('barHydro'), wind: byId('barRenew'), thermal: byId('barThermal') };
    for (const type in bar) bar[type].style.width = `${mix[type] / max * 100}%`;
    byId('renewableShare').textContent = `${fmt((mix.nuclear + mix.hydro + mix.wind + mix.solar + mix.biomass) / max * 100, 0)} % bas-carbone`;
    byId('dispatchProd').innerHTML = `${fmt(totalGeneration() / 1000, 2)} <small>GW</small>`;
    byId('dispatchDemand').innerHTML = `${fmt(totalDemand() / 1000, 2)} <small>GW</small>`;
    const capacity = state.units.reduce((s, u) => s + unitAvailability(u), 0);
    byId('availableCapacity').textContent = `${fmt(capacity / 1000, 1)} GW`;
    byId('meterProduction').style.width = `${clamp(totalGeneration() / 80000 * 100, 0, 100)}%`;
    byId('meterDemand').style.width = `${clamp(totalDemand() / 80000 * 100, 0, 100)}%`;
    byId('dispatchNote').textContent = Math.abs(state.frequencyHz - 50) < .05 ? 'L’AGC ajuste la production automatiquement.' : state.frequencyHz < 49.8 ? 'Réserves mobilisées · surveillez la fréquence.' : 'Réglage secondaire en cours.';
  }

  function renderTopMetrics() {
    const generation = totalGeneration(), demand = totalDemand();
    const freq = state.frequencyHz;
    byId('simDate').textContent = dateLabel();
    byId('simStatus').textContent = state.running ? 'EN SERVICE' : 'EN PAUSE';
    byId('simStatus').classList.toggle('running', state.running);
    byId('playToggle').innerHTML = `<span class="play-glyph">${state.running ? 'Ⅱ' : '▶'}</span><span>${state.running ? 'Mettre en pause' : 'Reprendre'}</span>`;
    byId('frequencyValue').textContent = fmt(freq, 2);
    const frequencyState = freq < 49.8 || freq > 50.2 ? ['CRITIQUE', 'critical'] : Math.abs(freq - 50) > .1 ? ['VIGILANCE', 'warning'] : ['STABLE', 'stable'];
    byId('frequencyStatus').textContent = frequencyState[0];
    byId('frequencyStatus').className = `status-pill ${frequencyState[1]}`;
    byId('frequencyValue').style.color = frequencyState[1] === 'critical' ? 'var(--red)' : frequencyState[1] === 'warning' ? 'var(--amber)' : 'var(--text)';
    byId('productionValue').textContent = fmt(generation / 1000, 1);
    byId('demandValue').textContent = fmt(demand / 1000, 1);
    byId('demandPeak').textContent = `${fmt(demand * 1.08 / 1000, 1)} GW`;
    byId('demandTrack').style.width = `${clamp(demand / 80000 * 100, 0, 100)}%`;
    byId('servedValue').textContent = `${fmt(state.servedMW / 1000, 1)} GW`;
    byId('cashValue').textContent = compact(state.cash);
    const daily = state.dayRevenue - state.dayExpense;
    byId('dailyBalance').textContent = `Solde du jour · ${daily >= 0 ? '+' : ''}${shortEuro(daily)}`;
    byId('balanceValue').textContent = daily >= 0 ? '↑ positif' : '↓ négatif';
    byId('balanceValue').style.color = daily >= 0 ? 'var(--green)' : 'var(--amber)';
    byId('exchangeValue').textContent = `${fmt(Math.abs(state.exchangeMW) / 1000, 1)} GW`;
    byId('exchangeDirection').textContent = state.exchangeMW >= 0 ? '↗ export' : '↙ import';
    byId('exchangeDirection').className = state.exchangeMW >= 0 ? 'exchange-up' : 'exchange-up';
    byId('linesOnline').textContent = `${state.lines.filter(l => l.inService).length} / 12`;
    byId('decisionBadge').textContent = state.decisions.length;
    byId('missionCount').textContent = state.challenges.filter(c => !c.done).length;
    byId('operatorLevel').textContent = `Cadre · Niveau ${1 + Math.floor(state.experience / 900)}`;
    byId('gradeValue').textContent = state.grade;
    byId('scoreValue').textContent = `${Math.round(state.score)} pts`;
    const streakMinutes = (state.operatorStreak || 0) * STEP_MINUTES;
    byId('operatorStreak').textContent = `🔥 Série · ${String(Math.floor(streakMinutes / 60)).padStart(2, '0')}:${String(streakMinutes % 60).padStart(2, '0')}`;
    const campaignSteps = state.campaignIndex === 0 ? Math.min(state.step, DAY_STEPS) : Math.min(state.step - DAY_STEPS, DAY_STEPS);
    const hours = Math.floor(campaignSteps * 10 / 60), minutes = (campaignSteps * 10) % 60;
    byId('campaignProgressText').textContent = `Jour ${Math.max(1, Math.floor(state.step / DAY_STEPS) + 1)} · ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} / 24:00`;
    byId('campaignProgressBar').style.width = `${campaignSteps / DAY_STEPS * 100}%`;
    drawFrequencyChart();
  }

  function drawFrequencyChart() {
    const canvas = byId('frequencyChart');
    if (!canvas || !canvas.clientWidth) return;
    const rect = canvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, rect.width * ratio); canvas.height = Math.max(1, rect.height * ratio);
    const ctx = canvas.getContext('2d'); ctx.scale(ratio, ratio);
    const w = rect.width, h = rect.height, values = state.history.frequency.slice(-36);
    ctx.clearRect(0, 0, w, h);
    const y = value => h - 3 - clamp((value - 49.7) / .6, 0, 1) * (h - 6);
    ctx.fillStyle = 'rgba(103,224,155,.055)'; ctx.fillRect(0, y(50.1), w, y(49.9) - y(50.1));
    ctx.strokeStyle = 'rgba(113,148,166,.17)'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(0, y(50)); ctx.lineTo(w, y(50)); ctx.stroke(); ctx.setLineDash([]);
    const points = [...values, state.frequencyHz];
    if (points.length === 1) points.unshift(50);
    ctx.beginPath(); points.forEach((v, i) => { const x = i / Math.max(1, points.length - 1) * w; if (i === 0) ctx.moveTo(x, y(v)); else ctx.lineTo(x, y(v)); });
    ctx.strokeStyle = state.frequencyHz < 49.8 ? '#fa7782' : '#6ce3a1'; ctx.lineWidth = 1.6; ctx.stroke();
    const lx = w, ly = y(points.at(-1)); ctx.beginPath(); ctx.arc(lx - 1, ly, 2.3, 0, Math.PI * 2); ctx.fillStyle = '#91f5b6'; ctx.fill();
  }

  function renderRegions() {
    byId('regionRows').innerHTML = state.regions.map(region => {
      const lineLoading = Math.max(...state.lines.filter(l => l.from === region.id || l.to === region.id).map(l => Math.abs(l.flowMW) / l.capacity));
      const status = region.loadShedMW > 50 ? ['DÉLESTAGE', 'critical'] : lineLoading > .9 || Math.abs(region.frequencyHz - 50) > .1 ? ['VIGILANCE', 'warning'] : ['NORMAL', ''];
      return `<tr data-select-region="${region.id}"><td class="region-name-cell"><i class="region-dot" style="background:${status[1] === 'critical' ? 'var(--red)' : status[1] ? 'var(--amber)' : 'var(--green)'}"></i>${esc(region.name)}</td><td>${fmt(region.balanceMW / 1000, 1)} GW</td><td class="region-output">${fmt(region.productionMW / 1000, 1)} GW</td><td class="region-freq">${fmt(region.frequencyHz, 2)} Hz</td><td><span class="tiny-state ${status[1]}">${status[0]}</span></td></tr>`;
    }).join('');
    $$('#regionRows tr').forEach(row => row.onclick = () => { selectRegion(row.dataset.selectRegion); showView('network'); });
  }

  function renderEvents() {
    const markup = state.events.slice(0, 5).map(event => `<div class="event-row"><div class="event-icon ${event.type}">${esc(event.icon)}</div><div class="event-copy"><strong>${esc(event.title)}</strong><small>${esc(event.detail)}</small></div><span class="event-time">${esc(event.time || '06:00')}</span></div>`).join('') || '<div class="empty-state">Aucun événement à signaler pour le moment.</div>';
    byId('eventList').innerHTML = markup;
    byId('fullEventList').innerHTML = state.events.slice(0, 24).map(event => `<div class="event-row"><div class="event-icon ${event.type}">${esc(event.icon)}</div><div class="event-copy"><strong>${esc(event.title)}</strong><small>${esc(event.detail)}</small></div><span class="event-time">${esc(event.time || '06:00')}</span></div>`).join('') || '<div class="empty-state">Aucun événement de conduite.</div>';
  }

  function renderNetworkDetails() {
    const region = state.regions.find(r => r.id === state.selectedRegion) || state.regions[2];
    const units = state.units.filter(u => u.region === region.id);
    const localGen = units.reduce((s, u) => s + u.outputMW, 0);
    const reserve = units.reduce((s, u) => s + Math.max(0, unitAvailability(u) - u.outputMW), 0);
    const balance = localGen - region.loadMW;
    byId('selectedRegionTitle').textContent = region.name;
    const maxLine = Math.max(...state.lines.filter(l => l.from === region.id || l.to === region.id).map(l => Math.abs(l.flowMW) / l.capacity));
    byId('regionStatus').textContent = region.loadShedMW > 0 ? 'DÉLESTAGE' : maxLine > .9 ? 'VIGILANCE' : 'NORMAL';
    byId('regionStatus').className = `status-pill ${region.loadShedMW > 0 ? 'critical' : maxLine > .9 ? 'warning' : 'stable'}`;
    byId('regionDetail').innerHTML = `<div class="region-stat-grid"><div class="region-stat-box"><span>DEMANDE</span><strong>${fmt(region.loadMW / 1000, 2)} <small>GW</small></strong></div><div class="region-stat-box"><span>PRODUCTION</span><strong>${fmt(localGen / 1000, 2)} <small>GW</small></strong></div><div class="region-stat-box"><span>ÉQUILIBRE LOCAL</span><strong style="color:${balance >= 0 ? 'var(--green)' : 'var(--amber)'}">${balance >= 0 ? '+' : ''}${fmt(balance / 1000, 2)} <small>GW</small></strong></div><div class="region-stat-box"><span>FRÉQUENCE ESTIMÉE</span><strong>${fmt(region.frequencyHz, 2)} <small>Hz</small></strong></div></div>`;
    byId('regionalDispatch').innerHTML = units.map(unit => `<div class="regional-unit"><span>${esc(unit.name)}</span><b>${fmt(unit.outputMW)} / ${fmt(unitAvailability(unit))} MW</b><div class="unit-progress"><span style="width:${clamp(unit.outputMW / Math.max(1, unitAvailability(unit)) * 100, 0, 100)}%;background:${colors[unit.type]}"></span></div></div>`).join('') + `<div class="regional-unit"><span>Réserve mobilisable</span><b>${fmt(reserve)} MW</b></div>`;
    byId('lineRows').innerHTML = state.lines.map(line => {
      const load = Math.abs(line.flowMW) / lineLimit(line);
      return `<div class="line-item ${!line.inService ? 'down' : ''}"><span>${line.id} · ${regionCode(line.from)}–${regionCode(line.to)}</span><strong>${Math.round(Math.abs(line.flowMW))} / ${line.capacity} MW</strong><span class="line-state ${load > .9 ? 'warning' : ''}">${!line.inService ? `⏱ ${line.repairSteps * 10} min` : `${fmt(load * 100, 0)} %`}</span></div>`;
    }).join('');
    byId('regionCards').innerHTML = state.regions.map(r => `<article class="region-card ${r.id === state.selectedRegion ? 'selected' : ''}" data-region-card="${r.id}"><div class="region-card-head"><strong>${esc(r.name)}</strong><span>${r.loadShedMW > 0 ? 'DÉLESTAGE' : r.alert ? 'SURVEILLANCE' : 'NORMAL'}</span></div><div class="region-card-numbers"><span>PROD. <b>${fmt(r.productionMW / 1000, 1)} GW</b></span><span>DEMANDE <b>${fmt(r.loadMW / 1000, 1)} GW</b></span></div></article>`).join('');
    $$('[data-region-card]').forEach(card => card.onclick = () => selectRegion(card.dataset.regionCard));
    const slider = byId('exchangeSlider'); if (slider) { slider.value = state.exchangeTargetMW / 1000; byId('exchangeTargetLabel').textContent = `${state.exchangeTargetMW >= 0 ? '+' : ''}${fmt(state.exchangeTargetMW / 1000, 1)} GW`; }
  }

  function regionCode(id) { return state.regions.find(r => r.id === id)?.short.replace('ÎLE-DE-FRANCE', 'IDF').replace('N-OUEST', 'NO') || id; }

  function renderNetworkSummary() {
    const online = state.lines.filter(l => l.inService).length;
    const average = state.lines.filter(l => l.inService).reduce((s, l) => s + Math.abs(l.flowMW / lineLimit(l)), 0) / Math.max(1, online);
    const reserve = state.units.reduce((s, u) => s + Math.max(0, unitAvailability(u) - u.outputMW), 0);
    byId('networkSummary').innerHTML = `<div class="summary-card"><span>LIGNES EN SERVICE</span><strong>${online}<small> / 12</small></strong></div><div class="summary-card"><span>CHARGE MOYENNE</span><strong>${fmt(average * 100, 0)}<small> %</small></strong></div><div class="summary-card"><span>RÉSERVE DISPONIBLE</span><strong>${fmt(reserve / 1000, 1)}<small> GW</small></strong></div><div class="summary-card"><span>ÉCHANGES ACTUELS</span><strong>${fmt(Math.abs(state.exchangeMW) / 1000, 1)}<small> GW</small></strong></div>`;
  }

  function renderFleet() {
    const available = state.units.reduce((s, u) => s + unitAvailability(u), 0);
    const generation = totalGeneration();
    const mix = groupedGeneration();
    byId('fleetKpis').innerHTML = `<div class="fleet-kpi"><span>CAPACITÉ DISPONIBLE</span><strong>${fmt(available / 1000, 1)} GW</strong><small>Capacité après indisponibilités</small></div><div class="fleet-kpi"><span>PRODUCTION ACTUELLE</span><strong>${fmt(generation / 1000, 1)} GW</strong><small>${fmt(generation / Math.max(1, available) * 100, 0)} % de la puissance disponible</small></div><div class="fleet-kpi"><span>GROUPES DISPONIBLES</span><strong>${state.units.filter(u => u.status === 'online' && unitAvailability(u) > 0).length} / ${state.units.length}</strong><small>${state.units.filter(u => u.status === 'outage').length} en réparation</small></div><div class="fleet-kpi"><span>PRODUCTION BAS-CARBONE</span><strong>${fmt((mix.nuclear + mix.hydro + mix.wind + mix.solar + mix.biomass) / Math.max(1, generation) * 100, 0)} %</strong><small>Part actuelle du mix électrique</small></div>`;
    const units = state.units.filter(u => fleetFilter === 'all' || u.type === fleetFilter);
    byId('plantGrid').innerHTML = units.map(unit => {
      const availableMW = unitAvailability(unit), pct = availableMW > 0 ? unit.outputMW / availableMW : 0;
      const status = unit.status === 'outage' || unit.repairSteps ? 'outage' : unit.status === 'offline' ? 'maintenance' : 'online';
      const statusLabel = status === 'outage' ? `Réparation · ${unit.repairSteps * 10} min` : status === 'maintenance' ? 'Arrêté volontairement' : unit.type === 'wind' || unit.type === 'solar' ? 'Selon disponibilité météo' : 'Disponible';
      return `<article class="plant-card"><div class="plant-head"><div class="plant-badge ${unit.type}">${typeIcons[unit.type] || 'ϟ'}</div><div class="plant-head-copy"><strong>${esc(unit.name)}</strong><small>${typeNames[unit.type]} · ${esc(regionName(unit.region))}</small></div><span class="plant-status ${status === 'online' ? '' : status}"></span></div><div class="plant-output"><strong>${fmt(unit.outputMW)} <small>MW</small></strong><span>/ ${fmt(availableMW)} MW disponibles</span></div><div class="plant-loadbar"><span style="width:${clamp(pct * 100, 0, 100)}%;background:${colors[unit.type]}"></span></div><div class="plant-foot"><span>${statusLabel}</span><span>${unit.type === 'nuclear' ? 'Rampe ±' + fmt(unit.rampUp) + ' MW/10 min' : unit.type === 'battery' ? `${fmt(unit.energyRemainingMWh || 0)} / ${fmt(unit.energyCapacityMWh || 0)} MWh` : `${fmt(unit.costMWh)} €/MWh`}</span></div><div class="plant-controls"><button data-unit-action="repair" data-unit="${unit.id}" ${status !== 'outage' ? 'disabled' : ''}>${unit.repairSteps ? 'Accélérer' : 'Réparer'}</button><button data-unit-action="toggle" data-unit="${unit.id}" ${unit.repairSteps ? 'disabled' : ''}>${unit.status === 'offline' ? 'Démarrer' : 'Arrêter'}</button><button data-unit-action="boost" data-unit="${unit.id}" ${availableMW - unit.outputMW < 1 ? 'disabled' : ''}>Réserve +</button></div></article>`;
    }).join('') || '<div class="empty-state">Aucun groupe dans cette filière.</div>';
    $$('[data-unit-action]').forEach(button => button.onclick = () => unitAction(button.dataset.unit, button.dataset.unitAction));
  }

  function unitAction(id, action) {
    const unit = state.units.find(u => u.id === id);
    if (!unit) return;
    if (action === 'repair') return repairUnit(unit);
    if (action === 'toggle') {
      if (unit.status === 'offline') { unit.status = 'online'; unit.outputMW = Math.min(unitAvailability(unit), Math.max(unit.minMW, unit.capacityMW * .35)); addEvent(`${unit.name} démarré`, 'Remise en service sur ordre de conduite.', 'success', 'ϟ'); }
      else { unit.status = 'offline'; unit.outputMW = 0; addEvent(`${unit.name} arrêté sur ordre`, 'La réserve disponible a été réduite.', 'warning', 'ϟ'); }
    } else if (action === 'boost') {
      const boost = Math.min(unit.rampUp, unitAvailability(unit) - unit.outputMW);
      unit.outputMW += boost;
      addEvent(`Réserve mobilisée · ${unit.name}`, `${Math.round(boost)} MW supplémentaires mis à disposition.`, 'success', '↗');
    }
    render(); saveState();
  }

  function repairUnit(unit) {
    if (unit.status === 'offline') return toast('Ce groupe est arrêté sur ordre. Redémarrez-le avant toute réparation.', 'warn');
    if (unit.status !== 'outage' && !unit.repairSteps) return toast('Aucune panne à réparer sur ce groupe.', 'warn');
    const cost = unit.capacityMW * 42;
    if (state.cash < cost) return toast(`Trésorerie insuffisante. Coût estimé : ${shortEuro(cost)}.`, 'warn');
    state.cash -= cost; state.dayExpense += cost;
    unit.status = 'outage'; unit.repairSteps = 1; unit.availableUntil = state.step + 1;
    unit.outputMW = 0;
    state.ledger.unshift({ step: state.step, label: `Réparation · ${unit.name}`, amount: -cost, kind: 'expense' });
    addEvent(`Réparation accélérée · ${unit.name}`, `Le groupe sera de nouveau disponible au prochain pas de 10 minutes. Coût ${shortEuro(cost)}.`, 'warning', '⌁');
    render(); saveState();
  }

  function repairLine(lineId = null) {
    const line = lineId ? state.lines.find(l => l.id === lineId) : state.lines.filter(l => !l.inService).sort((a, b) => (b.repairSteps || 0) - (a.repairSteps || 0))[0];
    if (!line || line.inService) return toast('Aucune ligne en panne à réparer pour le moment.', 'warn');
    const cost = 38000 + line.capacity * 8;
    if (state.cash < cost) return toast(`Trésorerie insuffisante. Coût estimé : ${shortEuro(cost)}.`, 'warn');
    line.repairSteps = 1; line.outageUntil = state.step + 1;
    state.cash -= cost; state.dayExpense += cost;
    state.ledger.unshift({ step: state.step, label: `Intervention sur ${line.id}`, amount: -cost, kind: 'expense' });
    addEvent(`Réparation accélérée · ${line.id}`, `Intervention sur ${regionName(line.from)} ↔ ${regionName(line.to)}. Capacité rétablie au prochain pas.`, 'warning', '⌁');
    render(); saveState();
  }

  const INVESTMENTS = [
    { id: 'wind', type: 'wind', label: 'Parc éolien terrestre', size: 600, cost: 18500000, days: 18, icon: '✣', text: 'Production renouvelable pilotée par les conditions de vent.' },
    { id: 'solar', type: 'solar', label: 'Centrale solaire', size: 500, cost: 14200000, days: 12, icon: '☼', text: 'Capacité solaire avec profil de production diurne.' },
    { id: 'hydro', type: 'hydro', label: 'Turbines hydrauliques', size: 400, cost: 32700000, days: 22, icon: '≈', text: 'Production flexible et réserve de puissance rapide.' },
    { id: 'thermal', type: 'thermal', label: 'Centrale de pointe au gaz', size: 500, cost: 24900000, days: 16, icon: '♨', text: 'Capacité de secours rapide · combustible et CO₂ facturés.' },
    { id: 'biomass', type: 'biomass', label: 'Unité biomasse', size: 180, cost: 11600000, days: 14, icon: '♧', text: 'Production pilotable bas-carbone à petite échelle.' },
    { id: 'battery', type: 'battery', label: 'Batterie de stockage', size: 300, cost: 21500000, days: 9, icon: '▣', text: 'Stocke l’énergie excédentaire et injecte pendant les pointes.' },
    { id: 'line', type: 'line', label: 'Renforcement d’un couloir', size: 500, cost: 28900000, days: 25, icon: '⌁', text: 'Augmente de 500 MW la capacité d’une ligne existante.' }
  ];

  function openInvestments() {
    const options = INVESTMENTS.map(item => `<div class="modal-option"><div class="modal-option-icon">${item.icon}</div><div><strong>${item.label}</strong><p>${item.text}</p><small>${item.size} MW · ${shortEuro(item.cost)} · ${item.days} jours de chantier</small></div><button data-invest="${item.id}" ${state.cash < item.cost ? 'disabled' : ''}>${state.cash < item.cost ? 'Fonds bas' : 'Choisir'}</button></div>`).join('');
    openModal('Renforcer le système', 'Les dépenses sont débitées à la commande. La capacité reste inchangée jusqu’à la livraison.', `<div class="modal-body">${options}<div class="modal-actions"><button class="secondary-button" data-modal-close>Fermer</button></div></div>`, true);
    $$('[data-invest]', byId('modalRoot')).forEach(button => button.onclick = () => chooseInvestment(button.dataset.invest));
  }

  function chooseInvestment(id) {
    const item = INVESTMENTS.find(x => x.id === id); if (!item) return;
    openModal('Choisir l’implantation', 'Sélectionnez une région. Le chantier rejoint ensuite le portefeuille de projets.', `<div class="modal-body">${state.regions.map(region => `<div class="setting-row"><div><strong>${esc(region.name)}</strong><small>${esc(region.regions)}</small></div><button class="secondary-button" data-invest-region="${region.id}">Implanter ici</button></div>`).join('')}<div class="modal-actions"><button class="secondary-button" data-modal-back>Retour</button></div></div>`, true);
    $$('[data-invest-region]', byId('modalRoot')).forEach(button => button.onclick = () => startProject(item, button.dataset.investRegion));
    $('[data-modal-back]', byId('modalRoot')).onclick = openInvestments;
  }

  function startProject(item, regionId) {
    if (state.cash < item.cost) { closeModal(); return toast('Trésorerie insuffisante pour cet investissement.', 'warn'); }
    let line = null;
    if (item.id === 'line') {
      const options = state.lines.filter(l => l.inService).sort((a, b) => Math.abs(b.flowMW / b.capacity) - Math.abs(a.flowMW / a.capacity));
      line = options.find(l => l.from === regionId || l.to === regionId) || options[0];
    }
    state.cash -= item.cost; state.dayExpense += item.cost;
    state.ledger.unshift({ step: state.step, label: `Investissement · ${item.label}`, amount: -item.cost, kind: 'expense' });
    const project = { id: `p-${state.step}-${Math.floor(random() * 1e6)}`, name: item.id === 'line' ? `Renforcement ${line.id}` : `${item.label} · ${regionName(regionId)}`, type: item.type, kind: item.id === 'line' ? 'line' : 'plant', region: regionId, lineId: line?.id, capacityMW: item.size, cost: item.cost, totalSteps: item.days * DAY_STEPS, stepsRemaining: item.days * DAY_STEPS, status: 'construction' };
    state.projects.unshift(project);
    addEvent(`Chantier lancé · ${project.name}`, `${item.size} MW commandés · livraison estimée dans ${item.days} jours.`, 'success', '＋');
    closeModal(); render(); saveState(); toast('Investissement enregistré et financé.');
  }

  function renderFinance() {
    const mix = groupedGeneration();
    const costs = [
      { label: 'Production & combustible', value: state.units.reduce((s, u) => s + u.outputMW / 6 * u.costMWh, 0) * 144 },
      { label: 'Maintenance du parc', value: state.units.reduce((s, u) => s + u.capacityMW / 6 * (u.built ? 1.6 : 2.1), 0) * 144 },
      { label: 'Réserve et incidents', value: Math.max(0, state.dayExpense * .12) },
      { label: 'Investissements et chantiers', value: state.projects.filter(p => p.status === 'construction').reduce((s, p) => s + p.cost, 0) }
    ];
    const totalCost = costs.reduce((s, c) => s + c.value, 0);
    const dailyNet = state.dayRevenue - state.dayExpense;
    byId('financeKpis').innerHTML = `<div class="finance-kpi"><span>TRÉSORERIE DISPONIBLE</span><strong>${shortEuro(state.cash)}</strong><small>Solde de la société de réseau</small></div><div class="finance-kpi"><span>REVENUS DU JOUR</span><strong>${shortEuro(state.dayRevenue)}</strong><small>Ventes nationales et exportations</small></div><div class="finance-kpi"><span>CHARGES DU JOUR</span><strong>${shortEuro(state.dayExpense)}</strong><small>Production, maintenance, incidents</small></div><div class="finance-kpi"><span>RÉSULTAT DU JOUR</span><strong style="color:${dailyNet >= 0 ? 'var(--green)' : 'var(--amber)'}">${dailyNet >= 0 ? '+' : ''}${shortEuro(dailyNet)}</strong><small>Le solde évolue à chaque pas de 10 min</small></div>`;
    const max = Math.max(1, ...costs.map(c => c.value));
    byId('budgetList').innerHTML = costs.map(c => `<div class="budget-row"><span class="budget-row-label">${c.label}</span><span class="budget-row-value">${shortEuro(c.value)}</span><div class="budget-row-track"><span style="width:${clamp(c.value / max * 100, 1, 100)}%"></span></div></div>`).join('');
    byId('financeDailyTotal').textContent = `${dailyNet >= 0 ? '+' : ''}${shortEuro(dailyNet)}`;
    byId('financeDailyTotal').style.color = dailyNet >= 0 ? 'var(--green)' : 'var(--amber)';
    byId('projectList').innerHTML = state.projects.filter(p => p.status === 'construction').map(p => `<div class="investment-item"><div class="investment-icon">${typeIcons[p.type] || '⌁'}</div><div class="investment-copy"><strong>${esc(p.name)}</strong><small>${p.capacityMW} MW · livraison dans ${Math.max(1, Math.ceil(p.stepsRemaining / DAY_STEPS))} jours</small><div class="investment-progress"><span style="width:${clamp(100 - p.stepsRemaining / p.totalSteps * 100, 0, 100)}%"></span></div></div><div class="investment-cost">${shortEuro(p.cost)}<small>FINANCÉ</small></div></div>`).join('') || '<div class="empty-state">Aucun chantier actif. Lancez un investissement pour renforcer la capacité du réseau.</div>';
    byId('ledgerList').innerHTML = state.ledger.slice(0, 10).map(row => `<div class="ledger-row"><span>${esc(row.label)}</span><small>${clockLabel()}</small><strong class="${row.amount >= 0 ? 'income' : 'expense'}">${row.amount >= 0 ? '+' : '−'}${shortEuro(Math.abs(row.amount))}</strong></div>`).join('');
    drawFinanceChart();
  }

  function drawFinanceChart() {
    const canvas = byId('financeChart'); if (!canvas || !canvas.clientWidth) return;
    const rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, rect.width, rect.height);
    const w = rect.width, h = rect.height, pad = { l: 22, r: 6, t: 8, b: 22 };
    ctx.strokeStyle = 'rgba(90,117,141,.18)'; ctx.fillStyle = '#71839a'; ctx.font = '8px system-ui'; ctx.textAlign = 'left';
    for (let i = 0; i < 4; i++) { const y = pad.t + i * (h - pad.t - pad.b) / 3; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); }
    const history = state.history.cash.slice(-7).map(x => x.value);
    const values = history.length ? history : Array.from({ length: 7 }, (_, i) => state.cash - (6 - i) * (state.dayIncome - state.dayExpense));
    const lo = Math.min(...values, state.cash - 2000000), hi = Math.max(...values, state.cash + 1000000), range = Math.max(1, hi - lo);
    const xAt = i => pad.l + i * (w - pad.l - pad.r) / Math.max(1, values.length - 1);
    const yAt = v => pad.t + (hi - v) / range * (h - pad.t - pad.b);
    const gradient = ctx.createLinearGradient(0, pad.t, 0, h); gradient.addColorStop(0, 'rgba(102,216,153,.24)'); gradient.addColorStop(1, 'rgba(102,216,153,0)');
    ctx.beginPath(); values.forEach((v, i) => { if (!i) ctx.moveTo(xAt(i), yAt(v)); else ctx.lineTo(xAt(i), yAt(v)); }); ctx.lineTo(xAt(values.length - 1), h - pad.b); ctx.lineTo(xAt(0), h - pad.b); ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
    ctx.beginPath(); values.forEach((v, i) => { if (!i) ctx.moveTo(xAt(i), yAt(v)); else ctx.lineTo(xAt(i), yAt(v)); }); ctx.strokeStyle = '#72dfa0'; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = '#75879b'; ctx.textAlign = 'center'; ['J−6', 'J−5', 'J−4', 'J−3', 'J−2', 'J−1', 'AJD'].slice(7 - values.length).forEach((label, i) => ctx.fillText(label, xAt(i), h - 5));
  }

  function renderChallenges() {
    byId('challengeList').innerHTML = state.challenges.map(c => `<div class="challenge-item"><div class="challenge-icon">${c.icon}</div><div class="challenge-copy"><strong>${esc(c.title)}</strong><p>${esc(c.text)}</p><div class="challenge-progress"><span style="width:${clamp(c.progress / c.goal * 100, 0, 100)}%;background:${c.done ? 'var(--green)' : undefined}"></span></div></div><div class="challenge-reward">${c.done ? '✓ Terminé' : `+${shortEuro(c.reward)}`}<small>${Math.floor(c.progress / c.goal * 100)} %</small></div></div>`).join('');
    byId('decisionList').innerHTML = state.decisions.slice(0, 4).map(d => { const left = Math.max(0, (d.expiresAtStep || state.step + 18) - state.step); return `<div class="decision-card"><strong>${esc(d.title)}</strong><p>${esc(d.description)}</p><div class="decision-deadline">⌛ Réponse sous ${Math.floor(left / 6)} h ${String((left % 6) * 10).padStart(2, '0')} min</div><div class="decision-actions"><button data-decision="${d.id}" data-accept="yes">${esc(d.accept)} · ${shortEuro(d.cost)}</button><button data-decision="${d.id}" data-accept="no">Refuser</button></div></div>`; }).join('') || '<div class="empty-state">Aucune décision en attente.<br>La cellule de crise vous sollicitera en cas d’incident ou de tension notable.</div>';
    byId('pendingDecisionsTag').textContent = `${state.decisions.length} EN ATTENTE`;
    $$('[data-decision]').forEach(button => button.onclick = () => chooseDecision(button.dataset.decision, button.dataset.accept === 'yes'));
    byId('campaignName').textContent = state.campaignIndex === 0 ? 'La première garde' : 'Le réseau tient la distance';
    byId('campaignDescription').textContent = state.campaignIndex === 0 ? 'Assurez une journée complète d’alimentation sans interruption et gardez la fréquence dans sa plage nominale.' : 'Maintenez une qualité de fourniture élevée tout en renforçant la capacité et la résilience du système.';
  }

  function render() {
    renderTopMetrics(); renderMix(); renderRegions(); renderEvents(); renderNetworkSummary(); renderNetworkDetails(); renderFleet(); renderFinance(); renderChallenges();
    drawMap('gridMap'); drawMap('gridMapLarge');
    $$('.nav-item, .mobile-nav button').forEach(button => button.classList.toggle('active', button.dataset.view === currentView));
  }

  const VIEW_TITLES = { overview: 'CENTRE DE CONTRÔLE', network: 'RÉSEAU & RÉGIONS', fleet: 'PARC DE PRODUCTION', economy: 'FINANCES', missions: 'CAMPAGNE & DÉFIS' };
  function showView(view) {
    if (!VIEW_TITLES[view]) return;
    currentView = view;
    $$('.view').forEach(section => section.classList.toggle('active', section.id === `view-${view}`));
    byId('viewCrumb').textContent = VIEW_TITLES[view];
    $$('.nav-item, .mobile-nav button').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
    if (view === 'network') { renderNetworkDetails(); drawMap('gridMapLarge'); }
    if (view === 'fleet') renderFleet();
    if (view === 'economy') renderFinance();
    if (view === 'missions') renderChallenges();
    window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function setRunning(running) {
    state.running = !!running;
    state.lastSimWallTime = state.running ? Date.now() : 0;
    if (runtimeTimer) { clearInterval(runtimeTimer); runtimeTimer = null; }
    if (state.running) {
      const delays = { 1: 1300, 2: 700, 4: 360, 8: 180 };
      runtimeTimer = window.setInterval(() => simulationStep(), delays[state.speed] || 1300);
      addEvent('Simulation relancée', 'La conduite automatique et l’AGC reprennent leur cycle de 10 minutes.', 'success', '▶');
    } else {
      addEvent('Simulation mise en pause', 'Les opérations sont figées. Vous pouvez modifier les consignes du réseau.', 'warning', 'Ⅱ');
      saveState();
    }
    render();
  }

  function openModal(title, description, body, wide = false) {
    const root = byId('modalRoot');
    root.innerHTML = `<div class="modal-backdrop" data-backdrop><section class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><div><div class="eyebrow small-eye">GRID MANAGER · OPÉRATIONS</div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div><button class="modal-close" data-modal-close aria-label="Fermer">×</button></div><div class="modal-body">${body}</div></section></div>`;
    $('[data-modal-close]', root).onclick = closeModal;
    $('[data-backdrop]', root).onclick = event => { if (event.target.hasAttribute('data-backdrop')) closeModal(); };
    window.addEventListener('keydown', onEscape, { once: true });
  }
  function onEscape(event) { if (event.key === 'Escape') closeModal(); }
  function closeModal() { byId('modalRoot').innerHTML = ''; }

  function openDecisionModal() {
    if (!state.decisions.length) return openModal('Cellule de crise', 'État des décisions et procédures en cours.', '<div class="empty-state">Aucune décision en attente. Le réseau fonctionne sans action d’urgence.</div>');
    const body = state.decisions.map(d => `<div class="decision-choice"><strong>${esc(d.title)}</strong><p>${esc(d.description)}</p><div class="decision-actions"><button data-modal-decision="${d.id}" data-accept="yes">${esc(d.accept)} · ${shortEuro(d.cost)}</button><button data-modal-decision="${d.id}" data-accept="no">${esc(d.decline)}</button></div></div>`).join('');
    openModal('Cellule de crise', `${state.decisions.length} décision${state.decisions.length > 1 ? 's' : ''} attend${state.decisions.length > 1 ? 'ent' : ''} votre arbitrage.`, body, true);
    $$('[data-modal-decision]', byId('modalRoot')).forEach(button => button.onclick = () => { const id = button.dataset.modalDecision, accept = button.dataset.accept === 'yes'; closeModal(); chooseDecision(id, accept); openDecisionModal(); });
  }

  function openSettings() {
    const body = `<div class="setting-row"><div><strong>Vitesse de simulation</strong><small>Chaque étape simule toujours 10 minutes.</small></div><select id="settingSpeed"><option value="1" ${state.speed === 1 ? 'selected' : ''}>1× · calme</option><option value="2" ${state.speed === 2 ? 'selected' : ''}>2× · accéléré</option><option value="4" ${state.speed === 4 ? 'selected' : ''}>4× · rapide</option><option value="8" ${state.speed === 8 ? 'selected' : ''}>8× · maximum</option></select></div><label class="setting-row"><span><strong>Sauvegarde automatique</strong><small>Deux copies locales, dont une rotation de secours.</small></span><input type="checkbox" id="settingAutosave" ${state.settings.autosave ? 'checked' : ''}></label><label class="setting-row"><span><strong>Alertes opérateur</strong><small>Incidents, fréquence, lignes et événements.</small></span><input type="checkbox" id="settingAlerts" ${state.settings.alerts ? 'checked' : ''}></label><div class="setting-row"><span><strong>Sauvegardes</strong><small>Exportez un fichier ou restaurez une sauvegarde .json.</small></span><div style="display:flex;gap:6px"><button class="secondary-button" id="modalExport">Exporter</button><button class="secondary-button" id="modalImport">Importer</button></div></div><div class="setting-row"><span><strong>Recommencer la campagne</strong><small>Efface la simulation actuelle de cet appareil.</small></span><button class="secondary-button" id="resetGame">Nouvelle partie</button></div><div class="modal-actions"><button class="secondary-button" data-modal-close>Terminer</button></div>`;
    openModal('Options de conduite', 'Réglages enregistrés dans cette sauvegarde.', body);
    byId('settingSpeed').onchange = event => { state.speed = Number(event.target.value); if (state.running) setRunning(true); else saveState(); };
    byId('settingAutosave').onchange = event => { state.settings.autosave = event.target.checked; saveState(); };
    byId('settingAlerts').onchange = event => { state.settings.alerts = event.target.checked; saveState(); };
    byId('modalExport').onclick = exportSave;
    byId('modalImport').onclick = () => { closeModal(); byId('importFile').click(); };
    byId('resetGame').onclick = () => {
      if (!window.confirm('Recommencer la campagne effacera la simulation et ses sauvegardes locales. Exportez un fichier si vous souhaitez garder votre partie.')) return;
      state = makeInitialState(); primeInitialDispatch(); setRunning(false); saveState(); closeModal(); render(); toast('Nouvelle campagne créée.');
    };
  }

  function openWeather() {
    const body = `<div class="weather-grid">${state.regions.map(region => `<div class="weather-tile"><strong>${esc(region.name)}</strong><span>${esc(region.weather)} · ${fmt(region.temp, 0)} °C</span><span>Vent ${fmt(region.wind * 100, 0)} % · Soleil ${fmt(region.solar * 100, 0)} %</span></div>`).join('')}</div><div class="empty-state">La météo locale module la production éolienne et solaire à chaque étape de 10 minutes.</div>`;
    openModal('Météo nationale', 'Conditions régionales et disponibilité renouvelable estimée.', body, true);
  }

  function exportSave() {
    const payload = { application: 'GRID MANAGER – National Power Grid', schema: 1, exportedAt: new Date().toISOString(), state };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `grid-manager-sauvegarde-${new Date(state.timestamp).toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Fichier de sauvegarde exporté.');
  }

  function importSave(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const candidate = parsed.state || parsed;
        if (!isValidSave(candidate)) throw new Error('Structure de sauvegarde non reconnue.');
        if (!window.confirm('Remplacer la partie actuellement ouverte par cette sauvegarde ?')) return;
        state = { ...makeInitialState(), ...candidate, running: false };
        saveState(); render(); toast('Sauvegarde importée avec succès.');
      } catch (error) { toast(`Import impossible : ${error.message}`, 'danger'); }
    };
    reader.onerror = () => toast('Le fichier n’a pas pu être lu.', 'danger');
    reader.readAsText(file);
  }

  function installPrompt() {
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault(); deferredInstallPrompt = event;
      if (document.querySelector('.install-banner')) return;
      const node = document.createElement('div'); node.className = 'install-banner';
      node.innerHTML = '<span>Installer GRID MANAGER sur cet appareil</span><button>Installer</button><button data-dismiss>Plus tard</button>';
      document.body.appendChild(node);
      $('button:not([data-dismiss])', node).onclick = async () => { if (!deferredInstallPrompt) return; deferredInstallPrompt.prompt(); await deferredInstallPrompt.userChoice; deferredInstallPrompt = null; node.remove(); };
      $('[data-dismiss]', node).onclick = () => node.remove();
    });
    window.addEventListener('appinstalled', () => toast('GRID MANAGER est installé sur cet appareil.'));
  }

  function bindEvents() {
    $$('.nav-item, .mobile-nav button').forEach(button => button.onclick = () => showView(button.dataset.view));
    $$('[data-nav]').forEach(button => button.onclick = () => showView(button.dataset.nav));
    byId('playToggle').onclick = () => setRunning(!state.running);
    byId('saveNow').onclick = () => saveState({ quiet: false });
    byId('settingsOpen').onclick = openSettings; byId('settingsOpenTop').onclick = openSettings;
    byId('cloudOpen').onclick = openCloudManager;
    byId('decisionOpen').onclick = openDecisionModal;
    byId('exportSave').onclick = exportSave; byId('exportSave2').onclick = exportSave;
    byId('investOpen').onclick = openInvestments; byId('investOpen2').onclick = openInvestments; byId('investOpen3').onclick = openInvestments;
    byId('weatherOpen').onclick = openWeather;
    byId('repairLines').onclick = () => repairLine();
    byId('clearEvents').onclick = byId('clearEvents2').onclick = () => { state.events = state.events.slice(0, 2); renderEvents(); saveState(); toast('Le journal a été nettoyé.'); };
    byId('exchangeSlider').oninput = event => { byId('exchangeTargetLabel').textContent = `${Number(event.target.value) >= 0 ? '+' : ''}${fmt(Number(event.target.value), 1)} GW`; };
    byId('applyExchange').onclick = () => {
      state.exchangeTargetMW = Math.round(Number(byId('exchangeSlider').value) * 1000);
      addEvent('Programme d’échanges modifié', `${state.exchangeTargetMW >= 0 ? 'Export' : 'Import'} programmé : ${fmt(Math.abs(state.exchangeTargetMW) / 1000, 1)} GW.`, 'success', '↔'); render(); saveState(); toast('Programme d’échanges appliqué.');
    };
    $$('#fleetFilters .filter-chip').forEach(button => button.onclick = () => { fleetFilter = button.dataset.filter; $$('#fleetFilters .filter-chip').forEach(chip => chip.classList.toggle('active', chip === button)); renderFleet(); });
    byId('importFile').onchange = event => { const file = event.target.files[0]; if (file) importSave(file); event.target.value = ''; };
    window.addEventListener('resize', () => { drawFrequencyChart(); drawFinanceChart(); });
    window.addEventListener('pagehide', () => { if (state.settings.autosave) saveState(); });
    window.addEventListener('online', () => { toast(cloudSession?.access_token ? 'Connexion rétablie. Synchronisation de la partie…' : 'Connexion rétablie. La partie reste enregistrée localement.'); if (cloudPendingSnapshot && cloudSession?.access_token) queueCloudSnapshot(cloudPendingSnapshot, { force: cloudForceUpload, immediate: true }); });
    installPrompt();
  }

  async function boot() {
    const hadSave = await loadState();
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => false);
    bindEvents();
    const hash = location.hash.replace('#', '');
    if (VIEW_TITLES[hash]) showView(hash);
    render();
    if (hadSave) { toast('Partie locale restaurée.'); if (caughtUpSteps) saveState(); } else saveState();
    updateCloudStatus();
    if (cloudIsConfigured() && cloudSession?.access_token) cloudAfterLogin();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./service-worker.js').catch(error => console.warn('Service worker indisponible.', error));
    }
    window.setInterval(() => { if (cloudSession?.access_token || cloudIsConfigured()) updateCloudStatus(); else if (lastSavedAt) byId('saveStateLabel').textContent = `Sauvegarde locale · ${Math.max(0, Math.round((Date.now() - lastSavedAt) / 1000))} s`; }, 10000);
    function runBatch(count) {
      if (runtimeTimer) { clearInterval(runtimeTimer); runtimeTimer = null; }
      state.running = false;
      const autosave = state.settings.autosave;
      state.settings.autosave = false;
      for (let i = 0; i < Math.min(10000, Math.max(1, count)); i++) simulationStep({ silent: true });
      state.settings.autosave = autosave;
      render();
      return JSON.parse(JSON.stringify(state));
    }
    if (new URLSearchParams(location.search).get('test') === '1') window.GRID_MANAGER_TEST = {
      reset: () => { state = makeInitialState(); primeInitialDispatch(); render(); return JSON.parse(JSON.stringify(state)); },
      step: (count = 1) => runBatch(count),
      getState: () => JSON.parse(JSON.stringify(state)),
      pause: () => setRunning(false),
      save: () => saveState({ quiet: false }),
      selectRegion,
      setExchange: mw => { state.exchangeTargetMW = clamp(Number(mw), -4000, 5000); render(); },
      flow: () => { const f = powerFlow(); return { netMismatchMW: f.netMismatchMW, lines: state.lines.map(l => ({ id: l.id, flowMW: l.flowMW, capacity: l.capacity })) }; }
    };
    if (new URLSearchParams(location.search).get('test') === '1') {
      const bar = document.createElement('div');
      bar.id = 'simulationTestTools';
      bar.style.cssText = 'position:fixed;z-index:200;right:10px;top:76px;display:flex;gap:7px;padding:8px;background:#17283c;border:1px solid #60738b;border-radius:8px;color:#edf3fb;font:12px system-ui';
      bar.innerHTML = '<button id="testReset">Nouvelle partie test</button><button id="testRun1440">Simuler 10 jours</button><button id="testRun5000">Simuler 34 jours</button><button id="testCatchup">Préparer absence 48 h</button><button id="testSave">Sauvegarder</button><span id="testBatchStatus">Banc d’essai</span>';
      document.body.appendChild(bar);
      $$('#simulationTestTools button').forEach(button => { button.style.cssText = 'padding:7px 9px;border:1px solid #558365;border-radius:5px;background:#173725;color:#a9f2bf'; });
      byId('testReset').onclick = () => { const result = window.GRID_MANAGER_TEST.reset(); byId('testBatchStatus').textContent = `Nouvelle partie · ${fmt(result.generationMW / 1000, 1)} / ${fmt(result.demandMW / 1000, 1)} GW`; };
      byId('testSave').onclick = async () => { const saved = await window.GRID_MANAGER_TEST.save(); byId('testBatchStatus').textContent = saved ? 'Sauvegarde locale enregistrée' : 'Échec de la sauvegarde'; };
      byId('testCatchup').onclick = async () => { state.running = true; state.lastSimWallTime = Date.now() - 48 * 60 * 60 * 1000; const saved = await saveState(); byId('testBatchStatus').textContent = saved ? 'Absence simulée : 48 heures' : 'Échec de la sauvegarde'; };
      byId('testRun1440').onclick = () => {
        const capacities = state.lines.map(line => line.capacity);
        const result = runBatch(1440);
        const stable = result.lines.every((line, index) => line.capacity === capacities[index]);
        byId('testBatchStatus').textContent = `10 j · ${fmt(result.frequencyHz, 2)} Hz · capacités ${stable ? 'stables' : 'modifiées'} · ${Math.round(result.score)} pts`;
      };
      byId('testRun5000').onclick = () => {
        const capacities = state.lines.map(line => line.capacity);
        const result = runBatch(5000);
        const stable = result.lines.every((line, index) => line.capacity === capacities[index]);
        byId('testBatchStatus').textContent = `34 j · ${fmt(result.frequencyHz, 2)} Hz · ${result.blackoutSteps} pas délestés · capacités ${stable ? 'stables' : 'modifiées'} · ${Math.round(result.score)} pts`;
      };
    }
  }

  document.addEventListener('DOMContentLoaded', boot, { once: true });
})();
