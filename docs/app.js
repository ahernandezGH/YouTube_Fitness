import { auth, db, provider, signInWithPopup, signOut, onAuthStateChanged, doc, getDoc, setDoc } from './firebase-config.js';

// Categorías y niveles para clasificar videos
const CATEGORIES = {
  cardio: ['cardio', 'hiit', 'tabata', 'quemar', 'sudor', 'emom', 'amrap', 'aerobico', 'running', 'correr', 'lazo', 'cuerda', 'jumping', 'resistencia', 'metcon'],
  core: ['abdomen', 'core', 'abs', 'oblicuos', 'six pack', 'plank', 'plancha', 'crunch', 'abdominales', 'abdominals', 'lumbar', 'lumbares', 'sit up', 'sit-up'],
  upper: ['pecho', 'espalda', 'brazo', 'hombro', 'upper', 'biceps', 'triceps', 'chest', 'back', 'pull up', 'push up', 'dominadas', 'lagartijas', 'hombros'],
  lower: ['pierna', 'gluteo', 'lower', 'leg', 'squat', 'pantorrilla', 'quads', 'femoral', 'isquio', 'gemelos', 'zancada', 'lunges', 'peso muerto', 'deadlift'],
  full: ['completo', 'full body', 'todo el cuerpo', 'fullbody', 'cuerpo completo']
};

const LEVELS = {
  basic: ['principiante', 'basico', 'sin equipo', 'beginner', 'facil', 'cero'],
  intermediate: ['intermedio', 'medio', 'intermediate'],
  advanced: ['avanzado', 'intenso', 'pro', 'advanced', 'hardcore', 'extremo']
};

const CATEGORY_NAMES = {
  upper: 'Tren Superior',
  lower: 'Tren Inferior',
  full: 'Cuerpo Completo',
  core: 'Core',
  cardio: 'Cardio',
  unknown: 'Otros'
};

// Usuario actual de Firebase
let currentUser = null;

// Storage Helper dinámico (Firestore o LocalStorage)
const storage = {
  get: async (keys, callback) => {
    if (currentUser) {
      // Leer de Firestore
      try {
        const docRef = doc(db, "users", currentUser.uid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const remoteData = docSnap.data();
          const result = {};
          keys.forEach(key => {
            result[key] = remoteData[key] !== undefined ? remoteData[key] : undefined;
          });
          callback(result);
          return;
        }
      } catch (err) {
        console.error("Error reading from Firestore:", err);
      }
    }
    
    // Fallback LocalStorage
    const result = {};
    keys.forEach(key => {
      const val = localStorage.getItem('yt_fitness_' + key);
      try {
        result[key] = val !== null ? JSON.parse(val) : undefined;
      } catch (e) {
        result[key] = val;
      }
    });
    callback(result);
  },
  set: async (data, callback) => {
    let ok = true;
    let error = null;
    if (currentUser) {
      // Guardar en Firestore
      try {
        const docRef = doc(db, "users", currentUser.uid);
        // Usar merge:true para no sobreescribir campos faltantes
        await setDoc(docRef, data, { merge: true });
      } catch (err) {
        console.error("Error writing to Firestore:", err);
        ok = false;
        error = err;
      }
    } else {
      // Guardar en LocalStorage
      try {
        Object.entries(data).forEach(([key, value]) => {
          localStorage.setItem('yt_fitness_' + key, JSON.stringify(value));
        });
      } catch (err) {
        console.error("Error writing to LocalStorage:", err);
        ok = false;
        error = err;
      }
    }
    if (callback) callback(ok, error);
    return { ok, error };
  },
  getAll: async (callback) => {
    if (currentUser) {
      try {
        const docRef = doc(db, "users", currentUser.uid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          callback(docSnap.data());
          return;
        }
      } catch (err) {
        console.error("Error fetching all from Firestore:", err);
      }
    }
    const result = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key.startsWith('yt_fitness_')) {
        const cleanKey = key.replace('yt_fitness_', '');
        try {
          result[cleanKey] = JSON.parse(localStorage.getItem(key));
        } catch (e) {
          result[cleanKey] = localStorage.getItem(key);
        }
      }
    }
    callback(result);
  }
};

// Autenticación de Firebase y UI
document.addEventListener('DOMContentLoaded', () => {
  const authBtn = document.getElementById('authBtn');
  const userNameDisplay = document.getElementById('userNameDisplay');

  // Si auth existe (no falló la inicialización)
  if (auth) {
    onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      if (user) {
        // Usuario logueado
        userNameDisplay.textContent = `Hola, ${user.displayName ? user.displayName.split(' ')[0] : 'Usuario'}`;
        userNameDisplay.style.display = 'inline-block';
        authBtn.textContent = 'Cerrar Sesión';
        authBtn.classList.remove('auth-btn-login');
        authBtn.classList.add('auth-btn-logout');
      } else {
        // Usuario desconectado
        userNameDisplay.style.display = 'none';
        authBtn.textContent = 'Iniciar Sesión';
        authBtn.classList.remove('auth-btn-logout');
        authBtn.classList.add('auth-btn-login');
      }
      
      // Recargar el estado (Firestore si logueado, LocalStorage si no)
      initLoad();
    });

    authBtn.addEventListener('click', async () => {
      try {
        if (currentUser) {
          await signOut(auth);
        } else {
          await signInWithPopup(auth, provider);
        }
      } catch (error) {
        console.error("Error de Autenticación:", error);
        alert("Error de autenticación: " + error.message);
      }
    });
  } else {
    if (authBtn) authBtn.style.display = 'none';
    initLoad();
  }
});

let allVideos = [];
let library = [];
let customTags = [];
let discarded = [];
let activeTab = 'feed';
let channels = [];
let currentTheme = 'dark';
let selectedIncludeTags = [];
let selectedExcludeTags = [];
let presetFilters = [];
let activePresetFilterId = '';

// Paginación incremental y selección en lote (Feed / Biblioteca)
const RENDER_PAGE_SIZE = 24;
const LIBRARY_SORT_STORAGE_KEY = 'yt_fitness_library_sort';
const LEVEL_SORT_ORDER = {
  basic: 1,
  intermediate: 2,
  advanced: 3
};
let librarySort = 'default';
let currentRenderItems = [];
let renderedCount = 0;
let selectedFeedIds = new Set();
let lastCheckedFeedId = null;
let scrollObserver = null;

// Helpers de red resilientes (Timeout + Concurrencia + Cascada de Proxies CORS)
const DURATION_CACHE_KEY = 'yt_fitness_duration_cache';
const MAX_DURATION_CACHE_ENTRIES = 2000;
let activeFeedLoadToken = 0;

function loadDurationCache() {
  try {
    const raw = localStorage.getItem(DURATION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveDurationCache(cache) {
  try {
    const entries = Object.entries(cache);
    const trimmed = entries.length > MAX_DURATION_CACHE_ENTRIES
      ? Object.fromEntries(entries.slice(entries.length - MAX_DURATION_CACHE_ENTRIES))
      : cache;
    localStorage.setItem(DURATION_CACHE_KEY, JSON.stringify(trimmed));
  } catch (e) {
    // Ignorar errores de cuota/modo privado
  }
}

async function runWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const current = nextIndex++;
      if (current >= items.length) break;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

async function fetchWithTimeout(url, options = {}, timeout = 8000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    clearTimeout(id);
    return response;
  } catch (e) {
    clearTimeout(id);
    throw e;
  }
}

function appendCacheBuster(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('_cb', Date.now().toString());
    return parsed.toString();
  } catch (e) {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}_cb=${Date.now()}`;
  }
}

function isProxyErrorHtml(bodyText) {
  if (!bodyText) return true;
  return (
    bodyText.includes('cf-error-details') ||
    /allorigins\.win\s*\|\s*52\d/i.test(bodyText) ||
    (bodyText.includes('Connection timed out') && bodyText.includes('Cloudflare')) ||
    bodyText.includes('Attention Required! | Cloudflare')
  );
}

function isValidProxyPayload(targetUrl, bodyText) {
  if (isProxyErrorHtml(bodyText)) return false;
  if (targetUrl.includes('/feeds/videos.xml')) {
    return bodyText.includes('<feed') || bodyText.includes('<entry');
  }
  return bodyText.trim().length > 0;
}

async function fetchProxy(url, { timeout = 8000, bustCache = false } = {}) {
  const targetUrl = bustCache ? appendCacheBuster(url) : url;
  const proxies = [
    { type: 'raw', timeoutMs: timeout, build: (u) => `https://allorigins.hexlet.app/raw?url=${encodeURIComponent(u)}` },
    { type: 'raw', timeoutMs: Math.min(timeout, 4500), build: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
    { type: 'json_get', timeoutMs: Math.min(timeout, 4500), build: (u) => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}` }
  ];

  let lastStatusResponse = null;

  for (const proxy of proxies) {
    try {
      const res = await fetchWithTimeout(proxy.build(targetUrl), { cache: 'no-store' }, proxy.timeoutMs);
      if (proxy.type === 'json_get') {
        if (!res.ok) continue;
        const data = await res.json();
        const httpCode = data?.status?.http_code || 200;
        if (httpCode === 404 || httpCode === 403 || httpCode === 400) {
          lastStatusResponse = { ok: false, status: httpCode, text: async () => '' };
          continue;
        }
        if (typeof data?.contents === 'string' && isValidProxyPayload(targetUrl, data.contents)) {
          return { ok: true, status: 200, text: async () => data.contents };
        }
      } else {
        const bodyText = await res.text();
        if ((res.status === 404 || res.status === 403 || res.status === 400) && !isProxyErrorHtml(bodyText)) {
          lastStatusResponse = { ok: false, status: res.status, text: async () => bodyText };
          continue;
        }
        if (res.ok && isValidProxyPayload(targetUrl, bodyText)) {
          return { ok: true, status: res.status, text: async () => bodyText };
        }
      }
    } catch (err) {
      // Continuar con el siguiente proxy de respaldo
    }
  }

  if (lastStatusResponse) {
    return lastStatusResponse;
  }
  throw new Error('No se pudo conectar con YouTube a través de los proxies CORS.');
}

function getXmlTagText(parent, nsUri, localName, qualifiedName) {
  if (!parent) return '';
  if (nsUri) {
    const nsNodes = parent.getElementsByTagNameNS(nsUri, localName);
    if (nsNodes && nsNodes.length > 0 && nsNodes[0].textContent) {
      return nsNodes[0].textContent.trim();
    }
  }
  const qNodes = qualifiedName ? parent.getElementsByTagName(qualifiedName) : null;
  if (qNodes && qNodes.length > 0 && qNodes[0].textContent) {
    return qNodes[0].textContent.trim();
  }
  const lNodes = parent.getElementsByTagName(localName);
  if (lNodes && lNodes.length > 0 && lNodes[0].textContent) {
    return lNodes[0].textContent.trim();
  }
  return '';
}

function parseRssXml(xmlText) {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('El feed RSS recibido no tiene un formato XML válido.');
  }

  const feedTitle = xmlDoc.getElementsByTagName('title')[0]?.textContent?.trim() || '';
  const rawEntries = Array.from(xmlDoc.getElementsByTagName('entry'));
  const YT_NS = 'http://www.youtube.com/xml/schemas/2015';
  const MRSS_NS = 'http://search.yahoo.com/mrss/';

  const entries = rawEntries.map((entry) => {
    let videoId = getXmlTagText(entry, YT_NS, 'videoId', 'yt:videoId');
    if (!videoId) {
      const atomId = entry.getElementsByTagName('id')[0]?.textContent || '';
      const idMatch = atomId.match(/yt:video:([a-zA-Z0-9_-]{11})/);
      if (idMatch) videoId = idMatch[1];
    }
    const linkHref = entry.getElementsByTagName('link')[0]?.getAttribute('href') || '';
    if (!videoId && linkHref) {
      videoId = extractVideoId(linkHref) || '';
    }

    const title = entry.getElementsByTagName('title')[0]?.textContent?.trim() || '';
    const date = entry.getElementsByTagName('published')[0]?.textContent?.trim() || new Date().toISOString();
    const author = entry.getElementsByTagName('author')[0]?.getElementsByTagName('name')[0]?.textContent?.trim() || '';

    const mediaGroup =
      entry.getElementsByTagNameNS(MRSS_NS, 'group')[0] ||
      entry.getElementsByTagName('media:group')[0] ||
      entry;
    const description = getXmlTagText(mediaGroup, MRSS_NS, 'description', 'media:description');
    const thumbEl =
      mediaGroup.getElementsByTagNameNS(MRSS_NS, 'thumbnail')[0] ||
      mediaGroup.getElementsByTagName('media:thumbnail')[0];
    const thumbnail = thumbEl?.getAttribute('url') || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');

    return { videoId, title, date, author, description, thumbnail, link: linkHref };
  }).filter(item => Boolean(item.videoId));

  return { title: feedTitle, entries };
}

function normalizeRssJsonDate(pubDate) {
  if (!pubDate) return new Date().toISOString();
  const parsed = new Date(pubDate.includes('T') ? pubDate : `${pubDate.replace(' ', 'T')}Z`);
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

async function fetchFeedEntries(rssUrl, { timeout = 8000, bustCache = false } = {}) {
  let lastError = null;

  try {
    const response = await fetchProxy(rssUrl, { timeout, bustCache });
    if (response.ok) {
      const text = await response.text();
      return parseRssXml(text);
    }
    const err = new Error(`YouTube devolvió el estado HTTP ${response.status}.`);
    err.status = response.status;
    lastError = err;
    if (response.status === 404 || response.status === 403) {
      throw err;
    }
  } catch (err) {
    lastError = err;
    if (err?.status === 404 || err?.status === 403) {
      throw err;
    }
  }

  // Fallback estructurado vía rss2json si los proxies XML están caídos
  try {
    const cleanRssUrl = bustCache ? appendCacheBuster(rssUrl) : rssUrl;
    const rss2JsonUrl = `https://api.rss2json.com/v1/api.json?count=25&rss_url=${encodeURIComponent(cleanRssUrl)}`;
    const res = await fetchWithTimeout(rss2JsonUrl, { cache: 'no-store' }, timeout);
    if (res.ok) {
      const data = await res.json();
      if (data?.status === 'ok' && Array.isArray(data.items)) {
        const entries = data.items.map((item) => {
          const guidMatch = (item.guid || '').match(/yt:video:([a-zA-Z0-9_-]{11})/);
          const videoId = extractVideoId(item.link) || (guidMatch ? guidMatch[1] : '');
          return {
            videoId,
            title: (item.title || '').trim(),
            date: normalizeRssJsonDate(item.pubDate),
            author: (item.author || '').trim(),
            description: (item.description || '').replace(/<[^>]+>/g, ' ').trim(),
            thumbnail: item.thumbnail || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''),
            link: item.link || ''
          };
        }).filter(item => Boolean(item.videoId));

        return {
          title: data.feed?.title?.trim() || '',
          entries
        };
      }
    }
  } catch (fallbackErr) {
    console.warn('Fallback rss2json no disponible:', fallbackErr);
  }

  throw lastError || new Error('No se pudo obtener el feed RSS de YouTube.');
}

