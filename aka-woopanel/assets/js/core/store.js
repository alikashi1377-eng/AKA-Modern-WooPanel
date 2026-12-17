/**
 * AKA Modern WooPanel — Lightweight Reactive Store
 *
 * Holds active route, dark/light mode (`akap-dark`), localized WP config,
 * cached store settings, and cached taxonomies (`categories`, `tags`, `attributes`).
 */

const THEME_STORAGE_KEY = 'aka_woopanel_theme';

/** @type {Set<(state: any) => void>} */
const listeners = new Set();

function readInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access restrictions
  }
  return 'light';
}

const state = {
  route: 'dashboard',
  editingProductId: null,
  routePreset: null,
  routeNonce: 0,
  openOrdersCount: 0,
  theme: readInitialTheme(),
  mobileMenuOpen: false,
  config: /** @type {Record<string, any>} */ (window.akaWooPanelConfig || {}),
  settings: null,
  taxonomies: {
    categories: null,
    tags: null,
    attributes: null,
  },
};

export function getState() {
  return state;
}

export function getConfig() {
  return state.config && Object.keys(state.config).length > 0
    ? state.config
    : (window.akaWooPanelConfig || {});
}

export function setState(patch) {
  Object.assign(state, patch);
  listeners.forEach((cb) => {
    try {
      cb(state);
    } catch (err) {
      console.error('Store subscriber error:', err);
    }
  });
}

export function setConfig(cfg) {
  state.config = cfg || {};
  listeners.forEach((cb) => cb(state));
}

export function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function toggleTheme() {
  const next = state.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore
  }
  setState({ theme: next });
}

export function navigate(route, params = {}) {
  const nextHash = route === 'product-editor' && params.id
    ? `#product-editor/${params.id}`
    : `#${route}`;

  if (window.location.hash !== nextHash) {
    window.location.hash = nextHash;
  }

  setState({
    route,
    editingProductId: params.id !== undefined ? Number(params.id) || null : null,
    routePreset: params.preset || null,
    routeNonce: params.preset ? (state.routeNonce || 0) + 1 : state.routeNonce,
    mobileMenuOpen: false,
  });
}

export function consumeRoutePreset() {
  const preset = state.routePreset;
  state.routePreset = null;
  return preset;
}

export function parseHashRoute() {
  const raw = (window.location.hash || '#dashboard').replace(/^#\/?/, '');
  if (!raw) return { route: 'dashboard', id: null };

  if (raw.startsWith('product-editor')) {
    const parts = raw.split('/');
    const id = parts[1] ? Number(parts[1]) : null;
    return { route: 'product-editor', id: Number.isFinite(id) ? id : null };
  }

  const validRoutes = ['dashboard', 'products', 'product-editor', 'orders', 'taxonomies', 'logs', 'settings'];
  const clean = raw.split('?')[0];
  return {
    route: validRoutes.includes(clean) ? clean : 'dashboard',
    id: null,
  };
}
