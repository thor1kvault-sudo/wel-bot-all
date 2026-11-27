'use strict';

const { AuditLogEvent, Events } = require('discord.js');
const { handleAntiNukeSecurityEvent } = require('./antiNukeEngine');

/**
 * Authoritative AuditLogEvent -> AntiNuke eventKey mapping for events that Discord
 * exposes through `guildAuditLogEntryCreate` (e.g., MemberPrune, ChannelOverwrite C/U/D,
 * Webhook C/U/D, Integration C/U/D, MemberDisconnect, MemberMove).
 */
const AUDIT_ACTION_TO_EVENT_KEY = Object.freeze({
  [AuditLogEvent.MemberPrune]:            'memberPrune',
  [AuditLogEvent.ChannelOverwriteCreate]: 'channelOverwriteCreate',
  [AuditLogEvent.ChannelOverwriteUpdate]: 'channelOverwriteUpdate',
  [AuditLogEvent.ChannelOverwriteDelete]: 'channelOverwriteDelete',
  [AuditLogEvent.WebhookCreate]:          'webhookCreate',
  [AuditLogEvent.WebhookUpdate]:          'webhookUpdate',
  [AuditLogEvent.WebhookDelete]:          'webhookDelete',
  [AuditLogEvent.IntegrationCreate]:      'integrationUpdate',
  [AuditLogEvent.IntegrationUpdate]:      'integrationUpdate',
  [AuditLogEvent.IntegrationDelete]:      'integrationUpdate',
  [AuditLogEvent.MemberDisconnect]:       'memberVoiceDisconnect',
  [AuditLogEvent.MemberMove]:             'memberVoiceMove',
});

/**
 * Registers all additional Discord.js v14 AntiNuke Gateway listeners that are not
 * already registered in index.js (guaranteeing zero duplicate event listeners).
 */