document.addEventListener('DOMContentLoaded', () => {
  // Tab Elements
  const feedTabBtn = document.getElementById('feedTabBtn');
  const libraryTabBtn = document.getElementById('libraryTabBtn');
  const configTabBtn = document.getElementById('configTabBtn');
  const videosSection = document.getElementById('videosSection');
  const configSection = document.getElementById('configSection');

  // Config UI Elements
  const channelListEl = document.getElementById('channelList');
  const customTagsContainer = document.getElementById('customTagsContainer');

  // Tabs Navigation Event Listeners
  feedTabBtn.addEventListener('click', () => {
    activeTab = 'feed';
    switchTab(feedTabBtn, videosSection);
    renderVideos();
  });

  libraryTabBtn.addEventListener('click', () => {
    activeTab = 'library';
    switchTab(libraryTabBtn, videosSection);
    renderVideos();
  });

  configTabBtn.addEventListener('click', () => {
    switchTab(configTabBtn, configSection);
    updateMissingDurationsSummary();
  });

  function switchTab(activeBtn, activePane) {
    [feedTabBtn, libraryTabBtn, configTabBtn].forEach(btn => btn.classList.remove('active'));
    [videosSection, configSection].forEach(pane => pane.classList.remove('active'));
    
    activeBtn.classList.add('active');
    activePane.classList.add('active');
    updateChannelFilterOptions();
  }

  // Feed Batch Selection & Scroll Controls
  const selectAllVisibleFeedBtn = document.getElementById('selectAllVisibleFeedBtn');
  if (selectAllVisibleFeedBtn) {
    selectAllVisibleFeedBtn.addEventListener('click', selectAllVisibleFeedVideos);
  }
  const clearFeedSelectionBtn = document.getElementById('clearFeedSelectionBtn');
  if (clearFeedSelectionBtn) {
    clearFeedSelectionBtn.addEventListener('click', clearFeedSelection);
  }
  const batchSaveFeedBtn = document.getElementById('batchSaveFeedBtn');
  if (batchSaveFeedBtn) {
    batchSaveFeedBtn.addEventListener('click', saveSelectedFeedVideos);
  }
  const batchDiscardFeedBtn = document.getElementById('batchDiscardFeedBtn');
  if (batchDiscardFeedBtn) {
    batchDiscardFeedBtn.addEventListener('click', discardSelectedFeedVideos);
  }
  const loadMoreBtn = document.getElementById('loadMoreBtn');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', renderNextVideoBatch);
  }
  setupScrollObserver();

  // Library Maintenance Controls
  const fillDurationsBtn = document.getElementById('fillDurationsBtn');
  if (fillDurationsBtn) {
    fillDurationsBtn.addEventListener('click', updateMissingLibraryDurations);
  }
  const cancelMaintenanceBtn = document.getElementById('cancelMaintenanceBtn');
  if (cancelMaintenanceBtn) {
    cancelMaintenanceBtn.addEventListener('click', () => {
      maintenanceCancelled = true;
      cancelMaintenanceBtn.disabled = true;
    });
  }
  const checkUnavailableBtn = document.getElementById('checkUnavailableBtn');
  if (checkUnavailableBtn) {
    checkUnavailableBtn.addEventListener('click', scanUnavailableLibraryVideos);
  }
  const deleteUnavailableBtn = document.getElementById('deleteUnavailableBtn');
  if (deleteUnavailableBtn) {
    deleteUnavailableBtn.addEventListener('click', deletePendingUnavailableVideos);
  }

  // Load configuration & videos
  document.getElementById('refreshBtn').addEventListener('click', () => loadVideos(true));
  document.getElementById('typeFilter').addEventListener('change', renderVideos);
  document.getElementById('levelFilter').addEventListener('change', renderVideos);
  document.getElementById('channelFilter').addEventListener('change', renderVideos);

  const librarySortSelect = document.getElementById('librarySortSelect');
  setLibrarySort(loadSavedLibrarySort(), false);
  if (librarySortSelect) {
    librarySortSelect.addEventListener('change', (e) => {
      setLibrarySort(e.target.value, true);
    });
  }
  
  // Multi-select Tag Filters Dropdown Controls
  const includeTagsDropdown = document.getElementById('includeTagsDropdown');
  const includeTagsBtn = document.getElementById('includeTagsBtn');
  const includeTagsMenu = document.getElementById('includeTagsMenu');

  const excludeTagsDropdown = document.getElementById('excludeTagsDropdown');
  const excludeTagsBtn = document.getElementById('excludeTagsBtn');
  const excludeTagsMenu = document.getElementById('excludeTagsMenu');

  if (includeTagsBtn) {
    includeTagsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = includeTagsMenu.style.display === 'flex';
      includeTagsMenu.style.display = isOpen ? 'none' : 'flex';
      includeTagsDropdown.classList.toggle('open', !isOpen);
      if (excludeTagsMenu) {
        excludeTagsMenu.style.display = 'none';
        excludeTagsDropdown.classList.remove('open');
      }
    });
  }

  if (excludeTagsBtn) {
    excludeTagsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = excludeTagsMenu.style.display === 'flex';
      excludeTagsMenu.style.display = isOpen ? 'none' : 'flex';
      excludeTagsDropdown.classList.toggle('open', !isOpen);
      if (includeTagsMenu) {
        includeTagsMenu.style.display = 'none';
        includeTagsDropdown.classList.remove('open');
      }
    });
  }

  if (includeTagsMenu) includeTagsMenu.addEventListener('click', (e) => e.stopPropagation());
  if (excludeTagsMenu) excludeTagsMenu.addEventListener('click', (e) => e.stopPropagation());

  document.addEventListener('click', () => {
    if (includeTagsMenu) {
      includeTagsMenu.style.display = 'none';
      includeTagsDropdown.classList.remove('open');
    }
    if (excludeTagsMenu) {
      excludeTagsMenu.style.display = 'none';
      excludeTagsDropdown.classList.remove('open');
    }
  });

  const selectAllIncludeTagsBtn = document.getElementById('selectAllIncludeTagsBtn');
  if (selectAllIncludeTagsBtn) {
    selectAllIncludeTagsBtn.addEventListener('click', () => {
      selectedIncludeTags = [];
      updateCustomTagFilters();
      renderVideos();
    });
  }

  const clearIncludeTagsBtn = document.getElementById('clearIncludeTagsBtn');
  if (clearIncludeTagsBtn) {
    clearIncludeTagsBtn.addEventListener('click', () => {
      selectedIncludeTags = [];
      updateCustomTagFilters();
      renderVideos();
    });
  }

  const clearExcludeTagsBtn = document.getElementById('clearExcludeTagsBtn');
  if (clearExcludeTagsBtn) {
    clearExcludeTagsBtn.addEventListener('click', () => {
      selectedExcludeTags = [];
      updateCustomTagFilters();
      renderVideos();
    });
  }

  // Preconfigured Filters Listeners
  const presetFilterSelect = document.getElementById('presetFilterSelect');
  if (presetFilterSelect) {
    presetFilterSelect.addEventListener('change', (e) => {
      applyPresetFilter(e.target.value);
    });
  }

  const saveCurrentFilterBtn = document.getElementById('saveCurrentFilterBtn');
  if (saveCurrentFilterBtn) {
    saveCurrentFilterBtn.addEventListener('click', () => {
      saveCurrentFilterAsPreset();
    });
  }

  const createPresetBtn = document.getElementById('createPresetBtn');
  if (createPresetBtn) {
    createPresetBtn.addEventListener('click', () => {
      createPresetFromConfigForm();
    });
  }

  // Theme Toggle Button & Select
  const themeToggleBtn = document.getElementById('themeToggleBtn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      setTheme(currentTheme === 'light' ? 'dark' : 'light');
    });
  }

  const themeSelectEl = document.getElementById('themeSelect');
  if (themeSelectEl) {
    themeSelectEl.addEventListener('change', (e) => {
      setTheme(e.target.value);
    });
  }

  // Manual Add Video / Playlist (clic y tecla Enter)
  document.getElementById('addVideoUrlBtn').addEventListener('click', addVideoByUrl);
  const videoUrlInputEl = document.getElementById('videoUrlInput');
  if (videoUrlInputEl) {
    videoUrlInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addVideoByUrl();
      }
    });
  }

  // Setup Config Page Event Listeners
  document.getElementById('addChannelBtn').addEventListener('click', () => {
    const id = document.getElementById('channelId').value.trim();
    const name = document.getElementById('channelName').value.trim();
    const priority = parseInt(document.getElementById('channelPriority').value);

    if (id && name && !isNaN(priority)) {
      channels.push({ id, name, priority });
      renderChannels();
      document.getElementById('channelId').value = '';
      document.getElementById('channelName').value = '';
      document.getElementById('channelPriority').value = '0';
    } else {
      alert('Por favor, rellena todos los campos del canal correctamente.');
    }
  });

  document.getElementById('addTagBtn').addEventListener('click', () => {
    const newTag = document.getElementById('newTagInput').value.trim();
    if (newTag && !customTags.includes(newTag)) {
      customTags.push(newTag);
      storage.set({ customTags }, () => {
        renderCustomTags();
        renderPresetFiltersConfig();
        updateCustomTagFilters();
        document.getElementById('newTagInput').value = '';
      });
    }
  });

  document.getElementById('saveBtn').addEventListener('click', () => {
    const minDuration = parseInt(document.getElementById('minDuration').value);
    const sliceCount = parseInt(document.getElementById('sliceCount').value);
    const offsetCount = parseInt(document.getElementById('offsetCount').value);
    
    storage.set({
      channels,
      minDuration: isNaN(minDuration) ? 10 : minDuration,
      sliceCount: isNaN(sliceCount) ? 5 : sliceCount,
      offsetCount: isNaN(offsetCount) ? 0 : offsetCount
    }, () => {
      alert('Configuración guardada correctamente.');
      loadVideos();
    });
  });

  // Export / Import
  document.getElementById('exportBtn').addEventListener('click', () => {
    storage.getAll((allData) => {
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(allData, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", "youtube_fitness_backup.json");
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    });
  });

  const importFileEl = document.getElementById('importFile');
  document.getElementById('importBtn').addEventListener('click', () => {
    importFileEl.click();
  });

  importFileEl.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target.result);
        if (importedData && typeof importedData === 'object') {
          storage.set(importedData, (ok) => {
            if (!ok) {
              alert('Error al guardar la copia de seguridad en la nube. Revisa tu conexión e inténtalo de nuevo.');
              return;
            }
            alert('Copia de seguridad importada correctamente. La página se actualizará.');
            window.location.reload();
          });
        } else {
          alert('El archivo no tiene un formato válido.');
        }
      } catch (err) {
        alert('Error al leer el archivo JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
    importFileEl.value = '';
  });

  // Event delegation for dynamically rendered video list
  const videoListEl = document.getElementById('videoList');
  videoListEl.addEventListener('click', (e) => {
    const target = e.target;

    // Feed Multi-select Checkbox
    if (target.classList.contains('feed-select-checkbox')) {
      e.stopPropagation();
      handleFeedCheckboxClick(target, e.shiftKey);
      return;
    }

    // Video Tag Remove Button
    if (target.classList.contains('video-tag-remove')) {
      e.preventDefault();
      e.stopPropagation();
      const id = target.getAttribute('data-id');
      const tag = target.getAttribute('data-tag');
      removeTagFromLibraryVideo(id, tag);
      return;
    }

    // Save Button
    if (target.classList.contains('btn-save')) {
      e.preventDefault();
      const id = target.getAttribute('data-id');
      saveToLibrary(id);
      return;
    }
    
    // Discard Button
    if (target.classList.contains('btn-discard')) {
      e.preventDefault();
      const id = target.getAttribute('data-id');
      discardVideo(id);
      return;
    }
    
    // Favorite Button (Star)
    if (target.closest('.btn-favorite')) {
      e.preventDefault();
      const btn = target.closest('.btn-favorite');
      const id = btn.getAttribute('data-id');
      toggleLibraryVideoFavorite(id);
      return;
    }
    
    // Remove Button
    if (target.classList.contains('btn-remove')) {
      e.preventDefault();
      const id = target.getAttribute('data-id');
      removeFromLibrary(id);
      return;
    }
    
    // Clicking Card opens Video
    const videoItem = target.closest('.video-item');
    if (videoItem) {
      if (target.closest('select') || target.closest('button') || target.closest('input') || target.closest('label')) {
        return;
      }
      const id = videoItem.getAttribute('data-id');
      window.open(`https://www.youtube.com/watch?v=${id}`, '_blank');
    }
  });

  videoListEl.addEventListener('change', (e) => {
    const target = e.target;
    const id = target.getAttribute('data-id');
    if (target.classList.contains('library-select')) {
      updateLibraryVideoCategory(id, target.value);
    } else if (target.classList.contains('library-level-select')) {
      updateLibraryVideoLevel(id, target.value);
    } else if (target.classList.contains('library-add-tag-select')) {
      const tag = target.value;
      if (tag) {
        addTagToLibraryVideo(id, tag);
      }
    } else if (target.classList.contains('library-channel-select')) {
      updateLibraryVideoChannel(id, target.value);
    }
  });
});

// Initial config loading
function initLoad() {
  storage.get(['channels', 'minDuration', 'sliceCount', 'offsetCount', 'customTags', 'discarded', 'library', 'theme', 'presetFilters'], (data) => {
    channels = data.channels || [];
    customTags = data.customTags || [];
    discarded = data.discarded || [];
    library = data.library || [];
    presetFilters = data.presetFilters || [];

    // Normalización de canales en la biblioteca
    library.forEach(v => {
      if (v) v.channelName = (v.channelName || 'Manual').trim();
    });

    // Theme initialization
    const savedTheme = data.theme || (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    setTheme(savedTheme, false);

    // Set configuration inputs
    document.getElementById('minDuration').value = data.minDuration !== undefined ? data.minDuration : 10;
    document.getElementById('sliceCount').value = data.sliceCount !== undefined ? data.sliceCount : 5;
    document.getElementById('offsetCount').value = data.offsetCount !== undefined ? data.offsetCount : 0;

    renderChannels();
    renderCustomTags();
    renderPresetFiltersConfig();
    updatePresetFilterSelect();
    updateCustomTagFilters();
    updateChannelFilterOptions();
    updateMissingDurationsSummary();
    loadVideos(true, data);
  });
}

function updateChannelFilterOptions() {
  const channelFilterEl = document.getElementById('channelFilter');
  if (!channelFilterEl) return;

  const currentSelected = (channelFilterEl.value || 'all').trim();

  // Recopilar todos los nombres de canales únicos de:
  // 1. Canales configurados
  // 2. Videos de la biblioteca
  // 3. Videos del feed
  // 4. "Manual"
  const channelMap = new Map();

  (channels || []).forEach(ch => {
    if (ch && ch.name && ch.name.trim()) {
      const trimmed = ch.name.trim();
      channelMap.set(trimmed.toLowerCase(), trimmed);
    }
  });

  (library || []).forEach(v => {
    if (v && v.channelName && v.channelName.trim()) {
      const trimmed = v.channelName.trim();
      if (!channelMap.has(trimmed.toLowerCase())) {
        channelMap.set(trimmed.toLowerCase(), trimmed);
      }
    }
  });

  (allVideos || []).forEach(v => {
    if (v && v.channelName && v.channelName.trim()) {
      const trimmed = v.channelName.trim();
      if (!channelMap.has(trimmed.toLowerCase())) {
        channelMap.set(trimmed.toLowerCase(), trimmed);
      }
    }
  });

  if (!channelMap.has('manual')) {
    channelMap.set('manual', 'Manual');
  }

  const sortedNames = Array.from(channelMap.values()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

  channelFilterEl.innerHTML = '<option value="all">Todos los canales</option>';
  sortedNames.forEach(name => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    channelFilterEl.appendChild(opt);
  });

  // Restaurar selección anterior de forma insensible a mayúsculas
  if (currentSelected && currentSelected !== 'all') {
    const matchingOption = Array.from(channelFilterEl.options).find(o => o.value.toLowerCase().trim() === currentSelected.toLowerCase());
    if (matchingOption) {
      channelFilterEl.value = matchingOption.value;
    } else {
      channelFilterEl.value = 'all';
    }
  } else {
    channelFilterEl.value = 'all';
  }
}

function setTheme(theme, shouldSave = true) {
  currentTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', currentTheme);
  
  const themeIconEl = document.getElementById('themeIcon');
  if (themeIconEl) {
    themeIconEl.textContent = currentTheme === 'light' ? '☀️' : '🌙';
  }

  const themeToggleBtn = document.getElementById('themeToggleBtn');
  if (themeToggleBtn) {
    themeToggleBtn.title = currentTheme === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro';
  }

  const themeSelectEl = document.getElementById('themeSelect');
  if (themeSelectEl) {
    themeSelectEl.value = currentTheme;
  }

  if (shouldSave) {
    storage.set({ theme: currentTheme });
  }
}

function renderChannels() {
  const channelListEl = document.getElementById('channelList');
  channelListEl.innerHTML = '';
  channels.forEach((ch, index) => {
    const li = document.createElement('li');
    li.textContent = `[Prio: ${ch.priority}] ${ch.name} (${ch.id})`;
    const delBtn = document.createElement('button');
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', () => {
      channels.splice(index, 1);
      renderChannels();
    });
    li.appendChild(delBtn);
    channelListEl.appendChild(li);
  });
}

