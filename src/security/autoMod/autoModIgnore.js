'use strict';

const { getAutoModConfig, saveAutoModConfig } = require('./autoModConfig');

/**
 * Checks whether a channel or member's roles are ignored by AutoMod.
 * NOTE: AutoMod ignore rules NEVER disable AntiNuke.
 */
function isAutoModIgnored(guildId, channelId, member = null) {
  if (!guildId) return false;
  const cfg = getAutoModConfig(guildId);
  if (channelId && cfg.ignore.channels.includes(channelId)) return true;
  if (member?.roles?.cache && cfg.ignore.roles.length > 0) {
    if (typeof member.roles.cache.some === 'function') {
      if (member.roles.cache.some(r => cfg.ignore.roles.includes(r.id))) return true;
    } else if (typeof member.roles.cache.keys === 'function') {
      for (const rId of member.roles.cache.keys()) {
        if (cfg.ignore.roles.includes(rId)) return true;
      }
    }
  }
  return false;
}

function addIgnoredChannel(guildId, channelId) {
  const cfg = getAutoModConfig(guildId);
  if (cfg.ignore.channels.includes(channelId)) {
    return { ok: false, duplicate: true, reason: `<#${channelId}> is already ignored by AutoMod.` };
  }
  cfg.ignore.channels.push(channelId);
  saveAutoModConfig(guildId, cfg);
  return { ok: true, channels: [...cfg.ignore.channels] };
}

function removeIgnoredChannel(guildId, channelId) {
  const cfg = getAutoModConfig(guildId);
  const before = cfg.ignore.channels.length;
  cfg.ignore.channels = cfg.ignore.channels.filter(id => id !== channelId);
  if (cfg.ignore.channels.length === before) {
    return { ok: false, notFound: true, reason: `<#${channelId}> is not in the AutoMod ignore list.` };
  }
  saveAutoModConfig(guildId, cfg);
  return { ok: true, channels: [...cfg.ignore.channels] };
}

function addIgnoredRole(guildId, roleId) {
  const cfg = getAutoModConfig(guildId);
  if (cfg.ignore.roles.includes(roleId)) {
    return { ok: false, duplicate: true, reason: `<@&${roleId}> is already ignored by AutoMod.` };
  }
  cfg.ignore.roles.push(roleId);
  saveAutoModConfig(guildId, cfg);
  return { ok: true, roles: [...cfg.ignore.roles] };
}

function removeIgnoredRole(guildId, roleId) {
  const cfg = getAutoModConfig(guildId);
  const before = cfg.ignore.roles.length;
  cfg.ignore.roles = cfg.ignore.roles.filter(id => id !== roleId);
  if (cfg.ignore.roles.length === before) {
    return { ok: false, notFound: true, reason: `<@&${roleId}> is not in the AutoMod ignore list.` };
  }
  saveAutoModConfig(guildId, cfg);
  return { ok: true, roles: [...cfg.ignore.roles] };
}

function resetAutoModIgnores(guildId) {
  const cfg = getAutoModConfig(guildId);
  cfg.ignore = { channels: [], roles: [] };
  saveAutoModConfig(guildId, cfg);
  return { ok: true };
}

function listAutoModIgnores(guildId) {
  const cfg = getAutoModConfig(guildId);
  return {
    channels: [...cfg.ignore.channels],
    roles: [...cfg.ignore.roles],
  };
}

module.exports = {
  isAutoModIgnored,
  addIgnoredChannel,
  removeIgnoredChannel,
  addIgnoredRole,
  removeIgnoredRole,
  resetAutoModIgnores,
  listAutoModIgnores,
};
