'use strict';

const { getAntiNukeConfig, DEFAULT_EVENT_PUNISHMENTS } = require('./antiNukeConfig');
const { isAntiNukeWhitelisted } = require('./antiNukeWhitelist');

// Deduplication ring to prevent duplicate event handling on rapid Gateway replays
const seenEventKeys = new Map();
const _detectorSweeper = setInterval(() => {
  const now = Date.now();
  for (const [k, ts] of seenEventKeys.entries()) {
    if (now - ts > 30_000) seenEventKeys.delete(k);
  }
}, 60_000);
if (_detectorSweeper.unref) _detectorSweeper.unref();

/**
 * Evaluates whether an incoming guild security event should trigger AntiNuke enforcement.
 */
function evaluateAntiNukeTrigger({ guild, eventKey, executor, targetId = null, eventId = null }) {
  if (!guild?.id || !eventKey) {
    return { trigger: false, reason: 'Invalid event parameters' };
  }

  const rule = DEFAULT_EVENT_PUNISHMENTS[eventKey];
  if (!rule) {
    return { trigger: false, reason: `Unrecognized AntiNuke event: ${eventKey}` };
  }

  const cfg = getAntiNukeConfig(guild.id, guild.name);
  const isAlwaysOn = rule.moduleKey === 'linkedRoleProtection';

  if (!isAlwaysOn && (!cfg.enabled || !cfg.modules?.[rule.moduleKey])) {
    return { trigger: false, reason: `Module ${rule.moduleKey} is disabled` };
  }

  if (!executor?.id) {
    return { trigger: false, reason: 'Executor could not be attributed reliably' };
  }

  if (isAntiNukeWhitelisted(guild, executor.id, Boolean(executor.bot))) {
    return { trigger: false, reason: 'Executor is whitelisted or immune' };
  }

  const dedupKey = eventId || `${guild.id}:${eventKey}:${executor.id}:${targetId || 'none'}:${Math.floor(Date.now() / 2000)}`;
  if (seenEventKeys.has(dedupKey)) {
    return { trigger: false, duplicate: true, reason: 'Duplicate event suppressed' };
  }
  seenEventKeys.set(dedupKey, Date.now());

  return {
    trigger: true,
    moduleKey: rule.moduleKey,
    eventKey,
    executor,
  };
}

function _clearDetectorCache() {
  seenEventKeys.clear();
}

module.exports = {
  evaluateAntiNukeTrigger,
  _clearDetectorCache,
};
