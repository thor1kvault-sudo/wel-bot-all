'use strict';

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} = require('discord.js');
const {
  AUTOMOD_MODULES,
  VALID_AUTOMOD_ACTIONS,
  getAutoModConfig,
  saveAutoModConfig,
  setAutoModModule,
  setAllAutoModModules,
  setAutoModPunishment,
  resetAutoModPunishment,
} = require('./autoModConfig');
const { listAutoModWhitelist, removeAutoModWhitelist } = require('./autoModWhitelist');
const { listAutoModIgnores, resetAutoModIgnores } = require('./autoModIgnore');
const { logAutoModConfigChange } = require('./autoModAudit');
const { getGuildConfig } = require('../../config/guildConfig');
const { THEME_COLORS, THEME_SYMBOLS, createSecurityEmbed } = require('../../utils/embedTheme');
const { buildScopedId, validateSecurityInteraction, safeComponentReply } = require('../shared/securityInteraction');
const { getSecurityEmoji } = require('../shared/securityEmojiMap');

const PREFIX = 'am';

const ACTION_LABELS = Object.freeze({
  warn: 'Warning',
  delete: 'Delete Message',
  timeout: 'Timeout',
  kick: 'Kick',
  ban: 'Ban',
  timeout_delete: 'Timeout + Delete Message',
});

function renderAutoModLines(cfg, guild = null) {
  const eOn = getSecurityEmoji('enabled', guild);
  const eOff = getSecurityEmoji('disabled', guild);
  return AUTOMOD_MODULES.map((m, idx) => {
    const active = Boolean(cfg.modules?.[m.key]);
    const p = cfg.punishments?.[m.key] || { action: m.defaultAction, timeoutSec: m.defaultTimeoutSec };
    const pLabel = ACTION_LABELS[p.action] || p.action;
    return `\`${String(idx + 1).padStart(2, '0')}.\` **${m.label}** — ${active ? `${eOn} ON` : `${eOff} OFF`} • \`${pLabel}\``;
  }).join('\n');
}

function buildModuleToggleMenu(guildId, cfg, mode = 'toggle') {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guildId, mode === 'disable' ? 'sel_disable' : 'sel_toggle'))
      .setPlaceholder(mode === 'disable' ? 'Select AutoMod module to disable...' : 'Toggle individual AutoMod module...')
      .addOptions(
        AUTOMOD_MODULES.map(m => {
          const active = Boolean(cfg.modules?.[m.key]);
          return {
            label: m.label,
            value: m.key,
            description: mode === 'disable'
              ? (active ? 'Click to disable this filter' : 'Already disabled')
              : (active ? 'Currently ACTIVE — click to toggle OFF' : 'Currently OFF — click to toggle ON'),
            emoji: active ? '🟢' : '🔴',
          };
        })
      )
  );
}

