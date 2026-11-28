'use strict';

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, UserSelectMenuBuilder,
} = require('discord.js');
const {
  ANTINUKE_MODULES,
  getAntiNukeConfig,
  saveAntiNukeConfig,
  setAntiNukeModule,
  setAllAntiNukeModules,
} = require('./antiNukeConfig');
const {
  isValidSnowflake,
  addAntiNukeWhitelist,
  listAntiNukeWhitelist,
  removeAntiNukeWhitelist,
} = require('./antiNukeWhitelist');
const { getGuildConfig } = require('../../config/guildConfig');
const {
  THEME_COLORS, THEME_SYMBOLS, createSecurityEmbed,
} = require('../../utils/embedTheme');
const {
  buildScopedId, validateSecurityInteraction, safeComponentReply,
} = require('../shared/securityInteraction');
const { dispatchSecurityLog } = require('../shared/securityLogger');
const {
  getSecurityEmoji,
  formatStrictEmojiText,
  applyStrictButtonEmoji,
  withStrictOptionEmoji,
} = require('../shared/securityEmojiMap');

const PREFIX = 'an';

function renderModuleStatusLines(cfg, guild = null) {
  const eOn = getSecurityEmoji('enabled', guild);
  const eOff = getSecurityEmoji('disabled', guild);
  const eLock = getSecurityEmoji('locked', guild);
  return ANTINUKE_MODULES.map((m, idx) => {
    const active = m.alwaysOn ? true : Boolean(cfg.modules?.[m.key]);
    const badge = m.alwaysOn ? `${eLock} ALWAYS ON` : (active ? `${eOn} ACTIVE` : `${eOff} OFF`);
    return `\`${String(idx + 1).padStart(2, '0')}.\` **${m.label}** — ${badge}`;
  }).join('\n');
}

function buildModuleSelectMenu(guildId, cfg, mode = 'toggle') {
  const options = ANTINUKE_MODULES.filter(m => !m.alwaysOn).map(m => {
    const active = Boolean(cfg.modules?.[m.key]);
    return {
      label: m.label.slice(0, 100),
      value: m.key,
      description: mode === 'disable'
        ? (active ? 'Click to disable this module' : 'Already disabled')
        : (active ? 'Currently ACTIVE — click to toggle OFF' : 'Currently OFF — click to toggle ON'),
      emoji: active ? '🟢' : '🔴',
    };
  });

  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(buildScopedId(PREFIX, guildId, mode === 'disable' ? 'sel_disable' : 'sel_toggle'))
      .setPlaceholder(mode === 'disable' ? 'Select module to disable...' : 'Toggle individual AntiNuke module...')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(options)
  );
}