function renderCustomTags() {
  const customTagsContainer = document.getElementById('customTagsContainer');
  customTagsContainer.innerHTML = '';
  customTags.forEach((tag, index) => {
    const span = document.createElement('span');
    span.className = 'tag-badge';
    
    const tagText = document.createElement('span');
    tagText.textContent = tag;
    span.appendChild(tagText);

    const orderControls = document.createElement('span');
    orderControls.className = 'tag-order-controls';

    const upBtn = document.createElement('button');
    upBtn.className = 'tag-move-btn';
    upBtn.textContent = '◀';
    upBtn.title = 'Mover a la izquierda';
    upBtn.disabled = index === 0;
    upBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      moveCustomTag(index, -1);
    });

    const downBtn = document.createElement('button');
    downBtn.className = 'tag-move-btn';
    downBtn.textContent = '▶';
    downBtn.title = 'Mover a la derecha';
    downBtn.disabled = index === customTags.length - 1;
    downBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      moveCustomTag(index, 1);
    });

    orderControls.appendChild(upBtn);
    orderControls.appendChild(downBtn);
    span.appendChild(orderControls);

    const delBtn = document.createElement('button');
    delBtn.className = 'tag-delete-btn';
    delBtn.innerHTML = '&times;';
    delBtn.title = 'Eliminar etiqueta';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      customTags.splice(index, 1);
      storage.set({ customTags }, () => {
        renderCustomTags();
        renderPresetFiltersConfig();
        updateCustomTagFilters();
        renderVideos();
      });
    });

    span.appendChild(delBtn);
    customTagsContainer.appendChild(span);
  });
}

function moveCustomTag(index, direction) {
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= customTags.length) return;
  const [movedTag] = customTags.splice(index, 1);
  customTags.splice(newIndex, 0, movedTag);
  storage.set({ customTags }, () => {
    renderCustomTags();
    renderPresetFiltersConfig();
    updateCustomTagFilters();
    renderVideos();
  });
}

function updateCustomTagFilters() {
  // Limpiar etiquetas eliminadas de las selecciones
  selectedIncludeTags = selectedIncludeTags.filter(t => t === 'none' || customTags.some(ct => ct.toLowerCase().trim() === t.toLowerCase().trim()));
  selectedExcludeTags = selectedExcludeTags.filter(t => customTags.some(ct => ct.toLowerCase().trim() === t.toLowerCase().trim()));

  // Renderizar opciones de inclusión
  const includeOptionsList = document.getElementById('includeTagsOptionsList');
  if (includeOptionsList) {
    includeOptionsList.innerHTML = '';

    // Opción: Sin etiqueta
    const noTagLabel = document.createElement('label');
    noTagLabel.className = 'multi-select-option';
    const noTagCheckbox = document.createElement('input');
    noTagCheckbox.type = 'checkbox';
    noTagCheckbox.value = 'none';
    noTagCheckbox.checked = selectedIncludeTags.includes('none');
    noTagCheckbox.addEventListener('change', () => {
      toggleIncludeTag('none', noTagCheckbox.checked);
    });
    noTagLabel.appendChild(noTagCheckbox);
    noTagLabel.appendChild(document.createTextNode(' Sin etiqueta'));
    includeOptionsList.appendChild(noTagLabel);

    // Opciones por cada etiqueta personalizada
    customTags.forEach(tag => {
      const tagLabel = document.createElement('label');
      tagLabel.className = 'multi-select-option';
      const tagCheckbox = document.createElement('input');
      tagCheckbox.type = 'checkbox';
      tagCheckbox.value = tag;
      tagCheckbox.checked = selectedIncludeTags.some(t => t.toLowerCase().trim() === tag.toLowerCase().trim());
      tagCheckbox.addEventListener('change', () => {
        toggleIncludeTag(tag, tagCheckbox.checked);
      });
      tagLabel.appendChild(tagCheckbox);
      tagLabel.appendChild(document.createTextNode(` ${tag}`));
      includeOptionsList.appendChild(tagLabel);
    });
  }

  // Renderizar opciones de exclusión
  const excludeOptionsList = document.getElementById('excludeTagsOptionsList');
  if (excludeOptionsList) {
    excludeOptionsList.innerHTML = '';
    customTags.forEach(tag => {
      const tagLabel = document.createElement('label');
      tagLabel.className = 'multi-select-option exclude-option';
      const tagCheckbox = document.createElement('input');
      tagCheckbox.type = 'checkbox';
      tagCheckbox.value = tag;
      tagCheckbox.checked = selectedExcludeTags.some(t => t.toLowerCase().trim() === tag.toLowerCase().trim());
      tagCheckbox.addEventListener('change', () => {
        toggleExcludeTag(tag, tagCheckbox.checked);
      });
      tagLabel.appendChild(tagCheckbox);
      tagLabel.appendChild(document.createTextNode(` ${tag}`));
      excludeOptionsList.appendChild(tagLabel);
    });
  }

  updateFilterButtonLabels();
}

function toggleIncludeTag(tag, isChecked) {
  if (isChecked) {
    if (!selectedIncludeTags.some(t => t.toLowerCase().trim() === tag.toLowerCase().trim())) {
      selectedIncludeTags.push(tag);
    }
  } else {
    selectedIncludeTags = selectedIncludeTags.filter(t => t.toLowerCase().trim() !== tag.toLowerCase().trim());
  }
  const presetSelect = document.getElementById('presetFilterSelect');
  if (presetSelect) presetSelect.value = '';
  activePresetFilterId = '';
  updateFilterButtonLabels();
  renderVideos();
}

function toggleExcludeTag(tag, isChecked) {
  if (isChecked) {
    if (!selectedExcludeTags.some(t => t.toLowerCase().trim() === tag.toLowerCase().trim())) {
      selectedExcludeTags.push(tag);
    }
  } else {
    selectedExcludeTags = selectedExcludeTags.filter(t => t.toLowerCase().trim() !== tag.toLowerCase().trim());
  }
  const presetSelect = document.getElementById('presetFilterSelect');
  if (presetSelect) presetSelect.value = '';
  activePresetFilterId = '';
  updateFilterButtonLabels();
  renderVideos();
}

function applyPresetFilter(filterId) {
  activePresetFilterId = filterId || '';
  if (!filterId) {
    selectedIncludeTags = [];
    selectedExcludeTags = [];
    updateCustomTagFilters();
    renderVideos();
    return;
  }
  const preset = presetFilters.find(p => p.id === filterId);
  if (preset) {
    selectedIncludeTags = [...(preset.includeTags || [])];
    selectedExcludeTags = [...(preset.excludeTags || [])];
    updateCustomTagFilters();
    renderVideos();
  }
}

function saveCurrentFilterAsPreset() {
  if (selectedIncludeTags.length === 0 && selectedExcludeTags.length === 0) {
    alert('Selecciona primero al menos una etiqueta para incluir o excluir antes de guardar.');
    return;
  }
  const name = prompt('Ingresa un nombre para este filtro preconfigurado:');
  if (!name || !name.trim()) return;

  const newPreset = {
    id: 'pf_' + Date.now(),
    name: name.trim(),
    includeTags: [...selectedIncludeTags],
    excludeTags: [...selectedExcludeTags]
  };

  presetFilters.push(newPreset);
  storage.set({ presetFilters }, () => {
    renderPresetFiltersConfig();
    updatePresetFilterSelect(newPreset.id);
    alert(`¡Filtro "${newPreset.name}" guardado exitosamente!`);
  });
}

function createPresetFromConfigForm() {
  const nameInput = document.getElementById('newPresetName');
  const name = nameInput ? nameInput.value.trim() : '';
  if (!name) {
    alert('Por favor, ingresa un nombre para el filtro preconfigurado.');
    return;
  }

  const includeChecked = Array.from(document.querySelectorAll('#presetFormIncludeTags input[type="checkbox"]:checked')).map(cb => cb.value);
  const excludeChecked = Array.from(document.querySelectorAll('#presetFormExcludeTags input[type="checkbox"]:checked')).map(cb => cb.value);

  if (includeChecked.length === 0 && excludeChecked.length === 0) {
    alert('Por favor, selecciona al menos una etiqueta para incluir o excluir.');
    return;
  }

  const newPreset = {
    id: 'pf_' + Date.now(),
    name: name,
    includeTags: includeChecked,
    excludeTags: excludeChecked
  };

  presetFilters.push(newPreset);
  storage.set({ presetFilters }, () => {
    if (nameInput) nameInput.value = '';
    renderPresetFiltersConfig();
    updatePresetFilterSelect(newPreset.id);
    alert(`Filtro "${newPreset.name}" creado con éxito.`);
  });
}

function deletePresetFilter(filterId) {
  const preset = presetFilters.find(p => p.id === filterId);
  if (!preset) return;
  if (!confirm(`¿Estás seguro de eliminar el filtro "${preset.name}"?`)) return;

  presetFilters = presetFilters.filter(p => p.id !== filterId);
  if (activePresetFilterId === filterId) {
    activePresetFilterId = '';
  }
  storage.set({ presetFilters }, () => {
    renderPresetFiltersConfig();
    updatePresetFilterSelect(activePresetFilterId);
    renderVideos();
  });
}

function updatePresetFilterSelect(selectedId = activePresetFilterId) {
  const selectEl = document.getElementById('presetFilterSelect');
  if (!selectEl) return;
  selectEl.innerHTML = '<option value="">Personalizado / Manual</option>';
  presetFilters.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === selectedId) opt.selected = true;
    selectEl.appendChild(opt);
  });
  activePresetFilterId = selectedId || '';
  selectEl.value = activePresetFilterId;
}

function renderPresetFiltersConfig() {
  const formInclude = document.getElementById('presetFormIncludeTags');
  const formExclude = document.getElementById('presetFormExcludeTags');

  if (formInclude) {
    formInclude.innerHTML = '';
    const noTagLabel = document.createElement('label');
    noTagLabel.innerHTML = `<input type="checkbox" value="none"> Sin etiqueta`;
    formInclude.appendChild(noTagLabel);

    customTags.forEach(tag => {
      const label = document.createElement('label');
      label.innerHTML = `<input type="checkbox" value="${tag}"> ${tag}`;
      formInclude.appendChild(label);
    });
  }

  if (formExclude) {
    formExclude.innerHTML = '';
    customTags.forEach(tag => {
      const label = document.createElement('label');
      label.innerHTML = `<input type="checkbox" value="${tag}"> ${tag}`;
      formExclude.appendChild(label);
    });
  }

  const listEl = document.getElementById('presetFiltersList');
  if (!listEl) return;

  if (presetFilters.length === 0) {
    listEl.innerHTML = '<div class="loading-placeholder" style="padding: 16px;">No tienes filtros preconfigurados aún.</div>';
    return;
  }

  listEl.innerHTML = '';
  presetFilters.forEach(p => {
    const item = document.createElement('div');
    item.className = 'preset-item';

    const info = document.createElement('div');
    info.className = 'preset-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'preset-name';
    nameEl.textContent = p.name;
    info.appendChild(nameEl);

    const tagsSummary = document.createElement('div');
    tagsSummary.className = 'preset-tags-summary';

    if (p.includeTags && p.includeTags.length > 0) {
      const incLabel = document.createElement('span');
      incLabel.style.color = '#8b949e';
      incLabel.style.fontSize = '11px';
      incLabel.textContent = 'Incluye: ';
      tagsSummary.appendChild(incLabel);

      p.includeTags.forEach(t => {
        const badge = document.createElement('span');
        badge.className = 'preset-tag-badge include';
        badge.textContent = t === 'none' ? 'Sin etiqueta' : t;
        tagsSummary.appendChild(badge);
      });
    }

    if (p.excludeTags && p.excludeTags.length > 0) {
      const excLabel = document.createElement('span');
      excLabel.style.color = '#8b949e';
      excLabel.style.fontSize = '11px';
      if (p.includeTags && p.includeTags.length > 0) excLabel.style.marginLeft = '6px';
      excLabel.textContent = 'Excluye: ';
      tagsSummary.appendChild(excLabel);

      p.excludeTags.forEach(t => {
        const badge = document.createElement('span');
        badge.className = 'preset-tag-badge exclude';
        badge.textContent = t;
        tagsSummary.appendChild(badge);
      });
    }

    info.appendChild(tagsSummary);
    item.appendChild(info);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-delete-preset';
    delBtn.textContent = 'Eliminar';
    delBtn.addEventListener('click', () => {
      deletePresetFilter(p.id);
    });
    item.appendChild(delBtn);

    listEl.appendChild(item);
  });
}

function updateFilterButtonLabels() {
  const includeLabel = document.getElementById('includeTagsLabel');
  const includeBtn = document.getElementById('includeTagsBtn');
  if (includeLabel && includeBtn) {
    if (selectedIncludeTags.length === 0) {
      includeLabel.textContent = 'Todas las etiquetas';
      includeBtn.classList.remove('active-filter');
    } else if (selectedIncludeTags.length === 1) {
      const name = selectedIncludeTags[0] === 'none' ? 'Sin etiqueta' : selectedIncludeTags[0];
      includeLabel.textContent = name;
      includeBtn.classList.add('active-filter');
    } else if (selectedIncludeTags.length === 2) {
      const names = selectedIncludeTags.map(t => t === 'none' ? 'Sin etiqueta' : t).join(', ');
      includeLabel.textContent = names;
      includeBtn.classList.add('active-filter');
    } else {
      includeLabel.textContent = `${selectedIncludeTags.length} seleccionadas`;
      includeBtn.classList.add('active-filter');
    }
  }

  const excludeLabel = document.getElementById('excludeTagsLabel');
  const excludeBtn = document.getElementById('excludeTagsBtn');
  if (excludeLabel && excludeBtn) {
    if (selectedExcludeTags.length === 0) {
      excludeLabel.textContent = 'Ninguna (no excluir)';
      excludeBtn.classList.remove('active-exclude');
    } else if (selectedExcludeTags.length === 1) {
      excludeLabel.textContent = `Excluir: ${selectedExcludeTags[0]}`;
      excludeBtn.classList.add('active-exclude');
    } else if (selectedExcludeTags.length === 2) {
      excludeLabel.textContent = `Excluir: ${selectedExcludeTags.join(', ')}`;
      excludeBtn.classList.add('active-exclude');
    } else {
      excludeLabel.textContent = `Excluir: ${selectedExcludeTags.length} etiquetas`;
      excludeBtn.classList.add('active-exclude');
    }
  }
}