function buildAutoModEnablePanel(guild) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const activeCount = AUTOMOD_MODULES.filter(m => cfg.modules?.[m.key]).length;

  const embed = createSecurityEmbed(
    `AUTOMOD ENABLE PANEL — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ENGINE STATUS:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` • **MODULES:** \`${activeCount}/${AUTOMOD_MODULES.length} ACTIVE\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${renderAutoModLines(cfg)}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `*All 19 detection modules are enabled by default. Select any module below to toggle.*`,
    { color: cfg.enabled ? THEME_COLORS.SILVER : THEME_COLORS.WARNING }
  );

  const row1 = buildModuleToggleMenu(guild.id, cfg, 'toggle');
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_enable_all')).setLabel('Enable All').setEmoji('🟢').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_disable_all')).setLabel('Disable All').setEmoji('🔴').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'save')).setLabel('Save Changes').setEmoji('✅').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_enable')).setLabel('Refresh').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Status').setEmoji('🛡️').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row1, row2] };
}

function buildAutoModDisablePanel(guild) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const activeCount = AUTOMOD_MODULES.filter(m => cfg.modules?.[m.key]).length;

  const embed = createSecurityEmbed(
    `AUTOMOD DISABLE PANEL — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ENGINE STATUS:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` • **ACTIVE MODULES:** \`${activeCount}/${AUTOMOD_MODULES.length}\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${renderAutoModLines(cfg)}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `⚠️ *Disabling filters reduces automated chat protection. AntiNuke remains unaffected.*`,
    { color: THEME_COLORS.WARNING }
  );

  const row1 = buildModuleToggleMenu(guild.id, cfg, 'disable');
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_disable_all')).setLabel('Disable All').setEmoji('🔴').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_enable_all')).setLabel('Enable All').setEmoji('🟢').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_disable')).setLabel('Refresh').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Status').setEmoji('🛡️').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row1, row2] };
}

function buildAutoModStatusPanel(guild) {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const fullCfg = getGuildConfig(guild.id, guild.name);
  const wl = listAutoModWhitelist(guild.id);
  const ig = listAutoModIgnores(guild.id);

  const enabledList = AUTOMOD_MODULES.filter(m => cfg.modules?.[m.key]).map(m => m.label);
  const disabledList = AUTOMOD_MODULES.filter(m => !cfg.modules?.[m.key]).map(m => m.label);
  const recent = (fullCfg.incidents || []).filter(i => i.system === 'autoMod').slice(0, 5);
  const incidentLines = recent.length > 0
    ? recent.map(i => `${THEME_SYMBOLS.BULLET} \`${i.moduleKey}\` — ${i.result} (<t:${Math.floor(i.timestamp / 1000)}:R>)`).join('\n')
    : '*No recent AutoMod enforcements recorded.*';

  const embed = createSecurityEmbed(
    `AUTOMOD CONTROL CENTER — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ENGINE:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` • **ACTIVE MODULES:** \`${enabledList.length}/${AUTOMOD_MODULES.length}\`\n` +
    `**WHITELIST:** \`${wl.users.length} USER(S) • ${wl.bots.length} BOT(S)\`\n` +
    `**IGNORED:** \`${ig.channels.length} CHANNEL(S) • ${ig.roles.length} ROLE(S)\`\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: cfg.enabled ? THEME_COLORS.OBSIDIAN : THEME_COLORS.DANGER,
      fields: [
        { name: `🟢 Enabled (${enabledList.length})`, value: enabledList.join(', ') || 'None', inline: false },
        { name: `🔴 Disabled (${disabledList.length})`, value: disabledList.join(', ') || 'None', inline: false },
        { name: '📋 Recent AutoMod Incidents', value: incidentLines, inline: false },
      ],
    }
  );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_enable')).setLabel('Enable Panel').setEmoji('⚙️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_punish', 'antiSpam')).setLabel('Punishments').setEmoji('⚖️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', '1')).setLabel('Whitelist').setEmoji('📋').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Refresh').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row] };
}

function buildAutoModPunishmentPanel(guild, selectedKey = 'antiSpam') {
  const cfg = getAutoModConfig(guild.id, guild.name);
  const mod = AUTOMOD_MODULES.find(m => m.key === selectedKey) || AUTOMOD_MODULES[0];
  const current = cfg.punishments?.[mod.key] || { action: mod.defaultAction, timeoutSec: mod.defaultTimeoutSec };

  const embed = createSecurityEmbed(
    `AUTOMOD PUNISHMENT MATRIX — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**SELECTED MODULE:** \`${mod.label}\`\n` +
    `**CURRENT PUNISHMENT:** \`${ACTION_LABELS[current.action] || current.action}\`\n` +
    `**TIMEOUT DURATION:** \`${current.timeoutSec}s\`\n` +
    `**DEFAULT:** \`${ACTION_LABELS[mod.defaultAction]}\` (\`${mod.defaultTimeoutSec}s\`)\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `*Choose a module and punishment action below. Use \`/automod punishment\` to set custom timeout seconds.*`,
    { color: THEME_COLORS.SILVER }
  );

  const rowModule = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'pun_sel_mod'))
      .setPlaceholder('Select AutoMod module...')
      .addOptions(
        AUTOMOD_MODULES.map(m => ({
          label: m.label,
          value: m.key,
          description: `Current: ${ACTION_LABELS[cfg.punishments?.[m.key]?.action || m.defaultAction]}`,
          emoji: '⚖️',
          default: m.key === mod.key,
        }))
      )
  );

  const rowAction = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'pun_sel_act', mod.key))
      .setPlaceholder('Select punishment action...')
      .addOptions(
        VALID_AUTOMOD_ACTIONS.map(act => ({
          label: ACTION_LABELS[act],
          value: act,
          description: `Set ${mod.label} to ${ACTION_LABELS[act]}`,
          emoji: act === 'ban' ? '🔨' : act === 'kick' ? '👢' : act === 'warn' ? '⚠️' : act === 'delete' ? '🗑️' : '⏳',
          default: act === current.action,
        }))
      )
  );

  const rowButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'save')).setLabel('Save').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'pun_reset', mod.key)).setLabel('Reset to Default').setEmoji('🔄').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Status').setEmoji('🛡️').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [rowModule, rowAction, rowButtons] };
}

