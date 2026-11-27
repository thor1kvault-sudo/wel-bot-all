'use strict';

/**
 * THOR APEX — Central Configurable Security Emoji Map
 *
 * Uses guaranteed-valid Unicode emojis by default.
 * Supports optional custom guild/bot emoji IDs via `process.env.THOR_CUSTOM_EMOJIS`
 * (JSON map of key -> "<:name:id>" or "<a:name:id>" or snowflake ID) or per-guild config.
 * Never invents custom emoji IDs; always validates and falls back to Unicode.
 */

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

  // If guild/client emoji caches are available, verify the custom emoji actually exists
  if (guild) {
    const found = guild.emojis?.cache?.get?.(id) || guild.client?.emojis?.cache?.get?.(id);
    if (!found) {
      return { valid: false, id, rendered: null, reason: 'Custom emoji ID not found in guild or client cache' };
    }
    return {
      valid: true,
      id: found.id,
      rendered: `<${found.animated ? 'a' : ''}:${found.name}:${found.id}>`,
      componentEmoji: { id: found.id, name: found.name, animated: Boolean(found.animated) },
    };
  }

  // Without live guild context, only accept fully-formed tags for validation
  return tagMatch
    ? { valid: true, id, rendered, componentEmoji: { id, name: tagMatch[2], animated: Boolean(tagMatch[1]) } }
    : { valid: false, id, rendered: null, reason: 'Snowflake requires live guild cache to resolve name' };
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
  DEFAULT_UNICODE_EMOJIS,
  validateCustomEmoji,
  getSecurityEmoji,
  getEmojiConfigStatus,
};