let durationFetchFailed = false;

async function getVideoDuration(videoId) {
  try {
    let response = null;
    const canTryDirect =
      typeof window === 'undefined' ||
      window.location?.protocol !== 'https:' ||
      ['localhost', '127.0.0.1'].includes(window.location?.hostname || '');

    // 1. Intentar directo solo fuera de HTTPS público (ej. localhost o extensiones CORS)
    if (canTryDirect) {
      try {
        response = await fetchWithTimeout(`https://www.youtube.com/watch?v=${videoId}`, {}, 1500);
      } catch (e) {
        response = null;
      }
    }

    // 2. Consultar vía cascada de proxies CORS
    if (!response || !response.ok) {
      response = await fetchProxy(`https://www.youtube.com/watch?v=${videoId}`, { timeout: 8000 });
    }

    if (!response.ok) {
      durationFetchFailed = true;
      return null;
    }
    const html = await response.text();
    const match = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
    if (match) {
      return parseInt(match[1], 10);
    }
  } catch (e) {
    console.error('Error fetching duration for video:', videoId, e);
    durationFetchFailed = true;
  }
  return null;
}

async function resolveVideoDuration(videoId, durationCache) {
  if (durationCache && typeof durationCache[videoId] === 'number' && durationCache[videoId] > 0) {
    return durationCache[videoId];
  }
  const seconds = await getVideoDuration(videoId);
  if (typeof seconds === 'number' && seconds >= 0 && durationCache) {
    durationCache[videoId] = seconds;
  }
  return seconds;
}