function buildAutoModWhitelistPanel(guild, page = 1) {
  const wl = listAutoModWhitelist(guild.id);
  const combined = [
    ...wl.users.map(id => ({ id, type: 'user', display: `👤 <@${id}> (\`${id}\`) — **User**` })),
    ...wl.bots.map(id => ({ id, type: 'bot', display: `🤖 <@${id}> (\`${id}\`) — **Bot**` })),
  ];
  const perPage = 8;
  const totalPages = Math.max(1, Math.ceil(combined.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const slice = combined.slice((safePage - 1) * perPage, safePage * perPage);

  const embed = createSecurityEmbed(
    `AUTOMOD WHITELIST — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**TRUSTED USERS:** \`${wl.users.length}\` • **TRUSTED BOTS:** \`${wl.bots.length}\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    (slice.length > 0 ? slice.map((item, i) => `\`${(safePage - 1) * perPage + i + 1}.\` ${item.display}`).join('\n') : '*No AutoMod whitelist entries configured.*'),
    {
      color: THEME_COLORS.SILVER,
      footer: `THOR APEX • AutoMod Whitelist Page ${safePage}/${totalPages}`,
    }
  );

  const rows = [];
  if (slice.length > 0) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_confirm_rm'))
          .setPlaceholder('Select entry to remove (with confirmation)...')
          .addOptions(
            slice.map(item => ({
              label: `${item.type === 'bot' ? 'Bot' : 'User'}: ${item.id}`,
              value: `${item.type}:${item.id}`,
              description: `Remove ${item.type} ${item.id} from AutoMod whitelist`,
              emoji: '🗑️',
            }))
          )
      )
    );
  }
  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(Math.max(1, safePage - 1)))).setLabel('Prev').setEmoji('◀️').setStyle(ButtonStyle.Secondary).setDisabled(safePage <= 1),
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(Math.min(totalPages, safePage + 1)))).setLabel('Next').setEmoji('▶️').setStyle(ButtonStyle.Secondary).setDisabled(safePage >= totalPages),
      new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status')).setLabel('Back to Status').setEmoji('🛡️').setStyle(ButtonStyle.Secondary),
    )
  );
  return { embeds: [embed], components: rows };
}

function buildAutoModConfirmation(guildId, title, text, confirmAction, cancelAction, arg = '') {
  const embed = createSecurityEmbed(title, `${THEME_SYMBOLS.DIVIDER}\n${text}`, { color: THEME_COLORS.WARNING });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guildId, confirmAction, arg)).setLabel('Confirm').setEmoji('✅').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(buildScopedId(PREFIX, guildId, cancelAction)).setLabel('Cancel').setEmoji('❌').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