function buildAntiNukeEnablePanel(guild) {
  const cfg = getAntiNukeConfig(guild.id, guild.name);
  const enabledCount = ANTINUKE_MODULES.filter(m => m.alwaysOn || cfg.modules?.[m.key]).length;

  const embed = createSecurityEmbed(
    `ANTINUKE ENABLE PANEL — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**SYSTEM STATUS:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` • **MODULES:** \`${enabledCount}/${ANTINUKE_MODULES.length} ACTIVE\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${renderModuleStatusLines(cfg)}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `*Linked Role Protection is locked ALWAYS ON. Select a module below to toggle immediately.*`,
    { color: cfg.enabled ? THEME_COLORS.SILVER : THEME_COLORS.WARNING }
  );

  const selectRow = buildModuleSelectMenu(guild.id, cfg, 'toggle');
  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_enable_all'))
      .setLabel('Enable All')
      .setEmoji('🟢')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_disable_all'))
      .setLabel('Disable All')
      .setEmoji('🔴')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'save'))
      .setLabel('Save Changes')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'refresh_enable'))
      .setLabel('Refresh')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status'))
      .setLabel('Status')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [selectRow, buttonRow] };
}

function buildAntiNukeDisablePanel(guild) {
  const cfg = getAntiNukeConfig(guild.id, guild.name);
  const enabledCount = ANTINUKE_MODULES.filter(m => m.alwaysOn || cfg.modules?.[m.key]).length;
  const reducedWarning = enabledCount < ANTINUKE_MODULES.length
    ? `\n⚠️ **WARNING:** Protection is currently reduced (${ANTINUKE_MODULES.length - enabledCount} module(s) disabled).`
    : '';

  const embed = createSecurityEmbed(
    `ANTINUKE DISABLE PANEL — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**SYSTEM STATUS:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\` • **ACTIVE MODULES:** \`${enabledCount}/${ANTINUKE_MODULES.length}\`${reducedWarning}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${renderModuleStatusLines(cfg)}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `*Note: Linked Role Protection remains ALWAYS ON even if all other modules are disabled.*`,
    { color: THEME_COLORS.WARNING }
  );

  const selectRow = buildModuleSelectMenu(guild.id, cfg, 'disable');
  const buttonRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_disable_all'))
      .setLabel('Disable All')
      .setEmoji('🔴')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'confirm_enable_all'))
      .setLabel('Enable All')
      .setEmoji('🟢')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'refresh_disable'))
      .setLabel('Refresh')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status'))
      .setLabel('Status')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [selectRow, buttonRow] };
}

function buildAntiNukeStatusPanel(guild) {
  const cfg = getAntiNukeConfig(guild.id, guild.name);
  const fullCfg = getGuildConfig(guild.id, guild.name);
  const wl = listAntiNukeWhitelist(guild.id);

  const enabledMods = ANTINUKE_MODULES.filter(m => !m.alwaysOn && cfg.modules?.[m.key]).map(m => m.label);
  const disabledMods = ANTINUKE_MODULES.filter(m => !m.alwaysOn && !cfg.modules?.[m.key]).map(m => m.label);
  const alwaysOnMods = ANTINUKE_MODULES.filter(m => m.alwaysOn).map(m => m.label);

  const recentIncidents = (fullCfg.incidents || [])
    .filter(i => i.system === 'antiNuke' || i.system === 'antiNukeRecovery')
    .slice(0, 5);
  const incidentLines = recentIncidents.length > 0
    ? recentIncidents.map(i => `${THEME_SYMBOLS.BULLET} \`${i.eventKey}\` — ${i.result} (<t:${Math.floor(i.timestamp / 1000)}:R>)`).join('\n')
    : '*No recent AntiNuke incidents recorded.*';

  const embed = createSecurityEmbed(
    `SECURITY CONTROL CENTER — ${guild.name}`,
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**OVERALL STATUS:** \`${cfg.enabled ? 'ACTIVE' : 'DISABLED'}\`\n` +
    `**AUTO RECOVERY:** \`${cfg.modules?.autoRecovery ? 'ENABLED' : 'DISABLED'}\`\n` +
    `**WHITELIST:** \`${wl.users.length} USER(S) • ${wl.bots.length} BOT(S)\`\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: cfg.enabled ? THEME_COLORS.OBSIDIAN : THEME_COLORS.DANGER,
      fields: [
        { name: `🟢 Enabled Modules (${enabledMods.length})`, value: enabledMods.join(', ') || 'None', inline: false },
        { name: `🔴 Disabled Modules (${disabledMods.length})`, value: disabledMods.join(', ') || 'None', inline: false },
        { name: '🔒 Always-On Modules', value: alwaysOnMods.join(', '), inline: true },
        { name: '⚖️ Default Punishments', value: 'Destructive: `BAN`\nThreads/Events/Voice: `TIMEOUT 3600s`\nEmoji/Sticker: `TIMEOUT 86400s`', inline: true },
        { name: '📋 Recent Security Incidents', value: incidentLines, inline: false },
      ],
    }
  );

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'nav_enable'))
      .setLabel('Enable Panel')
      .setEmoji('⚙️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'nav_disable'))
      .setLabel('Disable Panel')
      .setEmoji('⚠️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', '1'))
      .setLabel('Whitelist')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status'))
      .setLabel('Refresh')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [navRow] };
}

function buildAntiNukeWhitelistPanel(guild, page = 1, { notice = null, customEmojiMap = null } = {}) {
  const cfg = getAntiNukeConfig(guild.id, guild.name);
  const wl = listAntiNukeWhitelist(guild.id);
  const emojiOpts = { customMap: customEmojiMap };

  const resolveDisplayName = (id) => {
    const member = guild.members?.cache?.get?.(id);
    const tag = member?.user?.tag || member?.user?.username || null;
    return tag ? ` (${tag})` : '';
  };

  const combined = [
    ...wl.users.map(id => ({
      id,
      type: 'user',
      labelName: resolveDisplayName(id),
      display: `<@${id}> (\`${id}\`)${resolveDisplayName(id)} — **User**`,
    })),
    ...wl.bots.map(id => ({
      id,
      type: 'bot',
      labelName: resolveDisplayName(id),
      display: `<@${id}> (\`${id}\`)${resolveDisplayName(id)} — **Bot**`,
    })),
  ];
  const perPage = 8;
  const totalPages = Math.max(1, Math.ceil(combined.length / perPage));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const slice = combined.slice((safePage - 1) * perPage, safePage * perPage);

  const systemBadge = cfg.enabled
    ? formatStrictEmojiText('enabled', 'ACTIVE', guild, emojiOpts)
    : formatStrictEmojiText('disabled', 'DISABLED', guild, emojiOpts);
  const noticeBlock = notice ? `${notice}\n` : '';

  const entryLines = slice.length > 0
    ? slice.map((item, i) => `\`${(safePage - 1) * perPage + i + 1}.\` ${formatStrictEmojiText('verified', item.display, guild, emojiOpts)}`).join('\n')
    : '*No trusted users or bots configured. Bots are NEVER auto-trusted.*';

  const headerBanner = formatStrictEmojiText('shield', `**ANTINUKE TRUSTED WHITELIST** ${THEME_SYMBOLS.DOT} \`${wl.total} TRUSTED\``, guild, emojiOpts);

  const embed = createSecurityEmbed(
    `ANTINUKE WHITELIST — ${guild.name}`,
    `${noticeBlock}${headerBanner}\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `**ANTINUKE:** ${systemBadge} ${THEME_SYMBOLS.DOT} **USERS:** \`${wl.users.length}\` ${THEME_SYMBOLS.DOT} **BOTS:** \`${wl.bots.length}\`\n` +
    `${THEME_SYMBOLS.DIVIDER}\n` +
    `${entryLines}\n` +
    `${THEME_SYMBOLS.DIVIDER}`,
    {
      color: THEME_COLORS.SILVER,
      fields: [
        {
          name: formatStrictEmojiText('settings', 'Controls', guild, emojiOpts),
          value: 'Select a user or bot below to add them, or pick an existing entry to remove access.',
          inline: false,
        },
        {
          name: formatStrictEmojiText('locked', 'Immunity & Scope', guild, emojiOpts),
          value: 'Server Owner and THOR APEX are strictly immune. AntiNuke whitelist is isolated from AutoMod.',
          inline: false,
        },
      ],
      footer: `THOR APEX • AntiNuke Whitelist Page ${safePage}/${totalPages} • Changes persist automatically`,
    }
  );

  const rows = [];

  // Row 1: Interactive User Select Menu to add a user or bot
  rows.push(
    new ActionRowBuilder().addComponents(
      new UserSelectMenuBuilder()
        .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_add_user'))
        .setPlaceholder('Select a user or bot to add to AntiNuke whitelist...')
        .setMinValues(1)
        .setMaxValues(1)
    )
  );

  // Row 2: Remove Select Menu when entries exist on the current page
  if (slice.length > 0) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_rm_select'))
          .setPlaceholder('Select a whitelisted user or bot to remove...')
          .addOptions(
            slice.map(item => withStrictOptionEmoji({
              label: `${item.type === 'bot' ? 'Bot' : 'User'}: ${item.id}${item.labelName}`.slice(0, 100),
              value: `${item.type}:${item.id}`,
              description: `Remove ${item.type} ${item.id} from AntiNuke whitelist`,
            }, 'trash', guild, emojiOpts))
          )
      )
    );
  }

  // Row 3: Navigation, Save & Refresh Controls (5 buttons max, strict custom emojis only)
  rows.push(
    new ActionRowBuilder().addComponents(
      applyStrictButtonEmoji(
        new ButtonBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(Math.max(1, safePage - 1))))
          .setLabel('Prev')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 1),
        'prev', guild, emojiOpts
      ),
      applyStrictButtonEmoji(
        new ButtonBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(Math.min(totalPages, safePage + 1))))
          .setLabel('Next')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages),
        'next', guild, emojiOpts
      ),
      applyStrictButtonEmoji(
        new ButtonBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_save', String(safePage)))
          .setLabel('Save')
          .setStyle(ButtonStyle.Success),
        'confirm', guild, emojiOpts
      ),
      applyStrictButtonEmoji(
        new ButtonBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'wl_page', String(safePage)))
          .setLabel('Refresh')
          .setStyle(ButtonStyle.Secondary),
        'refresh', guild, emojiOpts
      ),
      applyStrictButtonEmoji(
        new ButtonBuilder()
          .setCustomId(buildScopedId(PREFIX, guild.id, 'nav_status'))
          .setLabel('Back')
          .setStyle(ButtonStyle.Secondary),
        'shield', guild, emojiOpts
      ),
    )
  );

  return { embeds: [embed], components: rows };
}