function formatDuration(seconds) {
  if (!seconds) return '';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function renderFeedWarnings(failedChannels, partialChannels) {
  const warningEl = document.getElementById('feedErrorWarning');
  if (!warningEl) return;

  if (failedChannels.length === 0 && partialChannels.length === 0) {
    warningEl.style.display = 'none';
    warningEl.innerHTML = '';
    return;
  }

  const parts = [];
  if (failedChannels.length > 0) {
    parts.push(`<strong>Canales no disponibles (${failedChannels.length}):</strong> ${failedChannels.join(', ')}.`);
  }
  if (partialChannels.length > 0) {
    parts.push(`<strong>Historial extendido (>15) limitado temporalmente en (${partialChannels.length}):</strong> ${partialChannels.join(', ')}.`);
  }

  warningEl.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
      <div>⚠️ ${parts.join(' ')}</div>
      <button type="button" id="retryFeedBtn" class="feed-retry-btn">Reintentar</button>
    </div>
  `;
  warningEl.style.display = 'block';

  const retryBtn = document.getElementById('retryFeedBtn');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => loadVideos(true));
  }
}

async function fetchChannelStandardRss(channel, bustCache) {
  const cleanId = (channel.id || '').trim();
  const isStandardChannel = cleanId.startsWith('UC');
  const rssUrl = isStandardChannel
    ? `https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${cleanId.slice(2)}`
    : `https://www.youtube.com/feeds/videos.xml?channel_id=${cleanId}`;

  try {
    const { entries } = await fetchFeedEntries(rssUrl, { timeout: 15000, bustCache });
    // Para canales no-UC, descartar explícitamente Shorts del RSS general
    const filtered = isStandardChannel
      ? entries
      : entries.filter(e => !(e.link || '').includes('/shorts/'));
    return { entries: filtered, failed: false, rawCount: entries.length };
  } catch (err) {
    // UULF devuelve 404 cuando el canal tiene 0 videos estándar publicados (p. ej. solo Shorts)
    if (isStandardChannel && err?.status === 404) {
      return { entries: [], failed: false, rawCount: 0 };
    }
    return { entries: [], failed: true, rawCount: 0, error: err };
  }
}

async function fetchPlaylistHtmlWithRetry(playlistId, { timeout = 22000, bustCache = true, attempts = 2 } = {}) {
  const htmlUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`;
  let lastError = null;

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetchProxy(htmlUrl, { timeout, bustCache });
      if (res.status === 404 || res.status === 403 || res.status === 400) {
        return { entries: [], notFound: true, status: res.status };
      }
      if (res.ok) {
        const parsed = parsePlaylistHtml(await res.text(), playlistId);
        return { ...parsed, notFound: false };
      }
      lastError = new Error(`Estado HTTP ${res.status}`);
      lastError.status = res.status;
    } catch (err) {
      lastError = err;
    }
    if (attempt < attempts - 1) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  throw lastError || new Error('No se pudo obtener la página de la playlist.');
}

async function fetchChannelExtendedUulfHtml(channel) {
  const cleanId = (channel.id || '').trim();
  if (!cleanId.startsWith('UC')) return null;

  try {
    // No usar cache-buster en el HTML extendido (~2.2MB) porque los 15 más recientes ya vienen frescos vía RSS
    return await fetchPlaylistHtmlWithRetry(`UULF${cleanId.slice(2)}`, { timeout: 20000, bustCache: false, attempts: 2 });
  } catch (err) {
    return null;
  }
}

function mergeChannelCandidates(channel, rssEntries, htmlEntries, durationCache) {
  const merged = new Map();
  let lastDateMs = Date.now();

  // 1. Base RSS (los 15 videos estándar más recientes con fecha ISO exacta, título canónico y descripción)
  (rssEntries || []).forEach(rssItem => {
    const parsedMs = rssItem.date ? Date.parse(rssItem.date) : NaN;
    if (!isNaN(parsedMs)) lastDateMs = Math.min(lastDateMs, parsedMs);
    merged.set(rssItem.videoId, {
      videoId: rssItem.videoId,
      title: rssItem.title || 'Sin título',
      thumbnail: rssItem.thumbnail || `https://i.ytimg.com/vi/${rssItem.videoId}/hqdefault.jpg`,
      date: rssItem.date || new Date(lastDateMs).toISOString(),
      description: rssItem.description || '',
      durationSeconds: null
    });
  });

  // 2. Enriquecer con duraciones y ampliar ventana hasta 100 videos desde UULF HTML
  (htmlEntries || []).forEach(item => {
    if (item.isShort || item.isLiveOrUpcoming) return;
    if (typeof item.durationSeconds === 'number' && durationCache) {
      durationCache[item.videoId] = item.durationSeconds;
    }

    const existing = merged.get(item.videoId);
    if (existing) {
      if (existing.durationSeconds === null && typeof item.durationSeconds === 'number') {
        existing.durationSeconds = item.durationSeconds;
      }
      return;
    }

    const itemMs = item.date ? Date.parse(item.date) : NaN;
    if (!isNaN(itemMs)) {
      lastDateMs = Math.min(lastDateMs - 1000, itemMs);
    } else {
      lastDateMs -= 1000;
    }

    merged.set(item.videoId, {
      videoId: item.videoId,
      title: item.title || 'Sin título',
      thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`,
      date: new Date(lastDateMs).toISOString(),
      description: '',
      durationSeconds: item.durationSeconds ?? null
    });
  });

  return Array.from(merged.values()).map(item => ({
    ...item,
    channelName: channel.name,
    priority: channel.priority
  }));
}

async function selectChannelFeedVideos(candidates, {
  offsetCount,
  sliceCount,
  minDuration,
  libraryIds,
  discardedIds,
  durationCache
}) {
  const unreviewed = candidates.filter(
    item => item.videoId && !libraryIds.has(item.videoId) && !discardedIds.has(item.videoId)
  );
  const neededValid = offsetCount + sliceCount;
  const validVideos = [];

  for (const item of unreviewed) {
    let durationSeconds = item.durationSeconds;
    if (durationSeconds === null || durationSeconds === undefined) {
      durationSeconds = await resolveVideoDuration(item.videoId, durationCache);
    }

    if (durationSeconds !== null && (durationSeconds / 60) < minDuration) {
      continue;
    }

    const textToAnalyze = `${item.title} ${item.description || ''}`.toLowerCase();
    validVideos.push({
      id: item.videoId,
      title: item.title,
      thumbnail: item.thumbnail,
      channelName: item.channelName,
      priority: item.priority,
      date: item.date,
      types: classifyTextMultiple(textToAnalyze, CATEGORIES),
      level: classifyText(textToAnalyze, LEVELS) || 'basic',
      durationSeconds: durationSeconds
    });

    if (validVideos.length >= neededValid) {
      break;
    }
  }

  return validVideos.slice(offsetCount, offsetCount + sliceCount);
}

function finalizeFeedResults(collectedVideos, failedChannels, partialChannels) {
  const sorted = [...collectedVideos].sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return new Date(b.date).getTime() - new Date(a.date).getTime();
  });

  const seenIds = new Set();
  allVideos = sorted.filter(v => {
    if (seenIds.has(v.id)) return false;
    seenIds.add(v.id);
    return true;
  });

  const corsWarningEl = document.getElementById('corsWarning');
  if (corsWarningEl) {
    corsWarningEl.style.display = durationFetchFailed ? 'block' : 'none';
  }
  renderFeedWarnings(failedChannels, partialChannels);
  updateChannelFilterOptions();
  renderVideos();
}

async function loadVideos(forceRefresh = true, preloadedData = null) {
  const myToken = ++activeFeedLoadToken;
  durationFetchFailed = false;
  selectedFeedIds.clear();
  lastCheckedFeedId = null;
  const videoListEl = document.getElementById('videoList');
  videoListEl.innerHTML = '<div class="loading-placeholder">Cargando videos de YouTube...</div>';
  renderFeedWarnings([], []);
  updateFeedBatchBar();
  updateScrollSentinel();

  const data = preloadedData || await new Promise((resolve) => {
    storage.get(['channels', 'minDuration', 'sliceCount', 'offsetCount', 'discarded', 'library'], resolve);
  });
  if (myToken !== activeFeedLoadToken) return;

  const rawLibrary = data.library || [];
  const uniqueIds = new Set();
  const cleanLibrary = [];
  rawLibrary.forEach(item => {
    if (item && item.id && !uniqueIds.has(item.id)) {
      uniqueIds.add(item.id);
      if (!item.category) {
        item.category = (Array.isArray(item.types) && item.types.length > 0) ? item.types[0] : (item.type || 'unknown');
      }
      item.channelName = (item.channelName || 'Manual').trim();
      if (item.customTags === undefined) {
        item.customTags = (item.customTag && typeof item.customTag === 'string') ? [item.customTag] : [];
      } else if (!Array.isArray(item.customTags)) {
        item.customTags = [];
      }
      cleanLibrary.push(item);
    }
  });
  library = cleanLibrary;

  discarded = data.discarded || [];
  const minDuration = data.minDuration !== undefined ? data.minDuration : 10;
  const sliceCount = Math.max(1, data.sliceCount !== undefined ? data.sliceCount : 5);
  const offsetCount = Math.max(0, data.offsetCount !== undefined ? data.offsetCount : 0);
  channels = data.channels || [];
  updateChannelFilterOptions();

  if (channels.length === 0) {
    allVideos = [];
    updateChannelFilterOptions();
    renderVideos();
    return;
  }

  const libraryIds = new Set(library.map(v => v.id));
  const discardedIds = new Set(discarded);
  const durationCache = loadDurationCache();
  const neededWindow = offsetCount + sliceCount;
  const bustCache = Boolean(forceRefresh);

  // Fase 1: Obtener RSS UULF (videos estándar sin Shorts ni directos) en pool controlado
  let rssDone = 0;
  const channelStates = await runWithConcurrency(channels, 3, async (channel) => {
    const rssResult = await fetchChannelStandardRss(channel, bustCache);
    rssDone++;
    if (myToken === activeFeedLoadToken) {
      videoListEl.innerHTML = `<div class="loading-placeholder">Cargando videos recientes (${rssDone}/${channels.length} canales)...</div>`;
    }
    return { channel, rssResult, htmlEntries: null, htmlFailed: false };
  });

  if (myToken !== activeFeedLoadToken) return;

  // Fase 2: Extender hasta 100 videos vía UULF HTML para canales que lo requieran (p. ej. sliceCount > 15 o pocos disponibles en los primeros 15)
  const statesNeedingExtended = channelStates.filter(state => {
    if (!state.channel.id?.trim().startsWith('UC')) return false;
    const availableRssCount = state.rssResult.entries.filter(
      e => !libraryIds.has(e.videoId) && !discardedIds.has(e.videoId)
    ).length;
    if (state.rssResult.failed) return true;
    return state.rssResult.rawCount >= 15 && availableRssCount < neededWindow;
  });

  if (statesNeedingExtended.length > 0) {
    let extDone = 0;
    videoListEl.innerHTML = `<div class="loading-placeholder">Ampliando historial y duraciones (0/${statesNeedingExtended.length} canales)...</div>`;
    await runWithConcurrency(statesNeedingExtended, 2, async (state) => {
      if (myToken !== activeFeedLoadToken) return;
      const htmlResult = await fetchChannelExtendedUulfHtml(state.channel);
      extDone++;
      if (myToken === activeFeedLoadToken) {
        videoListEl.innerHTML = `<div class="loading-placeholder">Ampliando historial y duraciones (${extDone}/${statesNeedingExtended.length} canales)...</div>`;
      }
      if (htmlResult && !htmlResult.notFound) {
        state.htmlEntries = htmlResult.entries || [];
      } else if (!htmlResult) {
        state.htmlFailed = true;
      }
    });
  }

  if (myToken !== activeFeedLoadToken) return;

  // Fase 3: Consolidar, resolver duraciones faltantes (con pool acotado), filtrar antes del corte y aplicar sliceCount
  const failedChannels = [];
  const partialChannels = [];

  const perChannelVideos = await runWithConcurrency(channelStates, 3, async (state) => {
    const hasRss = !state.rssResult.failed;
    const hasHtml = Array.isArray(state.htmlEntries);

    if (!hasRss && !hasHtml) {
      failedChannels.push(state.channel.name);
      return [];
    }
    if (state.htmlFailed && neededWindow > 15) {
      partialChannels.push(state.channel.name);
    }

    const candidates = mergeChannelCandidates(
      state.channel,
      state.rssResult.entries,
      state.htmlEntries,
      durationCache
    );

    return selectChannelFeedVideos(candidates, {
      offsetCount,
      sliceCount,
      minDuration,
      libraryIds,
      discardedIds,
      durationCache
    });
  });

  if (myToken !== activeFeedLoadToken) return;

  saveDurationCache(durationCache);
  const collectedVideos = perChannelVideos.flat();
  finalizeFeedResults(collectedVideos, failedChannels, partialChannels);
}

function classifyText(text, dictionary) {
  for (const [category, keywords] of Object.entries(dictionary)) {
    if (keywords.some(kw => text.includes(kw))) {
      return category;
    }
  }
  return 'unknown';
}

function classifyTextMultiple(text, dictionary) {
  const matched = [];
  for (const [category, keywords] of Object.entries(dictionary)) {
    if (keywords.some(kw => text.includes(kw))) {
      matched.push(category);
    }
  }
  return matched.length > 0 ? matched : ['unknown'];
}

function buildLibraryVideoFromFeed(video) {
  const defaultCategory = video.types && video.types.length > 0 ? video.types[0] : 'unknown';
  return {
    id: video.id,
    title: video.title,
    thumbnail: video.thumbnail,
    channelName: video.channelName,
    priority: video.priority,
    date: video.date,
    level: video.level,
    durationSeconds: video.durationSeconds,
    types: video.types,
    category: defaultCategory,
    favorite: false,
    customTags: []
  };
}

function getCurrentFilterCriteria() {
  return {
    typeFilter: (document.getElementById('typeFilter')?.value || 'all').trim(),
    levelFilter: (document.getElementById('levelFilter')?.value || 'all').trim(),
    channelFilter: (document.getElementById('channelFilter')?.value || 'all').trim()
  };
}

function matchesFeedFilters(v, criteria = getCurrentFilterCriteria()) {
  const matchType = criteria.typeFilter === 'all' || (Array.isArray(v.types) && v.types.some(t => (t || '').toLowerCase().trim() === criteria.typeFilter.toLowerCase()));
  const matchLevel = criteria.levelFilter === 'all' || (v.level || '').toLowerCase().trim() === criteria.levelFilter.toLowerCase();
  const matchChannel = criteria.channelFilter === 'all' || (v.channelName || '').toLowerCase().trim() === criteria.channelFilter.toLowerCase();
  return matchType && matchLevel && matchChannel;
}

function matchesLibraryFilters(v, criteria = getCurrentFilterCriteria()) {
  const videoCategory = v.category || (Array.isArray(v.types) && v.types.length > 0 ? v.types[0] : 'unknown');
  const matchType = criteria.typeFilter === 'all' || (videoCategory || '').toLowerCase().trim() === criteria.typeFilter.toLowerCase();
  const matchLevel = criteria.levelFilter === 'all' || (v.level || '').toLowerCase().trim() === criteria.levelFilter.toLowerCase();
  const matchChannel = criteria.channelFilter === 'all' || (v.channelName || '').toLowerCase().trim() === criteria.channelFilter.toLowerCase();

  const videoTags = Array.isArray(v.customTags) ? v.customTags : (v.customTag ? [v.customTag] : []);
  const videoTagsLower = videoTags.map(t => (t || '').toString().toLowerCase().trim());

  let matchIncludeTag = false;
  if (selectedIncludeTags.length === 0) {
    matchIncludeTag = true;
  } else {
    const matchNoTag = selectedIncludeTags.includes('none') && videoTags.length === 0;
    const matchSpecificTag = selectedIncludeTags.some(t => t !== 'none' && videoTagsLower.includes(t.toLowerCase().trim()));
    matchIncludeTag = matchNoTag || matchSpecificTag;
  }

  let matchExcludeTag = true;
  if (selectedExcludeTags.length > 0) {
    const excludeNoTag = selectedExcludeTags.includes('none') && videoTags.length === 0;
    const excludeSpecificTag = selectedExcludeTags.some(t => t !== 'none' && videoTagsLower.includes(t.toLowerCase().trim()));
    if (excludeNoTag || excludeSpecificTag) {
      matchExcludeTag = false;
    }
  }

  return matchType && matchLevel && matchChannel && matchIncludeTag && matchExcludeTag;
}

function findRenderedCard(videoId) {
  const videoListEl = document.getElementById('videoList');
  if (!videoListEl) return null;
  return Array.from(videoListEl.children).find(
    el => el.classList && el.classList.contains('video-item') && el.getAttribute('data-id') === videoId
  ) || null;
}

function removeCardsFromDomAndList(idsSet) {
  if (!idsSet || idsSet.size === 0) return;
  const videoListEl = document.getElementById('videoList');
  currentRenderItems = currentRenderItems.filter(item => !idsSet.has(item.id));

  if (videoListEl) {
    Array.from(videoListEl.children).forEach(el => {
      if (el.classList && el.classList.contains('video-item') && idsSet.has(el.getAttribute('data-id'))) {
        el.remove();
      }
    });
    renderedCount = Array.from(videoListEl.children).filter(
      el => el.classList && el.classList.contains('video-item')
    ).length;

    if (currentRenderItems.length === 0) {
      videoListEl.innerHTML = activeTab === 'feed'
        ? '<div class="loading-placeholder">No se encontraron videos con esos filtros en tu feed.</div>'
        : '<div class="loading-placeholder">Tu biblioteca está vacía o no hay videos que coincidan con los filtros.</div>';
    } else if (renderedCount < RENDER_PAGE_SIZE && renderedCount < currentRenderItems.length) {
      renderNextVideoBatch();
    }
  }

  updateScrollSentinel();
  updateFeedBatchBar();
}

function updateFeedBatchBar() {
  const batchBar = document.getElementById('feedBatchBar');
  if (!batchBar) return;

  if (activeTab !== 'feed' || currentRenderItems.length === 0) {
    batchBar.style.display = 'none';
    return;
  }

  const availableIds = new Set(allVideos.map(v => v.id));
  for (const id of Array.from(selectedFeedIds)) {
    if (!availableIds.has(id)) selectedFeedIds.delete(id);
  }

  batchBar.style.display = 'flex';
  const count = selectedFeedIds.size;
  const countLabel = document.getElementById('feedSelectedCount');
  const clearBtn = document.getElementById('clearFeedSelectionBtn');
  const saveBtn = document.getElementById('batchSaveFeedBtn');
  const discardBtn = document.getElementById('batchDiscardFeedBtn');

  if (countLabel) countLabel.textContent = `${count} seleccionados`;
  if (clearBtn) clearBtn.disabled = count === 0;
  if (saveBtn) {
    saveBtn.disabled = count === 0;
    saveBtn.textContent = `Guardar seleccionados (${count})`;
  }
  if (discardBtn) {
    discardBtn.disabled = count === 0;
    discardBtn.textContent = `Ocultar seleccionados (${count})`;
  }
}

function setCardSelectionVisual(videoId, isSelected) {
  const card = findRenderedCard(videoId);
  if (!card) return;
  card.classList.toggle('is-selected', isSelected);
  const cb = card.querySelector('.feed-select-checkbox');
  if (cb) cb.checked = isSelected;
}

function handleFeedCheckboxClick(checkboxEl, shiftKey) {
  const videoId = checkboxEl.getAttribute('data-id');
  const isChecked = checkboxEl.checked;
  const renderedItems = currentRenderItems.slice(0, renderedCount);

  if (shiftKey && lastCheckedFeedId && lastCheckedFeedId !== videoId) {
    const startIdx = renderedItems.findIndex(v => v.id === lastCheckedFeedId);
    const endIdx = renderedItems.findIndex(v => v.id === videoId);
    if (startIdx !== -1 && endIdx !== -1) {
      const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
      for (let i = from; i <= to; i++) {
        const id = renderedItems[i].id;
        if (isChecked) selectedFeedIds.add(id);
        else selectedFeedIds.delete(id);
        setCardSelectionVisual(id, isChecked);
      }
      lastCheckedFeedId = videoId;
      updateFeedBatchBar();
      return;
    }
  }

  if (isChecked) selectedFeedIds.add(videoId);
  else selectedFeedIds.delete(videoId);
  setCardSelectionVisual(videoId, isChecked);
  lastCheckedFeedId = videoId;
  updateFeedBatchBar();
}

function selectAllVisibleFeedVideos() {
  if (activeTab !== 'feed') return;
  const visibleSlice = currentRenderItems.slice(0, renderedCount);
  visibleSlice.forEach(v => {
    selectedFeedIds.add(v.id);
    setCardSelectionVisual(v.id, true);
  });
  updateFeedBatchBar();
}

function clearFeedSelection() {
  selectedFeedIds.clear();
  lastCheckedFeedId = null;
  const videoListEl = document.getElementById('videoList');
  if (videoListEl) {
    videoListEl.querySelectorAll('.video-item.is-selected').forEach(el => el.classList.remove('is-selected'));
    videoListEl.querySelectorAll('.feed-select-checkbox:checked').forEach(cb => { cb.checked = false; });
  }
  updateFeedBatchBar();
}

async function saveSelectedFeedVideos() {
  if (selectedFeedIds.size === 0) return;

  const saveBtn = document.getElementById('batchSaveFeedBtn');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';
  }

  const existingIds = new Set(library.map(v => v.id));
  const idsToSave = Array.from(selectedFeedIds);
  const newLibItems = [];

  idsToSave.forEach(id => {
    if (existingIds.has(id)) return;
    const feedVideo = allVideos.find(v => v.id === id);
    if (feedVideo) {
      existingIds.add(id);
      newLibItems.push(buildLibraryVideoFromFeed(feedVideo));
    }
  });

  if (newLibItems.length > 0) {
    const updatedLibrary = [...library, ...newLibItems];
    const saveResult = await storage.set({ library: updatedLibrary });
    if (!saveResult?.ok) {
      alert('No se pudieron guardar los videos seleccionados. Revisa tu conexión e inténtalo de nuevo.');
      updateFeedBatchBar();
      return;
    }
    library = updatedLibrary;
  }

  const processedSet = new Set(idsToSave);
  allVideos = allVideos.filter(v => !processedSet.has(v.id));
  processedSet.forEach(id => selectedFeedIds.delete(id));
  lastCheckedFeedId = null;

  updateChannelFilterOptions();
  updateMissingDurationsSummary();
  removeCardsFromDomAndList(processedSet);
}

async function discardSelectedFeedVideos() {
  if (selectedFeedIds.size === 0) return;

  const discardBtn = document.getElementById('batchDiscardFeedBtn');
  if (discardBtn) {
    discardBtn.disabled = true;
    discardBtn.textContent = 'Ocultando...';
  }

  const discardedSet = new Set(discarded);
  const idsToDiscard = Array.from(selectedFeedIds);
  const updatedDiscarded = [...discarded];

  idsToDiscard.forEach(id => {
    if (!discardedSet.has(id)) {
      discardedSet.add(id);
      updatedDiscarded.push(id);
    }
  });

  const saveResult = await storage.set({ discarded: updatedDiscarded });
  if (!saveResult?.ok) {
    alert('No se pudieron ocultar los videos seleccionados. Revisa tu conexión e inténtalo de nuevo.');
    updateFeedBatchBar();
    return;
  }

  discarded = updatedDiscarded;
  const processedSet = new Set(idsToDiscard);
  allVideos = allVideos.filter(v => !processedSet.has(v.id));
  processedSet.forEach(id => selectedFeedIds.delete(id));
  lastCheckedFeedId = null;

  removeCardsFromDomAndList(processedSet);
}

async function saveToLibrary(videoId) {
  if (library.some(v => v.id === videoId)) {
    allVideos = allVideos.filter(v => v.id !== videoId);
    selectedFeedIds.delete(videoId);
    removeCardsFromDomAndList(new Set([videoId]));
    return;
  }
  const video = allVideos.find(v => v.id === videoId);
  if (!video) return;

  const libVideo = buildLibraryVideoFromFeed(video);
  const updatedLibrary = [...library, libVideo];
  const saveResult = await storage.set({ library: updatedLibrary });
  if (!saveResult?.ok) {
    alert('No se pudo guardar el video. Revisa tu conexión e inténtalo de nuevo.');
    return;
  }

  library = updatedLibrary;
  allVideos = allVideos.filter(v => v.id !== videoId);
  selectedFeedIds.delete(videoId);
  updateChannelFilterOptions();
  updateMissingDurationsSummary();
  removeCardsFromDomAndList(new Set([videoId]));
}

async function removeFromLibrary(videoId) {
  const updatedLibrary = library.filter(v => v.id !== videoId);
  const saveResult = await storage.set({ library: updatedLibrary });
  if (!saveResult?.ok) {
    alert('No se pudo eliminar el video de la biblioteca. Revisa tu conexión e inténtalo de nuevo.');
    return;
  }
  library = updatedLibrary;
  updateChannelFilterOptions();
  updateMissingDurationsSummary();
  removeCardsFromDomAndList(new Set([videoId]));
}

async function discardVideo(videoId) {
  const updatedDiscarded = discarded.includes(videoId) ? discarded : [...discarded, videoId];
  const saveResult = await storage.set({ discarded: updatedDiscarded });
  if (!saveResult?.ok) {
    alert('No se pudo ocultar el video. Revisa tu conexión e inténtalo de nuevo.');
    return;
  }
  discarded = updatedDiscarded;
  allVideos = allVideos.filter(v => v.id !== videoId);
  selectedFeedIds.delete(videoId);
  removeCardsFromDomAndList(new Set([videoId]));
}

function toggleLibraryVideoFavorite(videoId) {
  const video = library.find(v => v.id === videoId);
  if (!video) return;

  video.favorite = !video.favorite;
  storage.set({ library });

  const card = findRenderedCard(videoId);
  if (card) {
    const favBtn = card.querySelector('.btn-favorite');
    if (favBtn) {
      favBtn.classList.toggle('active', video.favorite);
      favBtn.textContent = video.favorite ? '★' : '☆';
    }
  }
}

function updateLibraryVideoCategory(videoId, newCategory) {
  const video = library.find(v => v.id === videoId);
  if (!video) return;

  video.category = newCategory;
  video.types = [newCategory];
  storage.set({ library });

  if (activeTab === 'library' && !matchesLibraryFilters(video)) {
    removeCardsFromDomAndList(new Set([videoId]));
  }
}

function updateLibraryVideoLevel(videoId, newLevel) {
  const video = library.find(v => v.id === videoId);
  if (!video) return;

  video.level = newLevel;
  storage.set({ library });

  if (activeTab === 'library' && !matchesLibraryFilters(video)) {
    removeCardsFromDomAndList(new Set([videoId]));
  }
}

function updateLibraryVideoChannel(videoId, newChannelName) {
  const video = library.find(v => v.id === videoId);
  if (!video) return;

  video.channelName = (newChannelName || 'Manual').trim();
  storage.set({ library }, () => {
    updateChannelFilterOptions();
  });

  if (activeTab === 'library' && !matchesLibraryFilters(video)) {
    removeCardsFromDomAndList(new Set([videoId]));
  }
}

function buildLibraryTagsHtml(video) {
  const videoTags = Array.isArray(video.customTags) ? video.customTags : (video.customTag ? [video.customTag] : []);
  const tagPillsHtml = videoTags.map(t => (
    `<span class="badge video-tag-pill">${t} <span class="video-tag-remove" data-id="${video.id}" data-tag="${t}" title="Quitar etiqueta">&times;</span></span>`
  )).join('');

  const availableTagsToAdd = customTags.filter(t => !videoTags.includes(t));
  const addTagSelectHtml = availableTagsToAdd.length > 0 ? `
    <select class="library-add-tag-select badge" data-id="${video.id}" title="Añadir etiqueta">
      <option value="" disabled selected>+ Etiqueta</option>
      ${availableTagsToAdd.map(t => `<option value="${t}">${t}</option>`).join('')}
    </select>
  ` : '';

  return `${tagPillsHtml}${addTagSelectHtml}`;
}

function refreshLibraryCardTags(video) {
  const card = findRenderedCard(video.id);
  if (!card) return;
  const tagsSlot = card.querySelector('.library-tags-slot');
  if (tagsSlot) {
    tagsSlot.innerHTML = buildLibraryTagsHtml(video);
  }
}

function addTagToLibraryVideo(videoId, tag) {
  const video = library.find(v => v.id === videoId);
  if (!video || !tag) return;

  if (!Array.isArray(video.customTags)) {
    video.customTags = video.customTag ? [video.customTag] : [];
  }
  if (!video.customTags.includes(tag)) {
    video.customTags.push(tag);
    storage.set({ library });

    if (activeTab === 'library' && !matchesLibraryFilters(video)) {
      removeCardsFromDomAndList(new Set([videoId]));
    } else {
      refreshLibraryCardTags(video);
    }
  }
}

function removeTagFromLibraryVideo(videoId, tag) {
  const video = library.find(v => v.id === videoId);
  if (!video) return;

  if (!Array.isArray(video.customTags)) {
    video.customTags = video.customTag ? [video.customTag] : [];
  }
  video.customTags = video.customTags.filter(t => t !== tag);
  storage.set({ library });

  if (activeTab === 'library' && !matchesLibraryFilters(video)) {
    removeCardsFromDomAndList(new Set([videoId]));
  } else {
    refreshLibraryCardTags(video);
  }
}

function createFeedCardElement(v) {
  const card = document.createElement('div');
  const isSelected = selectedFeedIds.has(v.id);
  card.className = isSelected ? 'video-item is-selected' : 'video-item';
  card.setAttribute('data-id', v.id);

  const categoryBadges = (v.types || ['unknown']).map(t => {
    const name = CATEGORY_NAMES[t] || 'Otros';
    return `<span class="badge">${name.toUpperCase()}</span>`;
  }).join(' ');

  const durationBadge = v.durationSeconds ? `<span class="badge duration">${formatDuration(v.durationSeconds)}</span>` : '';

  card.innerHTML = `
    <label class="video-select-label" title="Seleccionar video para acción en lote">
      <input type="checkbox" class="feed-select-checkbox" data-id="${v.id}" ${isSelected ? 'checked' : ''}>
    </label>
    <img src="${v.thumbnail}" class="thumbnail" alt="thumbnail" loading="lazy" decoding="async">
    <div class="video-info">
      <div class="video-title">${v.title}</div>
      <div class="badges">
        <span class="badge priority">Prio: ${v.priority}</span>
        <span class="badge">${v.channelName}</span>
        ${categoryBadges}
        <span class="badge">${(v.level || 'basic').toUpperCase()}</span>
        ${durationBadge}
      </div>
    </div>
    <div class="video-actions">
      <button class="btn-discard" data-id="${v.id}">Ocultar</button>
      <button class="btn-save" data-id="${v.id}">Guardar</button>
    </div>
  `;
  return card;
}

function createLibraryCardElement(v) {
  const card = document.createElement('div');
  card.className = 'video-item';
  card.setAttribute('data-id', v.id);

  const durationBadge = v.durationSeconds ? `<span class="badge duration">${formatDuration(v.durationSeconds)}</span>` : '';

  const selectOptions = Object.entries(CATEGORY_NAMES).map(([key, label]) => (
    `<option value="${key}" ${v.category === key ? 'selected' : ''}>${label}</option>`
  )).join('');

  const levelOptions = Object.keys(LEVELS).map((key) => (
    `<option value="${key}" ${v.level === key ? 'selected' : ''}>${key.toUpperCase()}</option>`
  )).join('');

  const cardChannelMap = new Map();
  (channels || []).forEach(ch => {
    if (ch && ch.name && ch.name.trim()) {
      const trimmed = ch.name.trim();
      cardChannelMap.set(trimmed.toLowerCase(), trimmed);
    }
  });
  cardChannelMap.set('manual', 'Manual');
  if (v.channelName && v.channelName.trim()) {
    const currentTrimmed = v.channelName.trim();
    if (!cardChannelMap.has(currentTrimmed.toLowerCase())) {
      cardChannelMap.set(currentTrimmed.toLowerCase(), currentTrimmed);
    }
  }

  const videoChannelLower = (v.channelName || 'Manual').trim().toLowerCase();
  const channelOptions = Array.from(cardChannelMap.values()).map(chName => {
    const isSelected = chName.toLowerCase() === videoChannelLower;
    return `<option value="${chName}" ${isSelected ? 'selected' : ''}>${chName}</option>`;
  }).join('');

  card.innerHTML = `
    <img src="${v.thumbnail}" class="thumbnail" alt="thumbnail" loading="lazy" decoding="async">
    <div class="video-info">
      <div class="video-title">${v.title}</div>
      <div class="badges">
        <span class="badge priority">Prio: ${v.priority}</span>
        <select class="library-channel-select badge" data-id="${v.id}">
          ${channelOptions}
        </select>
        <select class="library-level-select badge" data-id="${v.id}">
          ${levelOptions}
        </select>
        <span class="library-tags-slot" style="display: contents;">${buildLibraryTagsHtml(v)}</span>
        ${durationBadge}
      </div>
    </div>
    <div class="video-actions">
      <button class="btn-favorite ${v.favorite ? 'active' : ''}" data-id="${v.id}">${v.favorite ? '★' : '☆'}</button>
      <select class="library-select" data-id="${v.id}">
        ${selectOptions}
      </select>
      <button class="btn-danger btn-remove" data-id="${v.id}">Eliminar</button>
    </div>
  `;
  return card;
}

function updateScrollSentinel() {
  const sentinelEl = document.getElementById('scrollSentinel');
  const loadMoreBtn = document.getElementById('loadMoreBtn');
  if (!sentinelEl) return;

  const remaining = Math.max(0, currentRenderItems.length - renderedCount);
  if (remaining > 0) {
    sentinelEl.style.display = 'flex';
    if (loadMoreBtn) {
      loadMoreBtn.textContent = `Cargar más videos (${remaining} restantes)`;
    }
  } else {
    sentinelEl.style.display = 'none';
  }
}

function renderNextVideoBatch() {
  const videoListEl = document.getElementById('videoList');
  if (!videoListEl || renderedCount >= currentRenderItems.length) {
    updateScrollSentinel();
    return;
  }

  const nextSlice = currentRenderItems.slice(renderedCount, renderedCount + RENDER_PAGE_SIZE);
  const fragment = document.createDocumentFragment();
  const builder = activeTab === 'feed' ? createFeedCardElement : createLibraryCardElement;

  nextSlice.forEach(v => {
    fragment.appendChild(builder(v));
  });

  videoListEl.appendChild(fragment);
  renderedCount += nextSlice.length;
  updateScrollSentinel();
  updateFeedBatchBar();
}

function setupScrollObserver() {
  const sentinelEl = document.getElementById('scrollSentinel');
  if (!sentinelEl || typeof IntersectionObserver === 'undefined') return;
  if (scrollObserver) scrollObserver.disconnect();

  scrollObserver = new IntersectionObserver((entries) => {
    if (entries.some(entry => entry.isIntersecting)) {
      renderNextVideoBatch();
    }
  }, { rootMargin: '350px' });

  scrollObserver.observe(sentinelEl);
}

function normalizeDurationSeconds(video) {
  const seconds = Number(video?.durationSeconds);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function normalizeDateMs(video) {
  const ts = video?.date ? new Date(video.date).getTime() : NaN;
  return Number.isFinite(ts) ? ts : 0;
}

function normalizePriority(video) {
  const prio = Number(video?.priority);
  return Number.isFinite(prio) ? prio : 999;
}

function compareFavorite(a, b) {
  const favA = Boolean(a?.favorite);
  const favB = Boolean(b?.favorite);
  if (favA === favB) return 0;
  return favA ? -1 : 1;
}

function compareTitleAsc(a, b) {
  return String(a?.title || '').localeCompare(String(b?.title || ''), undefined, { sensitivity: 'base' });
}

function compareDates(a, b, direction = 'desc') {
  const da = normalizeDateMs(a);
  const db = normalizeDateMs(b);
  if (da === db) return 0;
  // Missing or invalid dates always sort last regardless of direction
  if (da === 0) return 1;
  if (db === 0) return -1;
  return direction === 'asc' ? da - db : db - da;
}

function compareDuration(a, b, direction = 'asc') {
  const da = normalizeDurationSeconds(a);
  const db = normalizeDurationSeconds(b);
  if (da === db) return 0;
  // Videos without a registered duration always sort last in both directions
  if (da === null) return 1;
  if (db === null) return -1;
  return direction === 'asc' ? da - db : db - da;
}

function compareLevel(a, b, direction = 'asc') {
  const ra = LEVEL_SORT_ORDER[String(a?.level || '').toLowerCase().trim()] ?? 99;
  const rb = LEVEL_SORT_ORDER[String(b?.level || '').toLowerCase().trim()] ?? 99;
  if (ra === rb) return 0;
  if (ra === 99) return 1;
  if (rb === 99) return -1;
  return direction === 'asc' ? ra - rb : rb - ra;
}

function compareWithPipeline(a, b, pipeline) {
  for (const comparator of pipeline) {
    const diff = comparator(a, b);
    if (diff !== 0) return diff;
  }
  return 0;
}

const LIBRARY_SORT_PIPELINES = {
  default: [
    compareFavorite,
    (a, b) => normalizePriority(a) - normalizePriority(b),
    (a, b) => compareDates(a, b, 'desc'),
    compareTitleAsc
  ],
  duration_asc: [
    (a, b) => compareDuration(a, b, 'asc'),
    compareFavorite,
    (a, b) => compareDates(a, b, 'desc'),
    compareTitleAsc
  ],
  duration_desc: [
    (a, b) => compareDuration(a, b, 'desc'),
    compareFavorite,
    (a, b) => compareDates(a, b, 'desc'),
    compareTitleAsc
  ],
  date_desc: [
    (a, b) => compareDates(a, b, 'desc'),
    (a, b) => normalizePriority(a) - normalizePriority(b),
    compareTitleAsc
  ],
  date_asc: [
    (a, b) => compareDates(a, b, 'asc'),
    (a, b) => normalizePriority(a) - normalizePriority(b),
    compareTitleAsc
  ],
  level_asc: [
    (a, b) => compareLevel(a, b, 'asc'),
    (a, b) => compareDuration(a, b, 'asc'),
    (a, b) => compareDates(a, b, 'desc'),
    compareTitleAsc
  ],
  level_desc: [
    (a, b) => compareLevel(a, b, 'desc'),
    (a, b) => compareDuration(a, b, 'desc'),
    (a, b) => compareDates(a, b, 'desc'),
    compareTitleAsc
  ],
  channel_asc: [
    (a, b) => String(a?.channelName || 'Manual').trim().localeCompare(
      String(b?.channelName || 'Manual').trim(),
      undefined,
      { sensitivity: 'base' }
    ),
    (a, b) => compareDates(a, b, 'desc'),
    compareTitleAsc
  ],
  title_asc: [
    compareTitleAsc,
    (a, b) => compareDates(a, b, 'desc')
  ]
};

function isValidLibrarySort(sortKey) {
  return Boolean(sortKey) && Object.prototype.hasOwnProperty.call(LIBRARY_SORT_PIPELINES, sortKey);
}

function loadSavedLibrarySort() {
  try {
    const saved = localStorage.getItem(LIBRARY_SORT_STORAGE_KEY);
    return isValidLibrarySort(saved) ? saved : 'default';
  } catch (e) {
    return 'default';
  }
}

function setLibrarySort(sortKey, shouldRender = false) {
  librarySort = isValidLibrarySort(sortKey) ? sortKey : 'default';
  const selectEl = document.getElementById('librarySortSelect');
  if (selectEl) selectEl.value = librarySort;
  try {
    localStorage.setItem(LIBRARY_SORT_STORAGE_KEY, librarySort);
  } catch (e) {
    // Ignorar errores de almacenamiento privado
  }
  if (shouldRender && activeTab === 'library') {
    renderVideos();
  }
}

function getCurrentLibrarySort() {
  const selectEl = document.getElementById('librarySortSelect');
  const selectVal = selectEl?.value;
  if (isValidLibrarySort(selectVal)) {
    librarySort = selectVal;
    return selectVal;
  }
  return isValidLibrarySort(librarySort) ? librarySort : 'default';
}

function sortLibraryVideos(items, sortKey = getCurrentLibrarySort()) {
  const pipeline = LIBRARY_SORT_PIPELINES[sortKey] || LIBRARY_SORT_PIPELINES.default;
  return [...(items || [])].sort((a, b) => compareWithPipeline(a, b, pipeline));
}

function renderVideos() {
  const criteria = getCurrentFilterCriteria();

  const librarySortContainer = document.getElementById('librarySortContainer');
  const presetFilterContainer = document.getElementById('presetFilterContainer');
  const customTagFilterContainer = document.getElementById('customTagFilterContainer');
  const excludeTagFilterContainer = document.getElementById('excludeTagFilterContainer');

  const videoListEl = document.getElementById('videoList');
  if (librarySortContainer) librarySortContainer.style.display = activeTab === 'library' ? 'flex' : 'none';
  const showTagFilters = (activeTab === 'library' && (customTags.length > 0 || presetFilters.length > 0));
  if (presetFilterContainer) presetFilterContainer.style.display = showTagFilters ? 'flex' : 'none';
  if (customTagFilterContainer) customTagFilterContainer.style.display = showTagFilters ? 'flex' : 'none';
  if (excludeTagFilterContainer) excludeTagFilterContainer.style.display = showTagFilters ? 'flex' : 'none';

  videoListEl.innerHTML = '';
  renderedCount = 0;

  if (activeTab === 'feed') {
    currentRenderItems = allVideos.filter(v => matchesFeedFilters(v, criteria));
    if (currentRenderItems.length === 0) {
      videoListEl.innerHTML = '<div class="loading-placeholder">No se encontraron videos con esos filtros en tu feed.</div>';
      updateScrollSentinel();
      updateFeedBatchBar();
      return;
    }
  } else {
    const filteredLibrary = library.filter(v => matchesLibraryFilters(v, criteria));
    currentRenderItems = sortLibraryVideos(filteredLibrary, getCurrentLibrarySort());

    if (currentRenderItems.length === 0) {
      videoListEl.innerHTML = '<div class="loading-placeholder">Tu biblioteca está vacía o no hay videos que coincidan con los filtros.</div>';
      updateScrollSentinel();
      updateFeedBatchBar();
      return;
    }
  }

  renderNextVideoBatch();
}

function extractPlaylistId(url) {
  if (!url) return null;
  const trimmed = url.trim();
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    if (normalized.includes('youtube.com') || normalized.includes('youtu.be')) {
      const parsed = new URL(normalized);
      const listParam = parsed.searchParams.get('list');
      if (listParam) return listParam.trim();
    }
  } catch (e) {
    // Fallback a regex si no es URL completa
  }
  const match = trimmed.match(/[?&#]list=([^#&?\s]+)/i);
  if (match && match[1]) return match[1].trim();
  if (/^(PL|UU|FL|OLAK5uy_|RD|LL|WL)[a-zA-Z0-9_-]*$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function extractVideoId(url) {
  if (!url) return null;
  const trimmed = url.trim();
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    if (normalized.includes('youtube.com') || normalized.includes('youtu.be')) {
      const parsed = new URL(normalized);
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      if (parsed.hostname.includes('youtu.be')) {
        const candidate = parsed.pathname.split('/').filter(Boolean)[0];
        if (candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) return candidate;
      }
      const pathMatch = parsed.pathname.match(/\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (pathMatch) return pathMatch[1];
    }
  } catch (e) {
    // Fallback a regex si no es URL completa
  }
  const regExp = /(?:youtu\.be\/|\/v\/|\/u\/\w\/|\/embed\/|\/shorts\/|\/live\/|[?&]v=)([a-zA-Z0-9_-]{11})/;
  const match = trimmed.match(regExp);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  return null;
}

function isUnsupportedSystemPlaylist(playlistId) {
  if (!playlistId) return false;
  const upper = playlistId.toUpperCase();
  return upper === 'WL' || upper === 'LL' || upper === 'LM' || upper.startsWith('RD');
}

function buildLibraryVideo({
  id,
  title,
  thumbnail,
  channelName = 'Manual',
  priority = 99,
  date = new Date().toISOString(),
  durationSeconds = null,
  description = ''
}) {
  const safeTitle = (title || '').trim() || `Video Guardado (${id})`;
  const textToAnalyze = `${safeTitle} ${description || ''}`.toLowerCase();
  const detectedTypes = classifyTextMultiple(textToAnalyze, CATEGORIES);
  const detectedLevel = classifyText(textToAnalyze, LEVELS);

  return {
    id,
    title: safeTitle,
    thumbnail: thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    channelName: (channelName || 'Manual').trim(),
    priority,
    date,
    level: detectedLevel && detectedLevel !== 'unknown' ? detectedLevel : 'basic',
    durationSeconds: durationSeconds ?? null,
    types: detectedTypes,
    category: detectedTypes[0] || 'unknown',
    favorite: false,
    customTags: []
  };
}

function parseDurationText(durationText) {
  if (!durationText || typeof durationText !== 'string') return null;
  const clean = durationText.trim();
  if (!/^\d{1,3}(:\d{2}){1,2}$/.test(clean)) return null;
  const parts = clean.split(':').map(Number);
  return parts.reduce((total, part) => (total * 60) + part, 0);
}

function parseRelativeTimeText(relativeText, tieBreakIndex = 0) {
  const baseMs = Date.now() - (tieBreakIndex * 1000);
  if (!relativeText || typeof relativeText !== 'string') {
    return new Date(baseMs).toISOString();
  }
  const clean = relativeText.trim().toLowerCase();
  const unitMs = {
    s: 1000, sec: 1000, second: 1000, seconds: 1000,
    m: 60 * 1000, min: 60 * 1000, minute: 60 * 1000, minutes: 60 * 1000,
    h: 3600 * 1000, hr: 3600 * 1000, hour: 3600 * 1000, hours: 3600 * 1000,
    d: 86400 * 1000, day: 86400 * 1000, days: 86400 * 1000,
    w: 7 * 86400 * 1000, wk: 7 * 86400 * 1000, week: 7 * 86400 * 1000, weeks: 7 * 86400 * 1000,
    mo: 30 * 86400 * 1000, month: 30 * 86400 * 1000, months: 30 * 86400 * 1000,
    y: 365 * 86400 * 1000, yr: 365 * 86400 * 1000, year: 365 * 86400 * 1000, years: 365 * 86400 * 1000
  };
  const match = clean.match(/(\d+)\s*(mo|wk|hr|sec|min|yr|seconds?|minutes?|hours?|days?|weeks?|months?|years?|[smhdwy])\s*ago/);
  if (match) {
    const qty = parseInt(match[1], 10);
    const mult = unitMs[match[2]] || 86400 * 1000;
    return new Date(baseMs - (qty * mult)).toISOString();
  }
  return new Date(baseMs).toISOString();
}

function extractRelativeTimeFromRows(rows) {
  for (const row of (rows || [])) {
    for (const part of (row.metadataParts || [])) {
      const candidates = [part?.accessibilityLabel, part?.text?.content];
      for (const txt of candidates) {
        if (txt && /\bago\b/i.test(txt)) {
          return txt.trim();
        }
      }
    }
  }
  return '';
}

function extractJsonObjectAfter(source, marker) {
  const markerIdx = source.indexOf(marker);
  if (markerIdx === -1) return null;
  const startIdx = source.indexOf('{', markerIdx + marker.length);
  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return JSON.parse(source.slice(startIdx, i + 1));
      }
    }
  }
  return null;
}

function extractChannelFromLockup(vm, fallbackOwner) {
  const rows = vm?.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
  for (const row of rows) {
    for (const part of (row.metadataParts || [])) {
      const hasChannelEndpoint = part?.text?.commandRuns?.some(
        run => run?.onTap?.innertubeCommand?.browseEndpoint
      );
      if (hasChannelEndpoint && part?.text?.content) {
        return part.text.content.trim();
      }
    }
  }
  const a11yLabel = vm?.metadata?.lockupMetadataViewModel?.image?.decoratedAvatarViewModel?.a11yLabel || '';
  if (a11yLabel) {
    const enMatch = a11yLabel.match(/^Go to channel\s+(.+)$/i);
    if (enMatch && enMatch[1]) return enMatch[1].trim();
  }
  return fallbackOwner || 'Playlist';
}

function parsePlaylistHtml(html, playlistId) {
  const data =
    extractJsonObjectAfter(html, 'var ytInitialData =') ||
    extractJsonObjectAfter(html, 'window["ytInitialData"] =');

  if (!data) {
    throw new Error('No se encontró información de la playlist en la página de YouTube.');
  }

  const alertTexts = (data.alerts || [])
    .map(a => a?.alertRenderer?.text?.simpleText || a?.alertRenderer?.text?.runs?.map(r => r.text).join('') || '')
    .filter(Boolean);

  const header = data?.header?.playlistHeaderRenderer;
  const playlistTitle =
    header?.title?.simpleText ||
    header?.title?.runs?.map(r => r.text).join('') ||
    data?.metadata?.playlistMetadataRenderer?.title ||
    'Playlist de YouTube';
  const playlistOwner = header?.ownerText?.runs?.map(r => r.text).join('').trim() || '';

  const numVideosRaw = header?.numVideosText?.runs?.map(r => r.text).join('') || '';
  const numMatch = numVideosRaw.replace(/[,\s.]/g, '').match(/(\d+)/);
  const declaredTotalCount = numMatch ? parseInt(numMatch[1], 10) : null;

  const entries = [];
  const seenIds = new Set();

  function walk(node) {
    if (!node || typeof node !== 'object') return;

    if (node.lockupViewModel) {
      const vm = node.lockupViewModel;
      const videoId = vm.contentId;
      if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seenIds.has(videoId)) {
        seenIds.add(videoId);
        const title = vm.metadata?.lockupMetadataViewModel?.title?.content?.trim() || `Video (${videoId})`;
        const overlays = vm.contentImage?.thumbnailViewModel?.overlays || [];
        let durationText = '';
        let badgeStyle = '';
        for (const ov of overlays) {
          const badge = ov?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel;
          if (badge?.text || badge?.badgeStyle) {
            durationText = badge.text || '';
            badgeStyle = badge.badgeStyle || '';
            break;
          }
        }
        const rows = vm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
        const relTimeText = extractRelativeTimeFromRows(rows);
        const isShort = /SHORTS/i.test(durationText) || vm.contentType === 'LOCKUP_CONTENT_TYPE_SHORT';
        const isLiveOrUpcoming =
          /^(LIVE|UPCOMING|PREMIERE|EN VIVO|PRÓXIMAMENTE)$/i.test(durationText.trim()) ||
          badgeStyle === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' ||
          /\b(streamed|premieres|scheduled|upcoming)\b/i.test(relTimeText);

        entries.push({
          videoId,
          title,
          channelName: extractChannelFromLockup(vm, playlistOwner || playlistTitle),
          durationSeconds: parseDurationText(durationText),
          isShort,
          isLiveOrUpcoming,
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          date: relTimeText ? parseRelativeTimeText(relTimeText, entries.length) : null
        });
      }
      return;
    }

    if (node.playlistVideoRenderer) {
      const pvr = node.playlistVideoRenderer;
      const videoId = pvr.videoId;
      if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId) && !seenIds.has(videoId)) {
        seenIds.add(videoId);
        const title =
          pvr.title?.runs?.map(r => r.text).join('').trim() ||
          pvr.title?.simpleText?.trim() ||
          `Video (${videoId})`;
        const channelName = pvr.shortBylineText?.runs?.[0]?.text?.trim() || playlistOwner || playlistTitle || 'Playlist';
        const lengthSimple = pvr.lengthText?.simpleText || '';
        const durationSeconds = pvr.lengthSeconds
          ? parseInt(pvr.lengthSeconds, 10)
          : parseDurationText(lengthSimple);
        const videoInfoText = pvr.videoInfo?.runs?.map(r => r.text).join(' ') || '';
        const isShort = /SHORTS/i.test(lengthSimple);
        const isLiveOrUpcoming =
          Boolean(pvr.upcomingEventData) ||
          /^(LIVE|UPCOMING|PREMIERE)$/i.test(lengthSimple.trim()) ||
          /\b(streamed|premieres|scheduled)\b/i.test(videoInfoText);

        entries.push({
          videoId,
          title,
          channelName,
          durationSeconds: isNaN(durationSeconds) ? null : durationSeconds,
          isShort,
          isLiveOrUpcoming,
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          date: videoInfoText ? parseRelativeTimeText(videoInfoText, entries.length) : null
        });
      }
      return;
    }

    if (Array.isArray(node)) {
      node.forEach(walk);
    } else {
      Object.values(node).forEach(walk);
    }
  }

  walk(data.contents);

  return {
    playlistId,
    title: playlistTitle,
    declaredTotalCount,
    alertMessage: alertTexts[0] || '',
    entries
  };
}

async function addVideoByUrl() {
  const urlInput = document.getElementById('videoUrlInput');
  const addBtn = document.getElementById('addVideoUrlBtn');
  if (addBtn.disabled) return;
  const url = urlInput.value.trim();
  if (!url) return;

  const playlistId = extractPlaylistId(url);
  const videoId = extractVideoId(url);

  if (playlistId) {
    if (isUnsupportedSystemPlaylist(playlistId)) {
      if (videoId) {
        await addVideoFromUrl(url, addBtn);
        urlInput.value = '';
        return;
      }
      alert('Las listas automáticas de YouTube (Mix/Radio "RD...") o listas privadas ("WL" / "LL") no pueden importarse directamente. Usa una URL de playlist pública ("PL...") o de un video individual.');
      return;
    }

    // Priorizar siempre importar la playlist completa directamente (incluso en URLs watch?v=...&list=...)
    await addPlaylistByUrl(playlistId, addBtn);
    urlInput.value = '';
    return;
  }

  if (videoId) {
    await addVideoFromUrl(url, addBtn);
    urlInput.value = '';
    return;
  }

  alert('Por favor, introduce una URL válida de video o lista de reproducción (Playlist) de YouTube.');
}

async function addPlaylistByUrl(playlistId, addBtn) {
  addBtn.disabled = true;
  addBtn.textContent = 'Importando Playlist...';

  try {
    const rssUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;

    // Cargar HTML (hasta 100 videos + duraciones, con reintento) y RSS (fechas y títulos originales de los primeros 15) en paralelo
    const [htmlSettled, rssSettled] = await Promise.allSettled([
      (async () => {
        const parsed = await fetchPlaylistHtmlWithRetry(playlistId, { timeout: 22000, bustCache: true, attempts: 2 });
        if (parsed.notFound) {
          const err = new Error(`Estado HTTP ${parsed.status || 404}`);
          err.status = parsed.status || 404;
          throw err;
        }
        return parsed;
      })(),
      fetchFeedEntries(rssUrl, { timeout: 8000, bustCache: true })
    ]);

    const htmlResult = htmlSettled.status === 'fulfilled' ? htmlSettled.value : null;
    const rssResult = rssSettled.status === 'fulfilled' ? rssSettled.value : null;

    if (!htmlResult && !rssResult) {
      const status404 =
        htmlSettled.reason?.status === 404 || rssSettled.reason?.status === 404;
      throw new Error(
        status404
          ? 'No se pudo acceder a la lista de reproducción (404). Verifica que exista y que sea pública o no listada.'
          : 'No se pudo acceder a la lista de reproducción. Verifica tu conexión o que la lista sea pública.'
      );
    }

    // Consolidar entradas deduplicadas conservando el orden de la playlist
    const mergedMap = new Map();
    const fallbackTitle = htmlResult?.title || rssResult?.title || 'Playlist de YouTube';

    if (htmlResult && htmlResult.entries.length > 0) {
      htmlResult.entries.forEach(item => {
        mergedMap.set(item.videoId, { ...item });
      });
    }

    if (rssResult && rssResult.entries.length > 0) {
      rssResult.entries.forEach(rssItem => {
        if (mergedMap.has(rssItem.videoId)) {
          const existing = mergedMap.get(rssItem.videoId);
          mergedMap.set(rssItem.videoId, {
            ...existing,
            title: rssItem.title || existing.title,
            channelName: rssItem.author || existing.channelName,
            date: rssItem.date || existing.date,
            thumbnail: rssItem.thumbnail || existing.thumbnail,
            description: rssItem.description || ''
          });
        } else {
          mergedMap.set(rssItem.videoId, {
            videoId: rssItem.videoId,
            title: rssItem.title || `Video (${rssItem.videoId})`,
            channelName: rssItem.author || fallbackTitle || 'Playlist',
            durationSeconds: null,
            thumbnail: rssItem.thumbnail || `https://i.ytimg.com/vi/${rssItem.videoId}/hqdefault.jpg`,
            date: rssItem.date || new Date().toISOString(),
            description: rssItem.description || ''
          });
        }
      });
    }

    const mergedEntries = Array.from(mergedMap.values());

    if (mergedEntries.length === 0) {
      const reason = htmlResult?.alertMessage
        ? `YouTube indicó: "${htmlResult.alertMessage}".`
        : 'No se encontraron videos en esta lista de reproducción o la lista es privada.';
      alert(reason);
      return;
    }

    const existingIds = new Set(library.map(v => v.id));
    const videosToAdd = [];
    let existingCount = 0;

    mergedEntries.forEach((entry, index) => {
      if (existingIds.has(entry.videoId)) {
        existingCount++;
        return;
      }
      existingIds.add(entry.videoId);

      // Si no viene fecha desde RSS, conservar un orden determinístico basado en su posición
      const fallbackDate = new Date(Date.now() - index * 1000).toISOString();
      videosToAdd.push(buildLibraryVideo({
        id: entry.videoId,
        title: entry.title,
        thumbnail: entry.thumbnail,
        channelName: entry.channelName || fallbackTitle || 'Playlist',
        priority: 99,
        date: entry.date || fallbackDate,
        durationSeconds: entry.durationSeconds,
        description: entry.description || ''
      }));
    });

    const totalDeclared = htmlResult?.declaredTotalCount;
    const truncationNotice =
      totalDeclared && totalDeclared > mergedEntries.length
        ? `\n\nNota: La lista tiene ${totalDeclared} videos en YouTube; sin API Key se analizaron los primeros ${mergedEntries.length}.`
        : '';

    if (videosToAdd.length > 0) {
      const updatedLibrary = [...library, ...videosToAdd];
      const saveResult = await storage.set({ library: updatedLibrary });
      if (!saveResult?.ok) {
        alert('No se pudieron guardar los videos en la base de datos. Revisa tu conexión o sesión e inténtalo de nuevo.');
        return;
      }
      library = updatedLibrary;
      updateChannelFilterOptions();
      renderVideos();
      alert(
        `¡Lista de reproducción "${fallbackTitle}" importada con éxito!\n` +
        `Se agregaron ${videosToAdd.length} videos nuevos a tu biblioteca.` +
        `${existingCount > 0 ? ` (${existingCount} ya existían).` : ''}` +
        truncationNotice
      );
    } else {
      alert(
        `Todos los videos encontrados (${existingCount}) de la lista "${fallbackTitle}" ya estaban en tu biblioteca.` +
        truncationNotice
      );
    }
  } catch (error) {
    console.error('Error al importar playlist:', error);
    alert('Error al importar la lista de reproducción: ' + error.message);
  } finally {
    addBtn.disabled = false;
    addBtn.textContent = 'Añadir a Biblioteca';
  }
}

