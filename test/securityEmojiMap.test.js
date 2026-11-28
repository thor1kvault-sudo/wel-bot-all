'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ButtonBuilder, ButtonStyle } = require('discord.js');

const {
  THOR_APPLICATION_EMOJIS,
  initApplicationEmojis,
  ensureApplicationEmojisLoaded,
  getApplicationEmojiDiagnostics,
  resetApplicationEmojiState,
  getStrictCustomEmoji,
  formatStrictEmojiText,
  applyStrictButtonEmoji,
  withStrictOptionEmoji,
} = require('../src/security/shared/securityEmojiMap');
const { createSecurityEmbed } = require('../src/utils/embedTheme');

const UNICODE_EMOJI_RE = /\p{Extended_Pictographic}/u;

const REQUIRED_KEYS = [
  'enabled',
  'disabled',
  'shield',
  'settings',
  'warning',
  'refresh',
  'list',
  'confirm',
  'cancel',
  'punish',
  'ban',
  'kick',
  'timeout',
  'previous',
  'next',
  'selected',
  'verified',
];

function buildMockAppEmojiCollection(excludeIds = new Set()) {
  const map = new Map();
  for (const tag of Object.values(THOR_APPLICATION_EMOJIS)) {
    const m = tag.match(/^<(a?):([a-zA-Z0-9_]{2,32}):(\d{17,20})>$/);
    if (!m) continue;
    const [, anim, name, id] = m;
    if (excludeIds.has(id)) continue;
    map.set(id, { id, name, animated: Boolean(anim) });
  }
  return map;
}

test.beforeEach(() => {
  resetApplicationEmojiState();
});

test.after(() => {
  resetApplicationEmojiState();
});

test('EM-1: All 17 required keys map to real animated THOR APEX Application Emoji IDs and tags', () => {
  for (const key of REQUIRED_KEYS) {
    const tag = THOR_APPLICATION_EMOJIS[key];
    assert.ok(tag, `Missing mapping for required key "${key}"`);
    assert.match(tag, /^<a:[a-zA-Z0-9_]{2,32}:\d{17,20}>$/, `Expected animated custom emoji tag for "${key}", got ${tag}`);
    assert.equal(UNICODE_EMOJI_RE.test(tag), false, `Mapping for "${key}" must not contain Unicode emoji`);
  }
});

test('EM-2: initApplicationEmojis fetches via Discord.js v14 ApplicationEmojiManager and populates cache', async () => {
  let fetchCalls = 0;
  const mockCollection = buildMockAppEmojiCollection();
  const mockClient = {
    application: {
      emojis: {
        cache: mockCollection,
        fetch: async () => {
          fetchCalls++;
          return mockCollection;
        },
      },
    },
  };

  const diag = await initApplicationEmojis(mockClient);
  assert.equal(fetchCalls, 1);
  assert.equal(diag.fetched, true);
  assert.equal(diag.failed, false);
  assert.equal(diag.missing.length, 0);
  assert.ok(diag.cachedCount >= 16);

  // ensureApplicationEmojisLoaded is a no-op once fetched
  await ensureApplicationEmojisLoaded(mockClient);
  assert.equal(fetchCalls, 1, 'ensureApplicationEmojisLoaded must not re-fetch after successful load');

  // Resolves even when guild.emojis.cache is completely empty (does not depend on guild emoji cache)
  const emptyGuild = { id: 'g_no_emojis', emojis: { cache: new Map() }, client: mockClient };
  for (const key of REQUIRED_KEYS) {
    const tag = getStrictCustomEmoji(key, emptyGuild);
    assert.equal(tag, THOR_APPLICATION_EMOJIS[key], `Expected application emoji for "${key}" in guild with empty emoji cache`);
  }
});