function registerAntiNukeGatewayListeners(client) {
  if (!client || typeof client.on !== 'function') return;

  // 1. Real-time Audit Log Entry stream (covers MemberPrune, ChannelOverwrites, Webhooks C/U/D, Integrations, Voice Disconnect/Move)
  client.on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
    try {
      if (!entry || !guild) return;
      const eventKey = AUDIT_ACTION_TO_EVENT_KEY[entry.action];
      if (!eventKey) return;
      const executor = entry.executor || (entry.executorId ? { id: entry.executorId } : null);
      if (!executor?.id) return;

      await handleAntiNukeSecurityEvent({
        guild,
        eventKey,
        executor,
        targetId: entry.targetId || entry.target?.id || null,
        details: `Audit log action ${entry.action} (${eventKey})`,
        eventId: `audit_${entry.id}`,
      });
    } catch (_) {}
  });

  // 2. Threads (Create, Delete, Update -> TIMEOUT 3600s)
  client.on(Events.ThreadCreate, async (thread) => {
    try {
      if (!thread?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: thread.guild,
        eventKey: 'threadCreate',
        auditLogType: AuditLogEvent.ThreadCreate,
        targetId: thread.id,
        details: `Thread created: #${thread.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.ThreadDelete, async (thread) => {
    try {
      if (!thread?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: thread.guild,
        eventKey: 'threadDelete',
        auditLogType: AuditLogEvent.ThreadDelete,
        targetId: thread.id,
        details: `Thread deleted: #${thread.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.ThreadUpdate, async (oldThread, newThread) => {
    try {
      if (!newThread?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: newThread.guild,
        eventKey: 'threadUpdate',
        auditLogType: AuditLogEvent.ThreadUpdate,
        targetId: newThread.id,
        details: `Thread updated: #${newThread.name}`,
      });
    } catch (_) {}
  });

  // 3. Discord Native AutoMod Rules (Create, Delete, Update -> TIMEOUT 3600s)
  client.on(Events.AutoModerationRuleCreate, async (rule) => {
    try {
      if (!rule?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: rule.guild,
        eventKey: 'autoModRuleCreate',
        auditLogType: AuditLogEvent.AutoModerationRuleCreate,
        targetId: rule.id,
        details: `AutoMod rule created: ${rule.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.AutoModerationRuleDelete, async (rule) => {
    try {
      if (!rule?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: rule.guild,
        eventKey: 'autoModRuleDelete',
        auditLogType: AuditLogEvent.AutoModerationRuleDelete,
        targetId: rule.id,
        details: `AutoMod rule deleted: ${rule.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.AutoModerationRuleUpdate, async (oldRule, newRule) => {
    try {
      if (!newRule?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: newRule.guild,
        eventKey: 'autoModRuleUpdate',
        auditLogType: AuditLogEvent.AutoModerationRuleUpdate,
        targetId: newRule.id,
        details: `AutoMod rule updated: ${newRule.name}`,
      });
    } catch (_) {}
  });

  // 4. Guild Scheduled Events (Create, Delete, Update -> TIMEOUT 3600s)
  client.on(Events.GuildScheduledEventCreate, async (ev) => {
    try {
      if (!ev?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: ev.guild,
        eventKey: 'scheduledEventCreate',
        auditLogType: AuditLogEvent.GuildScheduledEventCreate,
        targetId: ev.id,
        details: `Scheduled event created: ${ev.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildScheduledEventDelete, async (ev) => {
    try {
      if (!ev?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: ev.guild,
        eventKey: 'scheduledEventDelete',
        auditLogType: AuditLogEvent.GuildScheduledEventDelete,
        targetId: ev.id,
        details: `Scheduled event deleted: ${ev.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildScheduledEventUpdate, async (oldEv, newEv) => {
    try {
      if (!newEv?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: newEv.guild,
        eventKey: 'scheduledEventUpdate',
        auditLogType: AuditLogEvent.GuildScheduledEventUpdate,
        targetId: newEv.id,
        details: `Scheduled event updated: ${newEv.name}`,
      });
    } catch (_) {}
  });

  // 5. Guild Soundboard Sounds (Create, Delete, Update -> TIMEOUT 3600s)
  client.on(Events.GuildSoundboardSoundCreate, async (sound) => {
    try {
      if (!sound?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: sound.guild,
        eventKey: 'soundboardCreate',
        auditLogType: AuditLogEvent.SoundboardSoundCreate,
        targetId: sound.soundId || sound.id,
        details: `Soundboard sound created: ${sound.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildSoundboardSoundDelete, async (sound) => {
    try {
      if (!sound?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: sound.guild,
        eventKey: 'soundboardDelete',
        auditLogType: AuditLogEvent.SoundboardSoundDelete,
        targetId: sound.soundId || sound.id,
        details: `Soundboard sound deleted: ${sound.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildSoundboardSoundUpdate, async (oldSound, newSound) => {
    try {
      if (!newSound?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: newSound.guild,
        eventKey: 'soundboardUpdate',
        auditLogType: AuditLogEvent.SoundboardSoundUpdate,
        targetId: newSound.soundId || newSound.id,
        details: `Soundboard sound updated: ${newSound.name}`,
      });
    } catch (_) {}
  });

  // 6. Emoji Create/Update & Sticker Create/Update (TIMEOUT 86400s; Delete is already wired with recovery in index.js)
  client.on(Events.GuildEmojiCreate, async (emoji) => {
    try {
      if (!emoji?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: emoji.guild,
        eventKey: 'emojiCreate',
        auditLogType: AuditLogEvent.EmojiCreate,
        targetId: emoji.id,
        details: `Emoji created: :${emoji.name}:`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildEmojiUpdate, async (oldEmoji, newEmoji) => {
    try {
      if (!newEmoji?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: newEmoji.guild,
        eventKey: 'emojiUpdate',
        auditLogType: AuditLogEvent.EmojiUpdate,
        targetId: newEmoji.id,
        details: `Emoji updated: :${newEmoji.name}:`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildStickerCreate, async (sticker) => {
    try {
      if (!sticker?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: sticker.guild,
        eventKey: 'stickerCreate',
        auditLogType: AuditLogEvent.StickerCreate,
        targetId: sticker.id,
        details: `Sticker created: ${sticker.name}`,
      });
    } catch (_) {}
  });

  client.on(Events.GuildStickerUpdate, async (oldSticker, newSticker) => {
    try {
      if (!newSticker?.guild) return;
      await handleAntiNukeSecurityEvent({
        guild: newSticker.guild,
        eventKey: 'stickerUpdate',
        auditLogType: AuditLogEvent.StickerUpdate,
        targetId: newSticker.id,
        details: `Sticker updated: ${newSticker.name}`,
      });
    } catch (_) {}
  });

  // 7. Bulk Message Delete (TIMEOUT 3600s)
  client.on(Events.MessageBulkDelete, async (messages, channel) => {
    try {
      const guild = channel?.guild || messages?.first?.()?.guild;
      if (!guild) return;
      await handleAntiNukeSecurityEvent({
        guild,
        eventKey: 'messageBulkDelete',
        auditLogType: AuditLogEvent.MessageBulkDelete,
        targetId: channel?.id || null,
        details: `Bulk deleted ${messages?.size || 0} messages in #${channel?.name || channel?.id}`,
      });
    } catch (_) {}
  });
}

module.exports = {
  AUDIT_ACTION_TO_EVENT_KEY,
  registerAntiNukeGatewayListeners,
};