async function fetchVideoOEmbedMetadata(videoId) {
  try {
    const oembedUrl = `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
    const res = await fetchWithTimeout(oembedUrl, { cache: 'no-store' }, 4000);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && !data.error && data.title) {
      return {
        title: data.title.trim(),
        authorName: data.author_name ? data.author_name.trim() : 'Manual',
        thumbnail: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      };
    }
  } catch (e) {
    // Fallback silencioso al título por defecto
  }
  return null;
}

async function addVideoFromUrl(url, addBtn) {
  const videoId = extractVideoId(url);
  if (!videoId) {
    alert('Por favor, introduce una URL de YouTube válida.');
    return;
  }

  if (library.some(v => v.id === videoId)) {
    alert('Este video ya está guardado en tu biblioteca.');
    return;
  }

  addBtn.disabled = true;
  addBtn.textContent = 'Añadiendo...';

  try {
    const [metaResult, durationResult] = await Promise.allSettled([
      fetchVideoOEmbedMetadata(videoId),
      getVideoDuration(videoId)
    ]);

    const meta = metaResult.status === 'fulfilled' ? metaResult.value : null;
    const durationSeconds = durationResult.status === 'fulfilled' ? durationResult.value : null;

    const newVideo = buildLibraryVideo({
      id: videoId,
      title: meta?.title || `Video Guardado (${videoId})`,
      thumbnail: meta?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      channelName: meta?.authorName || 'Manual',
      priority: 99,
      date: new Date().toISOString(),
      durationSeconds
    });

    const updatedLibrary = [...library, newVideo];
    const saveResult = await storage.set({ library: updatedLibrary });
    if (!saveResult?.ok) {
      alert('No se pudo guardar el video en la base de datos. Revisa tu conexión o sesión e inténtalo de nuevo.');
      return;
    }

    library = updatedLibrary;
    updateChannelFilterOptions();
    if (typeof updateMissingDurationsSummary === 'function') {
      updateMissingDurationsSummary();
    }
    renderVideos();
  } finally {
    addBtn.disabled = false;
    addBtn.textContent = 'Añadir a Biblioteca';
  }
}

// --- Library Maintenance Tools ---

let maintenanceRunning = false;
let maintenanceCancelled = false;
let pendingUnavailableIds = [];

function updateMissingDurationsSummary() {
  const summaryEl = document.getElementById('missingDurationsSummary');
  const fillBtn = document.getElementById('fillDurationsBtn');
  const missingCount = library.filter(v => !(Number(v?.durationSeconds) > 0)).length;

  if (summaryEl) {
    if (library.length === 0) {
      summaryEl.textContent = 'Tu biblioteca está vacía.';
    } else if (missingCount === 0) {
      summaryEl.textContent = 'Todos los videos de tu biblioteca tienen duración registrada.';
    } else {
      summaryEl.textContent = `${missingCount} video${missingCount === 1 ? '' : 's'} en tu biblioteca aún no tiene${missingCount === 1 ? '' : 'n'} duración registrada.`;
    }
  }

  if (fillBtn && !maintenanceRunning) {
    fillBtn.disabled = missingCount === 0;
  }
}

function setMaintenanceUiState(running) {
  maintenanceRunning = running;
  const fillBtn = document.getElementById('fillDurationsBtn');
  const cancelBtn = document.getElementById('cancelMaintenanceBtn');
  const checkBtn = document.getElementById('checkUnavailableBtn');
  const deleteBtn = document.getElementById('deleteUnavailableBtn');

  if (fillBtn) {
    const missingCount = library.filter(v => !(Number(v?.durationSeconds) > 0)).length;
    fillBtn.disabled = running || missingCount === 0;
  }
  if (cancelBtn) {
    cancelBtn.hidden = !running;
    cancelBtn.style.display = running ? 'inline-block' : 'none';
    cancelBtn.disabled = !running;
  }
  if (checkBtn) {
    checkBtn.disabled = running || library.length === 0;
  }
  if (deleteBtn) {
    const hasPending = pendingUnavailableIds.length > 0;
    deleteBtn.hidden = !hasPending;
    deleteBtn.style.display = hasPending ? 'inline-block' : 'none';
    deleteBtn.disabled = running || !hasPending;
  }
}

async function updateMissingLibraryDurations() {
  if (maintenanceRunning) return;
  const statusEl = document.getElementById('durationMaintenanceStatus');
  const targets = library.filter(v => v?.id && !(Number(v.durationSeconds) > 0));

  if (targets.length === 0) {
    if (statusEl) statusEl.textContent = 'Todos los videos ya tienen duración registrada.';
    updateMissingDurationsSummary();
    return;
  }

  maintenanceCancelled = false;
  setMaintenanceUiState(true);

  try {
    const cache = loadDurationCache();
    const resolvedDurations = new Map();
    const uncachedTargets = [];

    targets.forEach(video => {
      const cachedDur = Number(cache[video.id]);
      if (cachedDur > 0) {
        resolvedDurations.set(video.id, cachedDur);
      } else {
        uncachedTargets.push(video);
      }
    });

    const persistResolvedBatch = async (updatesMap) => {
      if (updatesMap.size === 0) return false;
      const nextLibrary = library.map(v => {
        if (!v || !updatesMap.has(v.id)) return v;
        return { ...v, durationSeconds: updatesMap.get(v.id) };
      });
      const saveResult = await storage.set({ library: nextLibrary });
      if (!saveResult?.ok) {
        throw new Error('No se pudo guardar el progreso de duraciones en la base de datos.');
      }
      library = nextLibrary;
      return true;
    };

    let updatedCount = 0;
    if (resolvedDurations.size > 0) {
      await persistResolvedBatch(resolvedDurations);
      updatedCount += resolvedDurations.size;
      if (statusEl) {
        statusEl.textContent = `Se aplicaron ${updatedCount} duraciones desde caché local. Consultando ${uncachedTargets.length} pendientes...`;
      }
    }

    if (uncachedTargets.length > 0) {
      let processed = 0;
      let failedCount = 0;
      let pendingBatch = new Map();
      let cacheDirty = false;
      const BATCH_SAVE_SIZE = 10;

      for (let i = 0; i < uncachedTargets.length; i += 2) {
        if (maintenanceCancelled) break;
        const chunk = uncachedTargets.slice(i, i + 2);

        if (statusEl) {
          statusEl.textContent = `Consultando duraciones (${processed}/${uncachedTargets.length})... Actualizados: ${updatedCount}`;
        }

        const results = await Promise.all(chunk.map(async (video) => {
          const duration = await getVideoDuration(video.id);
          return { id: video.id, duration };
        }));

        results.forEach(({ id, duration }) => {
          processed += 1;
          if (Number(duration) > 0) {
            const cleanDuration = Math.round(Number(duration));
            pendingBatch.set(id, cleanDuration);
            cache[id] = cleanDuration;
            cacheDirty = true;
          } else {
            failedCount += 1;
          }
        });

        if (pendingBatch.size >= BATCH_SAVE_SIZE) {
          await persistResolvedBatch(pendingBatch);
          updatedCount += pendingBatch.size;
          pendingBatch.clear();
          if (cacheDirty) {
            saveDurationCache(cache);
            cacheDirty = false;
          }
        }
      }

      if (pendingBatch.size > 0) {
        await persistResolvedBatch(pendingBatch);
        updatedCount += pendingBatch.size;
        pendingBatch.clear();
      }
      if (cacheDirty) {
        saveDurationCache(cache);
      }

      if (statusEl) {
        if (maintenanceCancelled) {
          statusEl.textContent = `Proceso cancelado. Se actualizaron ${updatedCount} duraciones.`;
        } else {
          statusEl.textContent = `Completado: ${updatedCount} duraciones actualizadas${failedCount > 0 ? `, ${failedCount} sin datos` : ''}.`;
        }
      }
    } else if (statusEl) {
      statusEl.textContent = `Completado desde caché local: ${updatedCount} duraciones actualizadas.`;
    }

    if (activeTab === 'library' && updatedCount > 0) {
      renderVideos();
    }
  } catch (err) {
    console.error('Error actualizando duraciones:', err);
    if (statusEl) {
      statusEl.textContent = 'Ocurrió un error al guardar duraciones. Intenta de nuevo.';
    }
  } finally {
    maintenanceCancelled = false;
    setMaintenanceUiState(false);
    updateMissingDurationsSummary();
  }
}

async function checkVideoPlayabilityStatus(videoId) {
  if (!videoId) return 'UNKNOWN';
  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    // Full watch pages (~1 MB) can take >9s through public CORS proxies
    const res = await fetchProxy(watchUrl, { timeout: 20000 });
    if (!res || !res.ok) return 'UNKNOWN';

    const html = await res.text();
    if (!html) return 'UNKNOWN';

    const statusMatch = html.match(/"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"([^"]+)"/);
    if (!statusMatch) return 'UNKNOWN';

    const status = statusMatch[1];
    if (status === 'OK' || status === 'LIVE_STREAM_OFFLINE' || status === 'CONTENT_CHECK_REQUIRED') {
      return 'OK';
    }
    if (status === 'ERROR') {
      return 'UNAVAILABLE';
    }

    const snippetStart = statusMatch.index || 0;
    const playabilitySnippet = html.slice(snippetStart, snippetStart + 600);
    if (status === 'UNPLAYABLE') {
      if (/member|miembros|premium|rent|buy|purchase|alquiler|comprar/i.test(playabilitySnippet)) {
        return 'OK';
      }
      return 'UNAVAILABLE';
    }
    if (status === 'LOGIN_REQUIRED') {
      if (/private|privado|unavailable|no disponible/i.test(playabilitySnippet)) {
        return 'UNAVAILABLE';
      }
      return 'OK';
    }
    return 'OK';
  } catch (err) {
    return 'UNKNOWN';
  }
}

async function scanUnavailableLibraryVideos() {
  if (maintenanceRunning) return;
  const statusEl = document.getElementById('unavailableMaintenanceStatus');
  const deleteBtn = document.getElementById('deleteUnavailableBtn');
  const targets = library.filter(v => v?.id);

  if (targets.length === 0) {
    if (statusEl) statusEl.textContent = 'Tu biblioteca está vacía.';
    return;
  }

  pendingUnavailableIds = [];
  if (deleteBtn) {
    deleteBtn.hidden = true;
    deleteBtn.style.display = 'none';
    deleteBtn.disabled = true;
  }

  maintenanceCancelled = false;
  setMaintenanceUiState(true);

  try {
    const suspects = [];
    let checked = 0;
    let oembedNetworkErrors = 0;
    const NOEMBED_BATCH = 10;

    for (let i = 0; i < targets.length; i += NOEMBED_BATCH) {
      if (maintenanceCancelled) break;
      const chunk = targets.slice(i, i + NOEMBED_BATCH);
      if (statusEl) {
        statusEl.textContent = `Fase 1/2: Analizando disponibilidad (${checked}/${targets.length})...`;
      }

      const results = await Promise.all(chunk.map(async (video) => {
        try {
          const url = `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${video.id}`)}`;
          const res = await fetchWithTimeout(url, { method: 'GET' }, 7000);
          if (!res.ok) {
            if (res.status === 404 || res.status === 400) {
              return { id: video.id, suspect: true };
            }
            return { id: video.id, networkError: true };
          }
          const data = await res.json();
          if (data && data.error) {
            if (/404|400|401|403|not found|unauthorized|bad request/i.test(String(data.error))) {
              return { id: video.id, suspect: true };
            }
            return { id: video.id, networkError: true };
          }
          return { id: video.id, suspect: false };
        } catch (err) {
          return { id: video.id, networkError: true };
        }
      }));

      results.forEach(item => {
        checked += 1;
        if (item.networkError) oembedNetworkErrors += 1;
        if (item.suspect) suspects.push(item.id);
      });
    }

    if (maintenanceCancelled) {
      if (statusEl) statusEl.textContent = 'Análisis cancelado.';
      return;
    }

    if (oembedNetworkErrors === targets.length) {
      if (statusEl) statusEl.textContent = 'No se pudo conectar con el servicio de verificación. Revisa tu conexión.';
      return;
    }

    const confirmedUnavailable = [];
    let unverifiedSuspects = 0;

    if (suspects.length > 0) {
      for (let i = 0; i < suspects.length; i += 3) {
        if (maintenanceCancelled) break;
        const chunk = suspects.slice(i, i + 3);
        if (statusEl) {
          statusEl.textContent = `Fase 2/2: Confirmando ${i}/${suspects.length} sospechosos...`;
        }

        const statuses = await Promise.all(chunk.map(async (id) => ({
          id,
          state: await checkVideoPlayabilityStatus(id)
        })));

        statuses.forEach(({ id, state }) => {
          if (state === 'UNAVAILABLE') {
            confirmedUnavailable.push(id);
          } else if (state === 'UNKNOWN') {
            unverifiedSuspects += 1;
          }
        });
      }
    }

    if (maintenanceCancelled) {
      pendingUnavailableIds = [];
      if (statusEl) statusEl.textContent = 'Análisis cancelado antes de confirmar resultados.';
      return;
    }

    pendingUnavailableIds = confirmedUnavailable;

    if (confirmedUnavailable.length === 0) {
      if (statusEl) {
        statusEl.textContent = unverifiedSuspects > 0
          ? `No se confirmaron videos eliminados (${unverifiedSuspects} no pudieron verificarse por red/proxy).`
          : 'Análisis completado: todos los videos verificados siguen disponibles.';
      }
    } else {
      const count = confirmedUnavailable.length;
      if (statusEl) {
        statusEl.textContent = `Se detectaron ${count} video${count === 1 ? '' : 's'} no disponible${count === 1 ? '' : 's'} en YouTube. Pulsa el botón para confirmar su eliminación.`;
      }
      if (deleteBtn) {
        deleteBtn.textContent = `Eliminar ${count} video${count === 1 ? '' : 's'} no disponible${count === 1 ? '' : 's'}`;
        deleteBtn.hidden = false;
        deleteBtn.style.display = 'inline-block';
        deleteBtn.disabled = false;
      }
    }
  } catch (err) {
    console.error('Error escaneando videos no disponibles:', err);
    if (statusEl) {
      statusEl.textContent = 'Ocurrió un error al analizar disponibilidad.';
    }
  } finally {
    maintenanceCancelled = false;
    setMaintenanceUiState(false);
  }
}

