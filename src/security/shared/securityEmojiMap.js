'use strict';

/**
 * THOR APEX — Central Configurable Security Emoji Map
 *
 * Uses guaranteed-valid Unicode emojis by default.
 * Supports optional custom guild/bot emoji IDs via `process.env.THOR_CUSTOM_EMOJIS`
 * (JSON map of key -> "<:name:id>" or "<a:name:id>" or snowflake ID) or per-guild config.
 * Never invents custom emoji IDs; always validates and falls back to Unicode.
 */

/**
 * Verified THOR APEX Discord Application Emojis (Application ID: 1554626865958887444).
 * Fetched directly from Discord's /applications/{id}/emojis endpoint.
 * Application emojis are globally usable by THOR APEX in every server.
 * Optional overrides can still be supplied via `process.env.THOR_CUSTOM_EMOJIS`.
 */
const THOR_APPLICATION_EMOJIS = Object.freeze({
  enabled:  '<a:online:1575852411627774094>',
  disabled: '<a:red_dot:1575852430006948023>',
  locked:   '<a:881980whitecrown:1571146070497435778>',
  shield:   '<a:Security:1575852288797442149>',
  settings: '<a:arrow_switch:1575852737038647396>',
  warning:  '<a:warning:1575852448495697930>',
  refresh:  '<a:arrow_loop:1575852661930987530>',
  list:     '<a:diamond:1575852342123827281>',
  confirm:  '<a:green_tick:1575852365272322058>',
  cancel:   '<a:arrow_reddotdown:1575852692486619206>',
  trash:    '<a:arrow_reddotdown:1575852692486619206>',
  punish:   '<a:siren:1575852442954768435>',
  ban:      '<a:Red_siren:1575852432871915670>',
  kick:     '<a:lightning:1575852389351686266>',
  timeout:  '<a:Loading:1575852396226019360>',
  previous: '<a:l_arrow:1575852380916813864>',
  prev:     '<a:l_arrow:1575852380916813864>',
  next:     '<a:r_arrow:1575852424285913138>',
  diamond:  '<a:diamond:1575852342123827281>',
  selected: '<a:arrow_goright:1575852605601484930>',
  verified: '<a:verif:1575852232761540808>',
});

const THOR_APPLICATION_EMOJI_IDS = new Set(
  Object.values(THOR_APPLICATION_EMOJIS)
    .map(tag => tag.match(/^<a?:[a-zA-Z0-9_]{2,32}:(\d{17,20})>$/)?.[1])
    .filter(Boolean)
);

// Runtime Discord.js v14 Application Emoji Manager state
const runtimeAppEmojiCache = new Map(); // Map<emojiId, { id, name, animated }>
const reportedMissingEmojis = new Set();
const appEmojiState = {
  fetched: false,
  failed: false,
  error: null,
  missing: [],
  inFlight: null,
};

function resetApplicationEmojiState() {
  runtimeAppEmojiCache.clear();
  reportedMissingEmojis.clear();
  appEmojiState.fetched = false;
  appEmojiState.failed = false;
  appEmojiState.error = null;
  appEmojiState.missing = [];
  appEmojiState.inFlight = null;
}

/**
 * Fetches all Discord Application Emojis via Discord.js v14 ApplicationEmojiManager
 * (`client.application.emojis.fetch()`), caches them, and audits all mapped THOR APEX emojis.
 * Never throws or crashes bot startup on fetch failure.
 */
