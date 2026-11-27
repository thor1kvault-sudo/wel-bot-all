'use strict';

const { PermissionsBitField } = require('discord.js');
const { getAntiNukeConfig } = require('./antiNukeConfig');
const { dispatchSecurityLog, recordSecurityIncident } = require('../shared/securityLogger');
const { redactSecrets } = require('../../utils/helpers');

/**
 * Safe AntiNuke Auto Recovery Engine.
 * Restores deleted/modified resources strictly where Discord API permissions
 * and captured pre-change state allow. Never fabricates unexposed Discord data.
 */
async function attemptAutoRecovery(guild, eventKey, snapshot = null) {
  if (!guild?.id || !eventKey) {
    return { attempted: false, restored: false, reason: 'Invalid guild or event' };
  }

  const cfg = getAntiNukeConfig(guild.id, guild.name);
  if (!cfg.enabled || !cfg.modules?.autoRecovery) {
    return { attempted: false, restored: false, reason: 'Auto Recovery is disabled' };
  }

  if (!snapshot || typeof snapshot !== 'object') {
    return { attempted: false, restored: false, reason: 'No pre-event snapshot available for recovery' };
  }

  const me = guild.members?.me;
  if (!me) {
    return { attempted: false, restored: false, reason: 'Bot member context unavailable' };
  }

  let restored = false;
  let summary = '';

  try {
    if (eventKey === 'channelDelete') {
      if (!me.permissions?.has?.(PermissionsBitField.Flags.ManageChannels)) {
        summary = 'Skipped: Bot lacks ManageChannels permission';
      } else if (typeof guild.channels?.create === 'function') {
        const created = await guild.channels.create({
          name: snapshot.name || 'restored-channel',
          type: snapshot.type,
          parent: snapshot.parentId || null,
          topic: snapshot.topic || undefined,
          nsfw: Boolean(snapshot.nsfw),
          rateLimitPerUser: snapshot.rateLimitPerUser || 0,
          permissionOverwrites: Array.isArray(snapshot.permissionOverwrites) ? snapshot.permissionOverwrites : undefined,
          reason: 'THOR APEX AntiNuke Auto Recovery',
        });
        restored = Boolean(created);
        summary = `Restored channel #${created?.name || snapshot.name}`;
      }
    } else if (eventKey === 'roleDelete') {
      if (!me.permissions?.has?.(PermissionsBitField.Flags.ManageRoles)) {
        summary = 'Skipped: Bot lacks ManageRoles permission';
      } else if (typeof guild.roles?.create === 'function') {
        const created = await guild.roles.create({
          name: snapshot.name || 'Restored Role',
          color: snapshot.color ?? undefined,
          hoist: Boolean(snapshot.hoist),
          mentionable: Boolean(snapshot.mentionable),
          permissions: snapshot.permissions ?? 0n,
          reason: 'THOR APEX AntiNuke Auto Recovery',
        });
        restored = Boolean(created);
        summary = `Restored role "${created?.name || snapshot.name}"`;
      }
    } else if (eventKey === 'guildUpdate') {
      if (!me.permissions?.has?.(PermissionsBitField.Flags.ManageGuild)) {
        summary = 'Skipped: Bot lacks ManageGuild permission';
      } else if (typeof guild.edit === 'function' && snapshot.name && guild.name !== snapshot.name) {
        await guild.edit({ name: snapshot.name, reason: 'THOR APEX AntiNuke Auto Recovery' });
        restored = true;
        summary = `Restored server name to "${snapshot.name}"`;
      } else {
        summary = 'No recoverable guild setting delta detected';
      }
    } else if (eventKey === 'webhookDelete') {
      if (!me.permissions?.has?.(PermissionsBitField.Flags.ManageWebhooks)) {
        summary = 'Skipped: Bot lacks ManageWebhooks permission';
      } else if (snapshot.channel && typeof snapshot.channel.createWebhook === 'function') {
        await snapshot.channel.createWebhook({
          name: snapshot.name || 'Restored Webhook',
          reason: 'THOR APEX AntiNuke Auto Recovery (note: Discord generates a new webhook token)',
        });
        restored = true;
        summary = `Recreated webhook "${snapshot.name || 'Restored Webhook'}" (new Discord token issued)`;
      } else {
        summary = 'Skipped: Original channel unavailable for webhook recreation';
      }
    } else if (eventKey === 'emojiDelete') {
      if (!me.permissions?.has?.(PermissionsBitField.Flags.ManageGuildExpressions)) {
        summary = 'Skipped: Bot lacks ManageGuildExpressions permission';
      } else if (snapshot.url && typeof guild.emojis?.create === 'function') {
        await guild.emojis.create({
          attachment: snapshot.url,
          name: snapshot.name || 'restored_emoji',
          reason: 'THOR APEX AntiNuke Auto Recovery',
        });
        restored = true;
        summary = `Restored emoji :${snapshot.name}: from original asset URL`;
      } else {
        summary = 'Skipped: Original emoji asset URL not available';
      }
    } else if (eventKey === 'stickerDelete') {
      if (!me.permissions?.has?.(PermissionsBitField.Flags.ManageGuildExpressions)) {
        summary = 'Skipped: Bot lacks ManageGuildExpressions permission';
      } else if (snapshot.url && typeof guild.stickers?.create === 'function') {
        await guild.stickers.create({
          file: snapshot.url,
          name: snapshot.name || 'restored_sticker',
          tags: snapshot.tags || 'restored',
          reason: 'THOR APEX AntiNuke Auto Recovery',
        });
        restored = true;
        summary = `Restored sticker "${snapshot.name}" from original asset URL`;
      } else {
        summary = 'Skipped: Original sticker asset URL not available';
      }
    } else {
      summary = `Auto recovery not applicable for ${eventKey} (Discord does not expose reversible payload)`;
    }
  } catch (err) {
    summary = `Recovery failed: ${redactSecrets(err?.message || String(err))}`;
  }

  recordSecurityIncident(guild, {
    system: 'antiNukeRecovery',
    eventKey,
    success: restored,
    result: summary,
  });

  dispatchSecurityLog(guild, 'antiNuke', {
    title: restored ? 'ANTINUKE AUTO RECOVERY COMPLETED' : 'ANTINUKE AUTO RECOVERY REPORT',
    severity: restored ? 'success' : 'warning',
    description: `**Event:** \`${eventKey}\`\n**Outcome:** ${summary}`,
  });

  return { attempted: true, restored, reason: summary };
}

module.exports = {
  attemptAutoRecovery,
};