function buildConfirmationPanel(guildId, title, warningText, confirmAction, cancelAction, arg = '') {
  const embed = createSecurityEmbed(title, `${THEME_SYMBOLS.DIVIDER}\n${warningText}`, {
    color: THEME_COLORS.WARNING,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guildId, confirmAction, arg))
      .setLabel('Confirm')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(buildScopedId(PREFIX, guildId, cancelAction))
      .setLabel('Cancel')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

async function handleAntiNukeComponent(interaction) {
  const check = await validateSecurityInteraction(interaction, PREFIX);
  if (!check.ok) return true;

  const { guild, user } = interaction;
  const { action, arg } = check.parsed;

  try {
    if (action === 'sel_toggle' && interaction.isStringSelectMenu()) {
      const modKey = interaction.values[0];
      const cfg = getAntiNukeConfig(guild.id, guild.name);
      const res = setAntiNukeModule(guild.id, modKey, !cfg.modules?.[modKey]);
      if (!res.ok) return safeComponentReply(interaction, formatStrictEmojiText('warning', res.reason, guild));
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ANTINUKE MODULE UPDATED',
        severity: 'info',
        description: `**Actor:** <@${user.id}>\n**Module:** \`${modKey}\` → **${res.config.modules[modKey] ? 'ENABLED' : 'DISABLED'}**`,
      });
      return safeComponentReply(interaction, buildAntiNukeEnablePanel(guild), { preferUpdate: true });
    }

    if (action === 'sel_disable' && interaction.isStringSelectMenu()) {
      const modKey = interaction.values[0];
      const res = setAntiNukeModule(guild.id, modKey, false);
      if (!res.ok) return safeComponentReply(interaction, formatStrictEmojiText('warning', res.reason, guild));
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ANTINUKE MODULE DISABLED',
        severity: 'warning',
        description: `**Actor:** <@${user.id}>\n**Module:** \`${modKey}\` → **DISABLED**`,
      });
      return safeComponentReply(interaction, buildAntiNukeDisablePanel(guild), { preferUpdate: true });
    }

    if (action === 'confirm_enable_all') {
      return safeComponentReply(
        interaction,
        buildConfirmationPanel(guild.id, 'CONFIRM: ENABLE ALL ANTINUKE MODULES', 'This will enable **all 22 AntiNuke protection modules** immediately.', 'exec_enable_all', 'nav_enable'),
        { preferUpdate: true }
      );
    }

    if (action === 'confirm_disable_all') {
      return safeComponentReply(
        interaction,
        buildConfirmationPanel(guild.id, 'CONFIRM: DISABLE ALL ANTINUKE MODULES', '⚠️ **Warning:** This disables all toggleable AntiNuke modules (Linked Role Protection remains ALWAYS ON). Continue?', 'exec_disable_all', 'nav_disable'),
        { preferUpdate: true }
      );
    }

    if (action === 'exec_enable_all') {
      setAllAntiNukeModules(guild.id, true);
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ALL ANTINUKE MODULES ENABLED',
        severity: 'success',
        description: `**Actor:** <@${user.id}> enabled all 22 AntiNuke modules.`,
      });
      return safeComponentReply(interaction, buildAntiNukeEnablePanel(guild), { preferUpdate: true });
    }

    if (action === 'exec_disable_all') {
      setAllAntiNukeModules(guild.id, false);
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ALL TOGGLEABLE ANTINUKE MODULES DISABLED',
        severity: 'warning',
        description: `**Actor:** <@${user.id}> disabled all toggleable AntiNuke modules (Linked Role Protection remains ALWAYS ON).`,
      });
      return safeComponentReply(interaction, buildAntiNukeDisablePanel(guild), { preferUpdate: true });
    }

    if (action === 'save') {
      const cfg = getAntiNukeConfig(guild.id, guild.name);
      saveAntiNukeConfig(guild.id, cfg);
      return safeComponentReply(interaction, formatStrictEmojiText('confirm', '**AntiNuke configuration saved to persistent storage.**', guild));
    }

    if (action === 'refresh_enable' || action === 'nav_enable') {
      return safeComponentReply(interaction, buildAntiNukeEnablePanel(guild), { preferUpdate: true });
    }
    if (action === 'refresh_disable' || action === 'nav_disable') {
      return safeComponentReply(interaction, buildAntiNukeDisablePanel(guild), { preferUpdate: true });
    }
    if (action === 'nav_status') {
      return safeComponentReply(interaction, buildAntiNukeStatusPanel(guild), { preferUpdate: true });
    }
    if (action === 'wl_page') {
      const page = parseInt(arg, 10) || 1;
      return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, page), { preferUpdate: true });
    }
    if (action === 'wl_save') {
      const page = parseInt(arg, 10) || 1;
      saveAntiNukeConfig(guild.id, getAntiNukeConfig(guild.id, guild.name));
      const notice = formatStrictEmojiText('confirm', 'AntiNuke whitelist saved to persistent storage.', guild);
      return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, page, { notice }), { preferUpdate: true });
    }
    if (action === 'wl_add_user' && typeof interaction.isUserSelectMenu === 'function' && interaction.isUserSelectMenu()) {
      const targetId = interaction.values?.[0];
      if (!isValidSnowflake(targetId)) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Invalid user ID selected.', guild));
      }
      const selectedUser = interaction.users?.get?.(targetId) || guild.members?.cache?.get?.(targetId)?.user || null;
      const type = selectedUser?.bot ? 'bot' : 'user';
      const res = addAntiNukeWhitelist(guild.id, targetId, type);
      if (!res.ok) {
        const notice = formatStrictEmojiText('warning', res.reason, guild);
        return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, 1, { notice }), { preferUpdate: true });
      }
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ANTINUKE WHITELIST UPDATED',
        severity: 'info',
        description: `**Actor:** <@${user.id}> added ${type} <@${targetId}> (\`${targetId}\`) to AntiNuke whitelist.`,
      });
      const notice = formatStrictEmojiText('confirm', `Added **${type}** <@${targetId}> (\`${targetId}\`) to the AntiNuke whitelist.`, guild);
      return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, 1, { notice }), { preferUpdate: true });
    }
    if (action === 'wl_rm_select' && interaction.isStringSelectMenu()) {
      const val = interaction.values?.[0] || '';
      const sepIdx = val.indexOf(':');
      const type = sepIdx > 0 ? val.slice(0, sepIdx) : '';
      const targetId = sepIdx > 0 ? val.slice(sepIdx + 1) : '';
      if ((type !== 'user' && type !== 'bot') || !targetId) {
        return safeComponentReply(interaction, formatStrictEmojiText('warning', 'Invalid whitelist entry selected.', guild));
      }
      const res = removeAntiNukeWhitelist(guild.id, targetId, type);
      if (!res.ok) {
        const notice = formatStrictEmojiText('warning', res.reason, guild);
        return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, 1, { notice }), { preferUpdate: true });
      }
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ANTINUKE WHITELIST UPDATED',
        severity: 'warning',
        description: `**Actor:** <@${user.id}> removed ${type} <@${targetId}> (\`${targetId}\`) from AntiNuke whitelist.`,
      });
      const notice = formatStrictEmojiText('trash', `Removed **${type}** <@${targetId}> (\`${targetId}\`) from the AntiNuke whitelist.`, guild);
      return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, 1, { notice }), { preferUpdate: true });
    }
    if (action === 'wl_confirm_rm' && interaction.isStringSelectMenu()) {
      const val = interaction.values?.[0] || '';
      return safeComponentReply(
        interaction,
        buildConfirmationPanel(guild.id, 'CONFIRM WHITELIST REMOVAL', `Remove \`${val}\` from the AntiNuke whitelist?`, 'wl_exec_rm', 'wl_page', val),
        { preferUpdate: true }
      );
    }
    if (action === 'wl_exec_rm') {
      const [type, targetId] = arg.split(':');
      const res = removeAntiNukeWhitelist(guild.id, targetId, type);
      if (!res.ok) {
        const notice = formatStrictEmojiText('warning', res.reason, guild);
        return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, 1, { notice }), { preferUpdate: true });
      }
      dispatchSecurityLog(guild, 'antiNuke', {
        title: 'ANTINUKE WHITELIST UPDATED',
        severity: 'info',
        description: `**Actor:** <@${user.id}> removed ${type} \`${targetId}\` from AntiNuke whitelist.`,
      });
      const notice = formatStrictEmojiText('trash', `Removed **${type}** <@${targetId}> (\`${targetId}\`) from the AntiNuke whitelist.`, guild);
      return safeComponentReply(interaction, buildAntiNukeWhitelistPanel(guild, 1, { notice }), { preferUpdate: true });
    }
  } catch (err) {
    console.error(`[AntiNukePanel] Component error: ${err?.message || err}`);
    return safeComponentReply(interaction, formatStrictEmojiText('warning', 'An error occurred while processing this AntiNuke action. Please try again.', guild));
  }

  return true;
}

module.exports = {
  buildAntiNukeEnablePanel,
  buildAntiNukeDisablePanel,
  buildAntiNukeStatusPanel,
  buildAntiNukeWhitelistPanel,
  handleAntiNukeComponent,
};