async function handleAutoModComponent(interaction) {
  const check = await validateSecurityInteraction(interaction, PREFIX);
  if (!check.ok) return true;

  const { guild, user } = interaction;
  const { action, arg } = check.parsed;

  if (action === 'sel_toggle' && interaction.isStringSelectMenu()) {
    const modKey = interaction.values[0];
    const cfg = getAutoModConfig(guild.id, guild.name);
    const res = setAutoModModule(guild.id, modKey, !cfg.modules?.[modKey]);
    if (!res.ok) return safeComponentReply(interaction, `⚠️ ${res.reason}`);
    logAutoModConfigChange(guild, user.id, `Module \`${modKey}\` → **${res.config.modules[modKey] ? 'ENABLED' : 'DISABLED'}**`);
    return safeComponentReply(interaction, buildAutoModEnablePanel(guild), { preferUpdate: true });
  }

  if (action === 'sel_disable' && interaction.isStringSelectMenu()) {
    const modKey = interaction.values[0];
    setAutoModModule(guild.id, modKey, false);
    logAutoModConfigChange(guild, user.id, `Module \`${modKey}\` → **DISABLED**`, 'warning');
    return safeComponentReply(interaction, buildAutoModDisablePanel(guild), { preferUpdate: true });
  }

  if (action === 'confirm_enable_all') {
    return safeComponentReply(interaction, buildAutoModConfirmation(guild.id, 'CONFIRM: ENABLE ALL AUTOMOD MODULES', 'Enable all **19 AutoMod detection modules**?', 'exec_enable_all', 'nav_enable'), { preferUpdate: true });
  }
  if (action === 'confirm_disable_all') {
    return safeComponentReply(interaction, buildAutoModConfirmation(guild.id, 'CONFIRM: DISABLE ALL AUTOMOD MODULES', '⚠️ Disable all **19 AutoMod detection modules**? (AntiNuke remains unaffected)', 'exec_disable_all', 'nav_disable'), { preferUpdate: true });
  }
  if (action === 'exec_enable_all') {
    setAllAutoModModules(guild.id, true);
    logAutoModConfigChange(guild, user.id, 'Enabled ALL 19 AutoMod modules', 'success');
    return safeComponentReply(interaction, buildAutoModEnablePanel(guild), { preferUpdate: true });
  }
  if (action === 'exec_disable_all') {
    setAllAutoModModules(guild.id, false);
    logAutoModConfigChange(guild, user.id, 'Disabled ALL 19 AutoMod modules', 'warning');
    return safeComponentReply(interaction, buildAutoModDisablePanel(guild), { preferUpdate: true });
  }
  if (action === 'save') {
    saveAutoModConfig(guild.id, getAutoModConfig(guild.id, guild.name));
    return safeComponentReply(interaction, '✅ **AutoMod configuration saved to persistent storage.**');
  }
  if (action === 'nav_enable') return safeComponentReply(interaction, buildAutoModEnablePanel(guild), { preferUpdate: true });
  if (action === 'nav_disable') return safeComponentReply(interaction, buildAutoModDisablePanel(guild), { preferUpdate: true });
  if (action === 'nav_status') return safeComponentReply(interaction, buildAutoModStatusPanel(guild), { preferUpdate: true });
  if (action === 'nav_punish') return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, arg || 'antiSpam'), { preferUpdate: true });

  if (action === 'pun_sel_mod' && interaction.isStringSelectMenu()) {
    return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, interaction.values[0]), { preferUpdate: true });
  }
  if (action === 'pun_sel_act' && interaction.isStringSelectMenu()) {
    const modKey = arg || 'antiSpam';
    const newAct = interaction.values[0];
    setAutoModPunishment(guild.id, modKey, newAct);
    logAutoModConfigChange(guild, user.id, `Punishment for \`${modKey}\` → \`${newAct}\``);
    return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, modKey), { preferUpdate: true });
  }
  if (action === 'pun_reset') {
    resetAutoModPunishment(guild.id, arg || null);
    logAutoModConfigChange(guild, user.id, `Reset punishment for \`${arg || 'ALL'}\` to default`);
    return safeComponentReply(interaction, buildAutoModPunishmentPanel(guild, arg || 'antiSpam'), { preferUpdate: true });
  }
  if (action === 'wl_page') {
    return safeComponentReply(interaction, buildAutoModWhitelistPanel(guild, parseInt(arg, 10) || 1), { preferUpdate: true });
  }
  if (action === 'wl_confirm_rm' && interaction.isStringSelectMenu()) {
    const val = interaction.values[0];
    return safeComponentReply(interaction, buildAutoModConfirmation(guild.id, 'CONFIRM AUTOMOD WHITELIST REMOVAL', `Remove \`${val}\` from AutoMod whitelist?`, 'wl_exec_rm', 'wl_page', val), { preferUpdate: true });
  }
  if (action === 'wl_exec_rm') {
    const [type, targetId] = arg.split(':');
    removeAutoModWhitelist(guild.id, targetId, type);
    logAutoModConfigChange(guild, user.id, `Removed ${type} \`${targetId}\` from AutoMod whitelist`);
    return safeComponentReply(interaction, buildAutoModWhitelistPanel(guild, 1), { preferUpdate: true });
  }
  if (action === 'ignore_exec_reset') {
    resetAutoModIgnores(guild.id);
    logAutoModConfigChange(guild, user.id, 'Reset all AutoMod ignored channels and roles', 'warning');
    return safeComponentReply(interaction, '✅ **All AutoMod ignored channels and roles have been reset.**', { preferUpdate: true });
  }

  return true;
}

module.exports = {
  buildAutoModEnablePanel,
  buildAutoModDisablePanel,
  buildAutoModStatusPanel,
  buildAutoModPunishmentPanel,
  buildAutoModWhitelistPanel,
  buildAutoModConfirmation,
  handleAutoModComponent,
};