async function deletePendingUnavailableVideos() {
  if (maintenanceRunning || pendingUnavailableIds.length === 0) return;
  const statusEl = document.getElementById('unavailableMaintenanceStatus');
  const count = pendingUnavailableIds.length;

  const confirmed = typeof confirm === 'function'
    ? confirm(`Se eliminarán ${count} video${count === 1 ? '' : 's'} no disponible${count === 1 ? '' : 's'} de tu biblioteca. ¿Deseas continuar?`)
    : true;
  if (!confirmed) return;

  const removeSet = new Set(pendingUnavailableIds);
  const nextLibrary = library.filter(v => !removeSet.has(v?.id));
  const deletedCount = library.length - nextLibrary.length;

  const saveResult = await storage.set({ library: nextLibrary });
  if (!saveResult?.ok) {
    alert('No se pudieron eliminar los videos en la base de datos. Intenta de nuevo.');
    return;
  }

  library = nextLibrary;
  pendingUnavailableIds = [];
  updateChannelFilterOptions();
  updateMissingDurationsSummary();
  setMaintenanceUiState(false);

  if (statusEl) {
    statusEl.textContent = `Se eliminaron ${deletedCount} video${deletedCount === 1 ? '' : 's'} no disponible${deletedCount === 1 ? '' : 's'} de tu biblioteca.`;
  }

  if (activeTab === 'library') {
    renderVideos();
  }
}
