'use strict';

const { getAntiNukeConfig, saveAntiNukeConfig } = require('./antiNukeConfig');
const { isImmuneActor } = require('../shared/securityPermissions');

/**
 * Checks whether a user or bot is explicitly whitelisted for AntiNuke.
 * Never automatically trusts arbitrary bots.
 */
function isAntiNukeWhitelisted(guild, userId, isBot = false) {
  if (!guild?.id || !userId) return false;
  if (isImmuneActor(guild, userId)) return true;
  const cfg = getAntiNukeConfig(guild.id, guild.name);
  if (isBot) {
    return cfg.whitelist.bots.includes(userId);
  }
  return cfg.whitelist.users.includes(userId) || cfg.whitelist.bots.includes(userId);
}

function addAntiNukeWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !targetId) return { ok: false, reason: 'Invalid guild or target ID' };
  const cfg = getAntiNukeConfig(guildId);
  const bucket = type === 'bot' ? cfg.whitelist.bots : cfg.whitelist.users;
  if (bucket.includes(targetId)) {
    return { ok: false, duplicate: true, reason: `ID \`${targetId}\` is already in the AntiNuke ${type} whitelist.` };
  }
  bucket.push(targetId);
  saveAntiNukeConfig(guildId, cfg);
  return { ok: true, count: bucket.length, config: cfg };
}

function removeAntiNukeWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !targetId) return { ok: false, reason: 'Invalid guild or target ID' };
  const cfg = getAntiNukeConfig(guildId);
  const key = type === 'bot' ? 'bots' : 'users';
  const before = cfg.whitelist[key].length;
  cfg.whitelist[key] = cfg.whitelist[key].filter(id => id !== targetId);
  if (cfg.whitelist[key].length === before) {
    return { ok: false, notFound: true, reason: `ID \`${targetId}\` was not found in the AntiNuke ${type} whitelist.` };
  }
  saveAntiNukeConfig(guildId, cfg);
  return { ok: true, count: cfg.whitelist[key].length, config: cfg };
}

function listAntiNukeWhitelist(guildId) {
  const cfg = getAntiNukeConfig(guildId);
  return {
    users: [...cfg.whitelist.users],
    bots: [...cfg.whitelist.bots],
    total: cfg.whitelist.users.length + cfg.whitelist.bots.length,
  };
}

module.exports = {
  isAntiNukeWhitelisted,
  addAntiNukeWhitelist,
  removeAntiNukeWhitelist,
  listAntiNukeWhitelist,
};
