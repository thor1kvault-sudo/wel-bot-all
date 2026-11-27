'use strict';

const { dispatchSecurityLog } = require('../shared/securityLogger');

function logAutoModConfigChange(guild, actorId, summary, severity = 'info') {
  dispatchSecurityLog(guild, 'autoMod', {
    title: 'AUTOMOD CONFIGURATION UPDATED',
    severity,
    description: `**Administrator:** <@${actorId}>\n**Change:** ${summary}`,
  });
}

module.exports = {
  logAutoModConfigChange,
};
