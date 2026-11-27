'use strict';

const { createSecurityEmbed, THEME_SYMBOLS, THEME_COLORS } = require('../../utils/embedTheme');
const { logAntiNuke, logAutoMod, logSecurity } = require('../../logging/loggerService');
const { getGuildConfig, saveGuildConfigAsync } = require('../../config/guildConfig');
const { redactSecrets } = require('../../utils/helpers');

const MAX_INCIDENTS = 100;

/**
 * Appends a bounded incident record to the guild's JSON configuration.
 */
function recordSecurityIncident(guild, incident) {
  if (!guild?.id || !incident) return;
  try {
    const cfg = getGuildConfig(guild.id, guild.name);
    if (!Array.isArray(cfg.incidents)) cfg.incidents = [];
    cfg.incidents.unshift({
      id: `SEC-${Date.now().toString(36).toUpperCase()}`,
      timestamp: Date.now(),
      ...incident,
    });
    if (cfg.incidents.length > MAX_INCIDENTS) {
      cfg.incidents.length = MAX_INCIDENTS;
    }
    saveGuildConfigAsync(guild.id, cfg);
  } catch (err) {
    console.error(redactSecrets(`[SecurityLogger] Incident record error: ${err?.message || err}`));
  }
}

/**
 * Dispatches a Black Chrome security alert embed to the appropriate log channel.
 */
function dispatchSecurityLog(guild, channelType, { title, description, severity = 'info', fields = [] }) {
  if (!guild) return;
  try {
    const colorMap = {
      critical: THEME_COLORS.DANGER,
      danger: THEME_COLORS.DANGER,
      warning: THEME_COLORS.WARNING,
      success: THEME_COLORS.SUCCESS,
      info: THEME_COLORS.SILVER,
    };
    const embed = createSecurityEmbed(title, `${THEME_SYMBOLS.DIVIDER}\n${description}`, {
      color: colorMap[severity] || THEME_COLORS.SILVER,
      fields,
    });
    if (channelType === 'antiNuke') logAntiNuke(guild, embed);
    else if (channelType === 'autoMod') logAutoMod(guild, embed);
    else logSecurity(guild, embed);
  } catch (err) {
    console.error(redactSecrets(`[SecurityLogger] Dispatch error: ${err?.message || err}`));
  }
}

module.exports = {
  recordSecurityIncident,
  dispatchSecurityLog,
};
