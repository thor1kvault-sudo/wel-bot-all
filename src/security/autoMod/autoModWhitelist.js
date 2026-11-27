'use strict';

const { getAutoModConfig, saveAutoModConfig } = require('./autoModConfig');
const { isImmuneActor } = require('../shared/securityPermissions');

function isAutoModWhitelisted(guild, userId, isBot = false) {
  if (!guild?.id || !userId) return false;
  if (isImmuneActor(guild, userId)) return true;
  const cfg = getAutoModConfig(guild.id, guild.name);
  if (isBot) return cfg.whitelist.bots.includes(userId);
  return cfg.whitelist.users.includes(userId) || cfg.whitelist.bots.includes(userId);
}

function addAutoModWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !targetId) return { ok: false, reason: 'Invalid guild or target ID' };
  const cfg = getAutoModConfig(guildId);
  const key = type === 'bot' ? 'bots' : 'users';
  if (cfg.whitelist[key].includes(targetId)) {
    return { ok: false, duplicate: true, reason: `ID \`${targetId}\` is already in the AutoMod ${type} whitelist.` };
  }
  cfg.whitelist[key].push(targetId);
  saveAutoModConfig(guildId, cfg);
  return { ok: true, count: cfg.whitelist[key].length, config: cfg };
}

function removeAutoModWhitelist(guildId, targetId, type = 'user') {
  if (!guildId || !targetId) return { ok: false, reason: 'Invalid guild or target ID' };
  const cfg = getAutoModConfig(guildId);
  const key = type === 'bot' ? 'bots' : 'users';
  const before = cfg.whitelist[key].length;
  cfg.whitelist[key] = cfg.whitelist[key].filter(id => id !== targetId);
  if (cfg.whitelist[key].length === before) {
    return { ok: false, notFound: true, reason: `ID \`${targetId}\` was not found in the AutoMod ${type} whitelist.` };
  }
  saveAutoModConfig(guildId, cfg);
  return { ok: true, count: cfg.whitelist[key].length, config: cfg };
}

function listAutoModWhitelist(guildId) {
  const cfg = getAutoModConfig(guildId);
  return {
    users: [...cfg.whitelist.users],
    bots: [...cfg.whitelist.bots],
    total: cfg.whitelist.users.length + cfg.whitelist.bots.length,
  };
}

module.exports = {
  isAutoModWhitelisted,
  addAutoModWhitelist,
  removeAutoModWhitelist,
  listAutoModWhitelist,
};