test('EM-3: Embed descriptions, embed fields, buttons, and select options use valid custom emojis', async () => {
  const mockCollection = buildMockAppEmojiCollection();
  const mockClient = {
    application: {
      emojis: { cache: mockCollection, fetch: async () => mockCollection },
    },
  };
  await initApplicationEmojis(mockClient);
  const guild = { id: 'g_render', emojis: { cache: new Map() }, client: mockClient };

  const embed = createSecurityEmbed(
    'CUSTOM EMOJI TEST',
    formatStrictEmojiText('shield', 'Protection Active', guild),
    {
      fields: [
        { name: formatStrictEmojiText('settings', 'Configuration', guild), value: formatStrictEmojiText('enabled', 'ON', guild) },
      ],
    }
  );
  const embedJson = embed.toJSON();
  assert.ok(embedJson.description.includes(THOR_APPLICATION_EMOJIS.shield));
  assert.ok(embedJson.fields[0].name.includes(THOR_APPLICATION_EMOJIS.settings));
  assert.ok(embedJson.fields[0].value.includes(THOR_APPLICATION_EMOJIS.enabled));
  assert.equal(UNICODE_EMOJI_RE.test(embedJson.description), false);
  assert.equal(UNICODE_EMOJI_RE.test(embedJson.fields[0].name), false);

  const btn = applyStrictButtonEmoji(
    new ButtonBuilder().setCustomId('test_btn').setLabel('Save').setStyle(ButtonStyle.Success),
    'confirm',
    guild
  ).toJSON();
  assert.deepEqual(btn.emoji, { id: '1575852365272322058', name: 'green_tick', animated: true });

  const opt = withStrictOptionEmoji({ label: 'Timeout', value: 'timeout' }, 'timeout', guild);
  assert.deepEqual(opt.emoji, { id: '1575852396226019360', name: 'Loading', animated: true });
});

test('EM-4: Missing or unavailable application emojis report exact names and use text-only fallback (never Unicode)', async () => {
  // Simulate `Security` (1575852288797442149) missing from fetched bot application cache
  const missingId = '1575852288797442149';
  const partialCollection = buildMockAppEmojiCollection(new Set([missingId]));
  const mockClient = {
    application: {
      emojis: { cache: partialCollection, fetch: async () => partialCollection },
    },
  };

  const diag = await initApplicationEmojis(mockClient);
  assert.equal(diag.fetched, true);
  assert.ok(diag.missing.some(m => m.key === 'shield' && m.name === 'Security' && m.id === missingId));

  const guild = { id: 'g_missing', emojis: { cache: new Map() }, client: mockClient };
  assert.equal(getStrictCustomEmoji('shield', guild), null, 'Unavailable emoji must return null');
  assert.equal(formatStrictEmojiText('shield', 'Security Status', guild), 'Security Status', 'Must use text-only fallback');
  assert.equal(UNICODE_EMOJI_RE.test(formatStrictEmojiText('shield', 'Security Status', guild)), false);

  const btn = applyStrictButtonEmoji(
    new ButtonBuilder().setCustomId('test_missing').setLabel('Back').setStyle(ButtonStyle.Secondary),
    'shield',
    guild
  ).toJSON();
  assert.equal(btn.emoji, undefined, 'Button must omit emoji when unavailable');

  const opt = withStrictOptionEmoji({ label: 'Shield', value: 'shield' }, 'shield', guild);
  assert.equal(opt.emoji, undefined, 'Select option must omit emoji when unavailable');

  // Unknown key also returns null / text-only
  assert.equal(getStrictCustomEmoji('nonexistent_key', guild), null);
  assert.equal(formatStrictEmojiText('nonexistent_key', 'Plain Label', guild), 'Plain Label');
});

test('EM-5: Application emoji fetch failure does not crash startup and degrades cleanly to text-only', async () => {
  const failingClient = {
    application: {
      emojis: {
        cache: new Map(),
        fetch: async () => {
          throw new Error('Discord 503 Service Unavailable');
        },
      },
    },
  };

  await assert.doesNotReject(async () => {
    await initApplicationEmojis(failingClient);
  });

  const diag = getApplicationEmojiDiagnostics();
  assert.equal(diag.fetched, false);
  assert.equal(diag.failed, true);
  assert.ok(diag.error.includes('503'));

  const guild = { id: 'g_fail', emojis: { cache: new Map() }, client: failingClient };
  assert.equal(getStrictCustomEmoji('enabled', guild), null);
  assert.equal(formatStrictEmojiText('enabled', 'ACTIVE', guild), 'ACTIVE');
});

