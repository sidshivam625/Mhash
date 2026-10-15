// Every tunable in one place. Values come from process.env (loaded from .env and .env.app.local); nothing
// else in the app reads process.env directly. Secrets are never logged: use describe() for anything printed or
// returned to a browser.
import { checkHosts } from './csp.js';

const truthy = new Set(['1', 'true', 'yes', 'on']);
const bool = (v, d = false) => (v === undefined || v === '' ? d : truthy.has(String(v).toLowerCase()));
const list = (v, d) => (v ? v.split(',').map(s => s.trim()).filter(Boolean) : d);
function num(env, name, d, min = -Infinity, max = Infinity) {
  const v = env[name];
  if (v === undefined || v === '') return d;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be a number between ${min} and ${max}.`);
  return n;
}
const oneOf = (name, v, allowed) => {
  if (!allowed.includes(v)) throw new Error(`${name} must be one of: ${allowed.join(', ')}.`);
  return v;
};

export function loadConfig(env = process.env) {
  const provider = oneOf('AI_PROVIDER', (env.AI_PROVIDER || 'local').toLowerCase(), ['local', 'vertex', 'gemini_api']);
  const ai = {
    provider,
    project: env.GOOGLE_CLOUD_PROJECT || '',
    location: env.GOOGLE_CLOUD_LOCATION || 'us-central1',
    // Voice is offered in fewer places than text (text works on 'global'; voice did not), so it has its own setting.
    liveLocation: env.GOOGLE_CLOUD_LOCATION_LIVE || env.GOOGLE_CLOUD_LOCATION || 'us-central1',
    apiKey: env.GEMINI_API_KEY || '',
    // Public text, voice and screenshots are only sent to a model when this is explicitly on.
    sendUserContent: bool(env.AI_SEND_USER_CONTENT, false),
    explainMode: oneOf('AI_EXPLAIN_MODE', (env.AI_EXPLAIN_MODE || 'ai').toLowerCase(), ['ai', 'template']),
    thinkingLevel: env.AI_THINKING_LEVEL || '',
    // Model IDs change often. Verify against the live model pages before relying on a default.
    models: {
      main: env.AI_MODEL_MAIN || 'gemini-3.8-flash',
      fast: env.AI_MODEL_FAST || 'gemini-3.5-flash-lite',
      deep: env.AI_MODEL_DEEP || 'gemini-4-argon',
      live: env.AI_MODEL_LIVE || 'gemini-3.8-live',
      // Optional per-task overrides; empty means "use the tier below".
      explain: env.AI_MODEL_EXPLAIN || '',
      translate: env.AI_MODEL_TRANSLATE || '',
      extract: env.AI_MODEL_EXTRACT || '',
      ask: env.AI_MODEL_ASK || '',
      embedding: env.AI_MODEL_EMBEDDING || 'gemini-embedding-001'
    },
    embeddingDimensions: num(env, 'AI_EMBEDDING_DIMENSIONS', 768, 64, 3072),
    taskTier: { explain: 'main', brief: 'main', translate: 'fast', extract: 'fast', ask: 'main' },
    limits: {
      dailyCalls: num(env, 'AI_DAILY_CALL_LIMIT', 2000, 1, 1e7),
      perIpPerMinute: num(env, 'AI_PER_IP_PER_MINUTE', 30, 1, 1000),
      timeoutMs: num(env, 'AI_TIMEOUT_MS', 20000, 1000, 120000),
      maxOutputTokens: num(env, 'AI_MAX_OUTPUT_TOKENS', 1200, 64, 65536),
      maxInputChars: num(env, 'AI_MAX_INPUT_CHARS', 4000, 100, 100000)
    }
  };
  if (provider === 'vertex' && !ai.project) throw new Error('AI_PROVIDER=vertex needs GOOGLE_CLOUD_PROJECT.');
  if (provider === 'gemini_api' && !ai.apiKey) throw new Error('AI_PROVIDER=gemini_api needs GEMINI_API_KEY.');
  return {
    port: num(env, 'PORT', 3000, 1, 65535),
    // 127.0.0.1 locally. Containers must listen on 0.0.0.0 (set HOST) to be reachable.
    host: env.HOST || '127.0.0.1',
    // Only when running behind a load balancer you control (Cloud Run, a GCP load balancer): use X-Forwarded-For for rate limits.
    trustProxy: bool(env.TRUST_PROXY, false),
    baseUrl: env.PUBLIC_BASE_URL || '',
    web: {
      // The only external hosts the page may load content from: map tiles. 'none' turns the basemaps off entirely.
      mapHosts: env.WEB_MAP_HOSTS === 'none' ? [] : checkHosts(list(env.WEB_MAP_HOSTS, ['https://server.arcgisonline.com', 'https://*.tile.opentopomap.org']))
    },
    timeZone: env.DEFAULT_TIME_ZONE || 'UTC',
    languages: list(env.PUBLIC_LANGUAGES, ['en', 'hi', 'kn', 'ja']),
    ai,
    live: {
      // Off by default: voice answers are spoken before they can be checked, and public voice goes to a model.
      enabled: bool(env.LIVE_ENABLED, false),
      maxSeconds: num(env, 'LIVE_MAX_SECONDS', 600, 30, 900),
      idleSeconds: num(env, 'LIVE_IDLE_SECONDS', 60, 10, 600),
      maxPerIp: num(env, 'LIVE_MAX_PER_IP', 2, 1, 20),
      maxTotal: num(env, 'LIVE_MAX_TOTAL', 20, 1, 500)
    },
    routes: {
      provider: oneOf('ROUTES_PROVIDER', (env.ROUTES_PROVIDER || 'plans').toLowerCase(), ['plans', 'google']),
      apiKey: env.GOOGLE_MAPS_API_KEY || '',
      matchMeters: num(env, 'ROUTES_MATCH_METERS', 120, 10, 2000)
    },
    changes: {
      maxLookbackHours: num(env, 'CHANGES_MAX_LOOKBACK_HOURS', 72, 1, 720),
      numericMinPct: num(env, 'CHANGES_NUMERIC_MIN_PCT', 2, 0, 100)
    },
    silence: {
      factor: num(env, 'SILENCE_FACTOR', 3, 1, 20),
      defaultSeconds: num(env, 'SILENCE_DEFAULT_SECONDS', 21600, 60, 2592000),
      limit: num(env, 'SILENCE_LIMIT', 20, 1, 100)
    },
    cards: {
      maxItems: num(env, 'CARD_MAX_ITEMS', 6, 1, 12),
      roundMinutes: num(env, 'CARD_ROUND_MINUTES', 5, 1, 60),
      perIpPerHour: num(env, 'CARD_PER_IP_PER_HOUR', 20, 1, 1000)
    },
    // The analyst views over evidence age: heat map, source timeline, decay curves.
    insight: {
      buckets: num(env, 'INSIGHT_HEATMAP_BUCKETS', 48, 6, 200),
      maxBuckets: 200,
      maxRows: num(env, 'INSIGHT_MAX_REPORTS', 20000, 100, 200000),
      // The level of agreement a freshness limit should correspond to ("after the limit, about this share of states still hold").
      targetAgreement: num(env, 'INSIGHT_TARGET_AGREEMENT', 0.9, 0.5, 0.99),
      minBinPairs: num(env, 'INSIGHT_MIN_BIN_PAIRS', 10, 2, 1000),
      maxGapHours: num(env, 'INSIGHT_MAX_GAP_HOURS', 24, 1, 720)
    },
    places: {
      maxKeys: num(env, 'PLACES_MAX_KEYS', 20, 1, 50),
      refreshSeconds: num(env, 'PUBLIC_REFRESH_SECONDS', 120, 30, 3600)
    }
  };
}

const present = v => (v ? '(set)' : '(not set)');
// Safe to log or return to a browser: no secrets.
export function describe(cfg) {
  return {
    ai: {
      provider: cfg.ai.provider, location: cfg.ai.location, liveLocation: cfg.ai.liveLocation, project: cfg.ai.project || '(not set)',
      apiKey: present(cfg.ai.apiKey), sendUserContent: cfg.ai.sendUserContent, explainMode: cfg.ai.explainMode,
      models: Object.fromEntries(Object.entries(cfg.ai.models).filter(([, v]) => v))
    },
    live: { enabled: cfg.live.enabled, model: cfg.ai.models.live },
    routes: { provider: cfg.routes.provider, apiKey: present(cfg.routes.apiKey) },
    mapHosts: cfg.web.mapHosts, languages: cfg.languages, timeZone: cfg.timeZone, baseUrl: cfg.baseUrl || '(derived from request)'
  };
}
