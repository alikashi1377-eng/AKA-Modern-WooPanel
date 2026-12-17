/**
 * AKA Modern WooPanel — Centralized REST API Client
 *
 * Strictly implements the `aka-panel/v1` API contract:
 * - Reads `window.akaWooPanelConfig.restUrl` & `nonce`
 * - Sends `X-WP-Nonce` and `credentials: "same-origin"`
 * - Captures `X-WP-Total`, `X-WP-TotalPages`, `X-AKA-Cache` headers
 * - Unwraps `{ success: true, data }` and surfaces WP_Error `{ code, message, data }`
 */

import { showToast } from '../components/ui.js';
import { getConfig } from './store.js';

/**
 * Custom Error class preserving WordPress REST error `code` and `status`.
 */
export class WooPanelApiError extends Error {
  /**
   * @param {string} message
   * @param {string} code
   * @param {number} status
   * @param {unknown} rawData
   */
  constructor(message, code = 'aka_api_error', status = 500, rawData = null) {
    super(message);
    this.name = 'WooPanelApiError';
    this.code = code;
    this.status = status;
    this.rawData = rawData;
  }
}

/**
 * Build full REST endpoint URL with optional query parameters.
 *
 * @param {string} path
 * @param {Record<string, string | number | boolean | null | undefined>} [query]
 * @returns {string}
 */
function buildUrl(path, query) {
  const cfg = getConfig();
  const base = (cfg.restUrl || '/wp-json/aka-panel/v1/').replace(/\/+$/, '');
  const cleanPath = String(path || '').replace(/^\/+/, '');
  const url = `${base}/${cleanPath}`;

  if (!query || typeof query !== 'object') {
    return url;
  }

  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, val]) => {
    if (val === undefined || val === null || val === '') return;
    params.set(key, String(val));
  });

  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/**
 * Execute an authenticated request against `aka-panel/v1`.
 *
 * @template T
 * @param {string} path
 * @param {Object} [options]
 * @param {'GET'|'POST'|'PUT'|'PATCH'|'DELETE'} [options.method='GET']
 * @param {Record<string, any>} [options.query]
 * @param {any} [options.body]
 * @param {boolean} [options.silentError=false]
 * @returns {Promise<{ data: T, meta: { total: number | null, totalPages: number | null, cache: string | null, status: number } }>}
 */
export async function request(path, options = {}) {
  const cfg = getConfig();
  const method = (options.method || 'GET').toUpperCase();
  const url = buildUrl(path, options.query);

  /** @type {Record<string, string>} */
  const headers = {
    'X-WP-Nonce': cfg.nonce || '',
  };

  if (options.body !== undefined && method !== 'GET' && method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined && method !== 'GET' && method !== 'DELETE'
        ? JSON.stringify(options.body)
        : undefined,
    });
  } catch (networkErr) {
    const msg = 'خطا در برقراری ارتباط با سرور. اتصال اینترنت یا سرور را بررسی کنید.';
    if (!options.silentError) showToast(msg, 'error');
    throw new WooPanelApiError(msg, 'aka_network_error', 0, networkErr);
  }

  const totalHeader = response.headers.get('X-WP-Total');
  const totalPagesHeader = response.headers.get('X-WP-TotalPages');
  const cacheHeader = response.headers.get('X-AKA-Cache');

  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }

  if (!response.ok || !json || json.success !== true) {
    const errCode = (json && json.code) ? String(json.code) : `http_${response.status}`;
    const errMsg = (json && json.message)
      ? String(json.message)
      : `خطای سرور (کد ${response.status})`;
    const status = (json && json.data && typeof json.data.status === 'number')
      ? json.data.status
      : response.status;

    if (!options.silentError) {
      showToast(errMsg, 'error');
    }
    throw new WooPanelApiError(errMsg, errCode, status, json);
  }

  return {
    data: /** @type {T} */ (json.data),
    meta: {
      total: totalHeader !== null ? Number(totalHeader) : null,
      totalPages: totalPagesHeader !== null ? Number(totalPagesHeader) : null,
      cache: cacheHeader,
      status: response.status,
    },
  };
}

export const api = {
  get: (path, query, opts = {}) => request(path, { ...opts, method: 'GET', query }),
  post: (path, body, opts = {}) => request(path, { ...opts, method: 'POST', body }),
  put: (path, body, opts = {}) => request(path, { ...opts, method: 'PUT', body }),
  patch: (path, body, opts = {}) => request(path, { ...opts, method: 'PATCH', body }),
  del: (path, query, opts = {}) => request(path, { ...opts, method: 'DELETE', query }),
};