async function initApplicationEmojis(client) {
  if (!client?.application?.emojis?.fetch) {
    appEmojiState.failed = true;
    appEmojiState.error = 'client.application.emojis.fetch unavailable';
    return getApplicationEmojiDiagnostics();
  }

  try {
    const fetchedCollection = await client.application.emojis.fetch();
    runtimeAppEmojiCache.clear();

    const entries = typeof fetchedCollection?.values === 'function'
      ? Array.from(fetchedCollection.values())
      : Array.isArray(fetchedCollection)
        ? fetchedCollection
        : [];

    for (const emoji of entries) {
      if (emoji?.id && emoji?.name) {
        runtimeAppEmojiCache.set(String(emoji.id), {
          id: String(emoji.id),
          name: String(emoji.name),
          animated: Boolean(emoji.animated),
        });
      }
    }

    // Audit every mapped emoji against the fetched application emoji cache
    const missing = [];
    for (const [key, tag] of Object.entries(THOR_APPLICATION_EMOJIS)) {
      const m = tag.match(/^<(a?):([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/);
      if (!m) continue;
      const [, , name, id] = m;
      const live = runtimeAppEmojiCache.get(id) || client.application.emojis.cache?.get?.(id);
      if (!live) {
        missing.push({ key, name, id });
      }
    }

    appEmojiState.fetched = true;
    appEmojiState.failed = false;
    appEmojiState.error = null;
    appEmojiState.missing = missing;

    if (missing.length > 0) {
      const summary = missing.map(m => `${m.key} (${m.name}:${m.id})`).join(', ');
      console.warn(`[SecurityEmojiMap] ${missing.length} mapped application emoji(s) unavailable in bot cache: ${summary}`);
    } else {
      console.log(`[SecurityEmojiMap] Loaded ${runtimeAppEmojiCache.size} application emojis; all mapped THOR APEX emojis verified.`);
    }
  } catch (err) {
    appEmojiState.fetched = false;
    appEmojiState.failed = true;
    appEmojiState.error = err?.message || String(err);
    console.warn(`[SecurityEmojiMap] Failed to fetch application emojis (continuing with text-only fallback where unavailable): ${appEmojiState.error}`);
  }

  return getApplicationEmojiDiagnostics();
}

/**
 * Ensures application emojis have been fetched (or attempted) before rendering security panels.
 * Deduplicates concurrent calls and never throws.
 */
async function ensureApplicationEmojisLoaded(client) {
  if (appEmojiState.fetched || appEmojiState.failed) {
    return getApplicationEmojiDiagnostics();
  }
  if (!client?.application?.emojis?.fetch) {
    return getApplicationEmojiDiagnostics();
  }
  if (!appEmojiState.inFlight) {
    appEmojiState.inFlight = initApplicationEmojis(client).finally(() => {
      appEmojiState.inFlight = null;
    });
  }
  return appEmojiState.inFlight;
}

function getApplicationEmojiDiagnostics() {
  const mappedCount = Object.keys(THOR_APPLICATION_EMOJIS).length;
  return {
    fetched: appEmojiState.fetched,
    failed: appEmojiState.failed,
    error: appEmojiState.error,
    cachedCount: runtimeAppEmojiCache.size,
    mappedCount,
    resolvedCount: appEmojiState.fetched ? mappedCount - appEmojiState.missing.length : 0,
    missing: [...appEmojiState.missing],
  };
}

const DEFAULT_UNICODE_EMOJIS = Object.freeze({
  enabled:  '🟢',
  disabled: '🔴',
  locked:   '🔒',
  shield:   '🛡️',
  settings: '⚙️',
  warning:  '⚠️',
  refresh:  '🔄',
  list:     '📋',
  confirm:  '✅',
  cancel:   '❌',
  trash:    '🗑️',
  punish:   '⚖️',
  ban:      '🔨',
  kick:     '👢',
  timeout:  '⏳',
  prev:     '◀️',
  next:     '▶️',
  diamond:  '💠',
});

const CUSTOM_EMOJI_TAG_RE = /^<(a?):([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/;
const SNOWFLAKE_RE = /^\d{17,20}$/;

function parseEnvCustomEmojis() {
  const raw = process.env.THOR_CUSTOM_EMOJIS;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (_) {
    return {};
  }
}

/**
 * Validates a custom emoji entry (tag or snowflake) and checks guild/client availability if provided.
 */
function validateCustomEmoji(entry, guild = null) {
  if (!entry || typeof entry !== 'string') return { valid: false, id: null, rendered: null };
  const trimmed = entry.trim();

  let id = null;
  let rendered = null;
  const tagMatch = trimmed.match(CUSTOM_EMOJI_TAG_RE);
  if (tagMatch) {
    id = tagMatch[3];
    rendered = trimmed;
  } else if (SNOWFLAKE_RE.test(trimmed)) {
    id = trimmed;
  } else {
    return { valid: false, id: null, rendered: null };
  }

  // Resolve from runtime application emoji cache, Discord.js application cache, client cache, or guild cache
  const liveFound =
    runtimeAppEmojiCache.get(id) ||
    guild?.client?.application?.emojis?.cache?.get?.(id) ||
    guild?.emojis?.cache?.get?.(id) ||
    guild?.client?.emojis?.cache?.get?.(id) ||
    null;

  if (liveFound) {
    return {
      valid: true,
      id: liveFound.id,
      rendered: `<${liveFound.animated ? 'a' : ''}:${liveFound.name}:${liveFound.id}>`,
      componentEmoji: { id: liveFound.id, name: liveFound.name, animated: Boolean(liveFound.animated) },
    };
  }

  // If application emojis were already fetched (or failed to fetch), do not pretend a missing emoji exists
  if (appEmojiState.fetched || appEmojiState.failed) {
    return {
      valid: false,
      id,
      name: tagMatch ? tagMatch[2] : null,
      rendered: null,
      reason: appEmojiState.failed
        ? 'Application emoji fetch failed and emoji not in live cache'
        : 'Custom emoji ID not found in fetched application, client, or guild cache',
    };
  }

  // Before startup fetch (e.g. offline unit tests without live client), accept verified application emoji tags
  if (tagMatch && THOR_APPLICATION_EMOJI_IDS.has(id)) {
    return {
      valid: true,
      id,
      rendered,
      componentEmoji: { id, name: tagMatch[2], animated: Boolean(tagMatch[1]) },
    };
  }

  if (guild) {
    return {
      valid: false,
      id,
      name: tagMatch ? tagMatch[2] : null,
      rendered: null,
      reason: 'Custom emoji ID not found in guild, client, or application cache',
    };
  }

  // Without live guild context, only accept fully-formed tags for validation
  return tagMatch
    ? { valid: true, id, rendered, componentEmoji: { id, name: tagMatch[2], animated: Boolean(tagMatch[1]) } }
    : { valid: false, id, rendered: null, reason: 'Snowflake requires live cache to resolve name' };
}

/**
 * Resolves the emoji for a given UI key, preferring validated custom emojis and falling back to Unicode.
 */
function getSecurityEmoji(key, guild = null, { forComponent = false, customMap = null } = {}) {
  const fallback = DEFAULT_UNICODE_EMOJIS[key] || '💠';
  const envMap = parseEnvCustomEmojis();
  const candidate = (customMap && customMap[key]) || envMap[key] || null;

  if (candidate) {
    const check = validateCustomEmoji(candidate, guild);
    if (check.valid) {
      return forComponent ? check.componentEmoji : check.rendered;
    }
  }
  return fallback;
}

/**
 * Resolves ONLY a validated custom bot/guild emoji for a given UI key.
 * Priority: explicit customMap -> process.env.THOR_CUSTOM_EMOJIS -> verified THOR_APPLICATION_EMOJIS.
 * Strictly NEVER falls back to Unicode or default Discord emojis.
 * Returns `null` when missing, explicitly disabled, or unavailable.
 */
function getStrictCustomEmoji(key, guild = null, { forComponent = false, customMap = null } = {}) {
  if (!key || typeof key !== 'string') return null;
  const envMap = parseEnvCustomEmojis();
  let candidate;
  if (customMap && Object.prototype.hasOwnProperty.call(customMap, key)) {
    candidate = customMap[key];
  } else if (Object.prototype.hasOwnProperty.call(envMap, key)) {
    candidate = envMap[key];
  } else if (customMap === null) {
    candidate = THOR_APPLICATION_EMOJIS[key] || null;
  } else {
    candidate = null;
  }
  if (!candidate) return null;

  const check = validateCustomEmoji(candidate, guild);
  if (!check.valid) {
    const reportKey = `${key}:${check.name || candidate}`;
    if (!reportedMissingEmojis.has(reportKey)) {
      reportedMissingEmojis.add(reportKey);
      console.warn(`[SecurityEmojiMap] Unavailable custom emoji "${key}" (${check.name || candidate}): ${check.reason || 'not found'} — using text-only label.`);
    }
    return null;
  }
  return forComponent ? check.componentEmoji : check.rendered;
}

/**
 * Prefixes text with a validated custom emoji when available; otherwise returns text-only.
 */
function formatStrictEmojiText(key, text, guild = null, { customMap = null } = {}) {
  const emoji = getStrictCustomEmoji(key, guild, { forComponent: false, customMap });
  return emoji ? `${emoji} ${text}` : String(text);
}

/**
 * Applies a validated custom emoji to a Discord ButtonBuilder only if available.
 * Leaves the button text-only when no custom emoji is configured.
 */
function applyStrictButtonEmoji(button, key, guild = null, { customMap = null } = {}) {
  const emoji = getStrictCustomEmoji(key, guild, { forComponent: true, customMap });
  if (emoji && button && typeof button.setEmoji === 'function') {
    button.setEmoji(emoji);
  }
  return button;
}

/**
 * Attaches a validated custom emoji to a select menu option object only if available.
 * Omits the `emoji` property completely when no custom emoji is configured.
 */
function withStrictOptionEmoji(option, key, guild = null, { customMap = null } = {}) {
  const emoji = getStrictCustomEmoji(key, guild, { forComponent: true, customMap });
  if (!emoji) return { ...option };
  return { ...option, emoji };
}

/**
 * Returns all currently configured and valid custom emojis (never invents IDs).
 */
function getConfiguredCustomEmojis(guild = null, customMap = null) {
  const envMap = parseEnvCustomEmojis();
  const merged = customMap !== null
    ? { ...customMap }
    : { ...THOR_APPLICATION_EMOJIS, ...envMap };
  const resolved = {};
  for (const [key, value] of Object.entries(merged)) {
    const check = validateCustomEmoji(value, guild);
    if (check.valid) {
      resolved[key] = {
        id: check.id,
        name: check.componentEmoji.name,
        animated: check.componentEmoji.animated,
        rendered: check.rendered,
      };
    }
  }
  return resolved;
}

/**
 * Reports honest custom emoji configuration status (configured count vs fallback count).
 */
function getEmojiConfigStatus(guild = null, customMap = null) {
  const envMap = parseEnvCustomEmojis();
  const merged = { ...envMap, ...(customMap || {}) };
  let validCustom = 0;
  let invalidCustom = 0;
  for (const key of Object.keys(DEFAULT_UNICODE_EMOJIS)) {
    if (merged[key]) {
      const res = validateCustomEmoji(merged[key], guild);
      if (res.valid) validCustom++;
      else invalidCustom++;
    }
  }
  return {
    totalSlots: Object.keys(DEFAULT_UNICODE_EMOJIS).length,
    customConfigured: validCustom,
    customInvalid: invalidCustom,
    usingUnicodeFallback: Object.keys(DEFAULT_UNICODE_EMOJIS).length - validCustom,
  };
}

module.exports = {
  THOR_APPLICATION_EMOJIS,
  DEFAULT_UNICODE_EMOJIS,
  initApplicationEmojis,
  ensureApplicationEmojisLoaded,
  getApplicationEmojiDiagnostics,
  resetApplicationEmojiState,
  validateCustomEmoji,
  getSecurityEmoji,
  getStrictCustomEmoji,
  formatStrictEmojiText,
  applyStrictButtonEmoji,
  withStrictOptionEmoji,
  getConfiguredCustomEmojis,
  getEmojiConfigStatus,
};
