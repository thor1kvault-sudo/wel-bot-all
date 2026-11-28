'use strict';

const { getAutoModConfig } = require('./autoModConfig');
const { isAutoModWhitelisted } = require('./autoModWhitelist');
const { isAutoModIgnored } = require('./autoModIgnore');
const { detectAutoModViolation } = require('./autoModDetector');
const { executeAutoModPunishment } = require('./autoModPunishment');

const processedMessageIds = new Set();
function markSeen(id) {
  if (!id) return;
  if (processedMessageIds.size > 2000) {
    const first = processedMessageIds.values().next().value;
    processedMessageIds.delete(first);
  }
  processedMessageIds.add(id);
}

/**
 * Central AutoMod message evaluation pipeline.
 */
async function processAutoModMessage(message) {
  if (!message || !message.guild || !message.author) return { intercepted: false };
  if (message.author.bot && !message.webhookId) {
    // Only skip if whitelisted or bot itself
    if (message.author.id === message.guild.client?.user?.id) return { intercepted: false };
  }
  const msgVersionKey = message.id ? `${message.id}:${message.editedTimestamp || 0}` : null;
  if (msgVersionKey && processedMessageIds.has(msgVersionKey)) {
    return { intercepted: false, duplicate: true };
  }

  const guild = message.guild;
  const cfg = getAutoModConfig(guild.id, guild.name);
  if (!cfg.enabled) return { intercepted: false, reason: 'AutoMod disabled' };

  if (isAutoModWhitelisted(guild, message.author.id, Boolean(message.author.bot))) {
    return { intercepted: false, reason: 'Whitelisted' };
  }

  if (isAutoModIgnored(guild.id, message.channel?.id, message.member)) {
    return { intercepted: false, reason: 'Ignored channel or role' };
  }

  const detection = detectAutoModViolation(message, cfg);
  if (!detection.violated) {
    return { intercepted: false };
  }

  if (msgVersionKey) markSeen(msgVersionKey);
  const punishment = await executeAutoModPunishment(message, detection.moduleKey, detection.reason);

  return {
    intercepted: true,
    moduleKey: detection.moduleKey,
    reason: detection.reason,
    punishment,
  };
}

function _clearProcessedMessages() {
  processedMessageIds.clear();
}

module.exports = {
  processAutoModMessage,
  _clearProcessedMessages,
};
