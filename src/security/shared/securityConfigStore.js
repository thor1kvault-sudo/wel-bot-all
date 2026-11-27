'use strict';

const { getGuildConfig, saveGuildConfig, saveGuildConfigAsync } = require('../../config/guildConfig');

/**
 * Safe per-guild configuration accessor that preserves all unrelated guild fields
 * while guaranteeing normalized sections for AntiNuke and AutoMod.
 */
function getSecuritySection(guildId, sectionKey, defaultsFactory, guildName = '') {
  const cfg = getGuildConfig(guildId, guildName);
  const defaults = defaultsFactory();
  if (!cfg[sectionKey] || typeof cfg[sectionKey] !== 'object') {
    cfg[sectionKey] = defaults;
    saveGuildConfig(guildId, cfg);
    return cfg[sectionKey];
  }
  // Non-destructive shallow+nested merge for missing keys
  const target = cfg[sectionKey];
  let mutated = false;
  for (const [k, v] of Object.entries(defaults)) {
    if (target[k] === undefined) {
      target[k] = v;
      mutated = true;
    } else if (v && typeof v === 'object' && !Array.isArray(v) && typeof target[k] === 'object' && !Array.isArray(target[k])) {
      for (const [nk, nv] of Object.entries(v)) {
        if (target[k][nk] === undefined) {
          target[k][nk] = nv;
          mutated = true;
        }
      }
    }
  }
  if (mutated) saveGuildConfigAsync(guildId, cfg);
  return target;
}

function saveSecuritySection(guildId, sectionKey, value, { immediate = true } = {}) {
  const cfg = getGuildConfig(guildId);
  cfg[sectionKey] = value;
  if (immediate) saveGuildConfig(guildId, cfg);
  else saveGuildConfigAsync(guildId, cfg);
  return value;
}

module.exports = {
  getSecuritySection,
  saveSecuritySection,
};
