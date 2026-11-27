'use strict';

const { PermissionsBitField } = require('discord.js');
const { countEmojis } = require('../../utils/helpers');

// ── Sliding-window trackers with bounded memory cleanup ──
const spamTracker = new Map();        // "guildId:userId" -> number[]
const dupTracker = new Map();         // "guildId:userId" -> [{ text, ts }]
const attachTracker = new Map();      // "guildId:userId" -> number[]
const crossChannelTracker = new Map();// "guildId:userId" -> [{ channelId, text, ts }]

const _autoModDetectorSweeper = setInterval(() => {
  const now = Date.now();
  for (const [k, list] of spamTracker.entries()) {
    const fresh = list.filter(ts => now - ts < 60_000);
    if (fresh.length === 0) spamTracker.delete(k);
    else spamTracker.set(k, fresh);
  }
  for (const [k, list] of dupTracker.entries()) {
    const fresh = list.filter(item => now - item.ts < 60_000);
    if (fresh.length === 0) dupTracker.delete(k);
    else dupTracker.set(k, fresh);
  }
  for (const [k, list] of attachTracker.entries()) {
    const fresh = list.filter(ts => now - ts < 60_000);
    if (fresh.length === 0) attachTracker.delete(k);
    else attachTracker.set(k, fresh);
  }
  for (const [k, list] of crossChannelTracker.entries()) {
    const fresh = list.filter(item => now - item.ts < 60_000);
    if (fresh.length === 0) crossChannelTracker.delete(k);
    else crossChannelTracker.set(k, fresh);
  }
}, 60_000);
if (_autoModDetectorSweeper.unref) _autoModDetectorSweeper.unref();

// ── Pattern Libraries ──
const INVITE_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg|invite\.gg)\/[a-zA-Z0-9-]{2,}/i;
const URL_REGEX = /https?:\/\/[^\s<>()]+/gi;
const SHORTENER_DOMAINS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'is.gd', 'cutt.ly', 'rb.gy',
  'shorturl.at', 'goo.gl', 'ow.ly', 'rebrand.ly', 'tiny.cc', 'v.gd',
]);
const NSFW_DOMAINS = [
  /(?:pornhub|xvideos|xnxx|xhamster|redtube|youporn|onlyfans|chaturbate|stripchat|brazzers|hentaihaven|rule34|nhentai|e621)\.(?:com|net|org|tv|xxx|io)/i,
];
const FAKE_NITRO_PATTERNS = [
  /(?:free[-. ]?nitro|nitro[-. ]?gift|discord[-. ]?nitro[-. ]?free|airdrop[-. ]?discord|claim[-. ]?your[-. ]?nitro)/i,
  /(?:dlscord|discorcl|discorrd|disc0rd|d1scord|discord-?nitro|nitro-?discord)[^.\s]*\.(?:com|net|org|gift|gifts|xyz|ru|tk|ml|cf|ga|store|online|click)/i,
  /discord\.(?:gift|gifts|rip|tk|ml|cf|ga|xyz|store|online|click|live)\//i,
];
const OBFUSCATED_LINK_PATTERNS = [
  /(?:hxxps?:\/\/|https?\s*\[\s*:\s*\]\s*\/\/|https?\s+:\s*\/\/)/i,
  /[a-z0-9-]+\s*(?:\[\.\]|\[dot\]|\(dot\)|\{dot\})\s*(?:com|net|org|gg|xyz|io|ru|gift|click)/i,
];
const EXECUTABLE_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.scr', '.msi', '.ps1', '.vbs', '.vbe',
  '.js', '.jse', '.jar', '.dll', '.com', '.apk', '.sh', '.hta', '.lnk', '.pif', '.reg',
]);
const EXECUTABLE_MIME_PATTERNS = [
  /application\/x-msdownload/i,
  /application\/x-msdos-program/i,
  /application\/x-executable/i,
  /application\/x-sh/i,
  /application\/vnd\.microsoft\.portable-executable/i,
];
const CREDENTIAL_PHISHING_PATTERNS = [
  /(?:verify|confirm|restore|unlock)\s+(?:your\s+)?(?:(?:discord|steam)\s+)?(?:account\s+)?(?:token|login|password|credentials|qr)/i,
  /steam(?:c[o0]mmunit[y1]{1,2}|communt[iy]+|coimunity|stearncommunity)\./i,
  /(?:scan\s+(?:this\s+)?qr\s+code\s+to\s+(?:verify|claim|login))/i,
  /(?:enter\s+your\s+discord\s+(?:password|token))/i,
];
const SCAM_GIVEAWAY_PATTERNS = [
  /(?:free\s+(?:steam|crypto|btc|eth|sol|robux|vbucks|nitro)\s+(?:giveaway|drop|airdrop|gift\s*card))/i,
  /(?:congratulations!?\s+you\s+(?:won|have\s+been\s+selected)\s+(?:for\s+)?(?:free|a)\s+(?:nitro|crypto|btc|steam|prize))/i,
  /(?:mrbeast|elon\s*musk).{0,40}(?:crypto|btc|eth|giveaway|claim)/i,
];
const IMAGE_SCAM_KEYWORDS = [
  /(?:free\s*crypto|btc\s*bonus|promo\s*code|claim\s*(?:your\s*)?(?:btc|eth|usdt|nitro|prize)|deposit\s+to\s+withdraw|elon\s*musk\s*giveaway|casino\s*bonus|use\s*code)/i,
];

function stripZeroWidth(text) {
  return String(text || '').replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
}

function normalizeText(text) {
  return stripZeroWidth(text).toLowerCase().replace(/\s+/g, ' ').trim();
}

function extractUrls(text) {
  const cleaned = stripZeroWidth(text);
  const matches = cleaned.match(URL_REGEX) || [];
  const parsed = [];
  for (const raw of matches) {
    try {
      const u = new URL(raw);
      parsed.push({ raw, host: u.hostname.toLowerCase().replace(/^www\./, ''), url: u });
    } catch (_) {}
  }
  return parsed;
}

function getAttachmentList(message) {
  const att = message?.attachments;
  if (!att) return [];
  if (Array.isArray(att)) return att;
  if (typeof att.values === 'function') return [...att.values()];
  return [];
}

/**
 * Evaluates all 19 AutoMod detection modules against a Discord message.
 * Returns { violated, moduleKey, reason, metadata } on first highest-priority violation.
 */
function detectAutoModViolation(message, cfg, now = Date.now()) {
  if (!message || !cfg?.enabled) return { violated: false };

  const guildId = message.guild?.id || 'unknown';
  const userId = message.author?.id || 'unknown';
  const channelId = message.channel?.id || 'unknown';
  const rawContent = String(message.content || '');
  const cleanContent = stripZeroWidth(rawContent);
  const normalized = normalizeText(rawContent);
  const key = `${guildId}:${userId}`;
  const mods = cfg.modules || {};
  const t = cfg.thresholds || {};
  const attachments = getAttachmentList(message);
  const urls = extractUrls(rawContent);

  // 1. Anti Executable Attachments (never downloads or executes files)
  if (mods.antiExecutableAttachments && attachments.length > 0) {
    for (const a of attachments) {
      const name = String(a.name || '').toLowerCase();
      const dotIdx = name.lastIndexOf('.');
      const ext = dotIdx >= 0 ? name.slice(dotIdx) : '';
      const contentType = String(a.contentType || '');
      if (EXECUTABLE_EXTENSIONS.has(ext) || EXECUTABLE_MIME_PATTERNS.some(re => re.test(contentType))) {
        return { violated: true, moduleKey: 'antiExecutableAttachments', reason: `Blocked executable attachment (${a.name || ext})` };
      }
    }
  }

  // 2. Anti Fake Nitro Links
  if (mods.antiFakeNitroLinks && FAKE_NITRO_PATTERNS.some(re => re.test(cleanContent))) {
    return { violated: true, moduleKey: 'antiFakeNitroLinks', reason: 'Detected fake Nitro / typo-squatted Discord gift link' };
  }

  // 3. Anti Credential Phishing
  if (mods.antiCredentialPhishing && CREDENTIAL_PHISHING_PATTERNS.some(re => re.test(cleanContent))) {
    return { violated: true, moduleKey: 'antiCredentialPhishing', reason: 'Detected credential / account phishing pattern' };
  }

  // 4. Anti Scam Giveaways
  if (mods.antiScamGiveaways && SCAM_GIVEAWAY_PATTERNS.some(re => re.test(cleanContent))) {
    return { violated: true, moduleKey: 'antiScamGiveaways', reason: 'Detected scam giveaway pattern' };
  }

  // 5. Anti Image Scam (metadata + accompanying scam text heuristic — honest limitation: no pixel OCR)
  if (mods.antiImageScam && attachments.length > 0) {
    const hasImage = attachments.some(a =>
      /^image\//i.test(String(a.contentType || '')) || /\.(png|jpe?g|webp|gif)$/i.test(String(a.name || ''))
    );
    if (hasImage && IMAGE_SCAM_KEYWORDS.some(re => re.test(cleanContent))) {
      return {
        violated: true,
        moduleKey: 'antiImageScam',
        reason: 'Detected image attachment paired with known crypto/giveaway scam text (metadata+text heuristic)',
      };
    }
  }

  // 6. Anti Obfuscated Links
  if (mods.antiObfuscatedLinks) {
    const hadZeroWidthWithUrl = rawContent !== cleanContent && (URL_REGEX.test(cleanContent) || INVITE_REGEX.test(cleanContent));
    URL_REGEX.lastIndex = 0;
    if (hadZeroWidthWithUrl || OBFUSCATED_LINK_PATTERNS.some(re => re.test(rawContent))) {
      return { violated: true, moduleKey: 'antiObfuscatedLinks', reason: 'Detected obfuscated or zero-width cloaked link' };
    }
  }

  // 7. Anti NSFW Link
  if (mods.antiNsfwLink && NSFW_DOMAINS.some(re => re.test(cleanContent))) {
    return { violated: true, moduleKey: 'antiNsfwLink', reason: 'Detected NSFW/adult link' };
  }

  // 8. Anti URL Shortener
  if (mods.antiUrlShortener && urls.some(u => SHORTENER_DOMAINS.has(u.host))) {
    return { violated: true, moduleKey: 'antiUrlShortener', reason: 'Detected blocked URL shortener link' };
  }

  // 9. Anti Invites
  if (mods.antiInvites && INVITE_REGEX.test(cleanContent)) {
    return { violated: true, moduleKey: 'antiInvites', reason: 'Detected unauthorized Discord server invite link' };
  }

  // 10. Anti Link (external links not in allowedDomains)
  if (mods.antiLink && urls.length > 0) {
    const allowed = new Set((cfg.allowedDomains || []).map(d => d.toLowerCase()));
    const disallowed = urls.find(u => !allowed.has(u.host) && ![...allowed].some(d => u.host.endsWith(`.${d}`)));
    if (disallowed) {
      return { violated: true, moduleKey: 'antiLink', reason: `Detected external link (${disallowed.host})` };
    }
  }

  // 11. Anti Server Mention (@everyone / @here)
  if (mods.antiServerMention) {
    const hasEveryone = message.mentions?.everyone || /@(?:everyone|here)\b/i.test(cleanContent);
    const canMentionEveryone = message.member?.permissions?.has?.(PermissionsBitField.Flags.MentionEveryone);
    if (hasEveryone && !canMentionEveryone) {
      return { violated: true, moduleKey: 'antiServerMention', reason: 'Unauthorized @everyone / @here mention' };
    }
  }

  // 12. Anti Mass Mention
  if (mods.antiMassMention) {
    const userCount = Math.max(message.mentions?.users?.size || 0, (cleanContent.match(/<@!?\d+>/g) || []).length);
    const roleCount = Math.max(message.mentions?.roles?.size || 0, (cleanContent.match(/<@&\d+>/g) || []).length);
    const totalMentions = userCount + roleCount;
    const limit = t.massMentionLimit || 5;
    if (totalMentions >= limit) {
      return { violated: true, moduleKey: 'antiMassMention', reason: `Mass mention spam (${totalMentions} mentions >= ${limit})` };
    }
  }

  // 13. Anti Emoji Spam
  if (mods.antiEmojiSpam) {
    const emojiCount = countEmojis(cleanContent);
    const limit = t.emojiLimit || 8;
    if (emojiCount >= limit) {
      return { violated: true, moduleKey: 'antiEmojiSpam', reason: `Excessive emoji spam (${emojiCount} emojis >= ${limit})` };
    }
  }

  // 14. Anti Caps
  if (mods.antiCaps) {
    const letters = cleanContent.replace(/[^a-zA-Z]/g, '');
    const minLen = t.capsMinLength || 10;
    const maxPct = t.capsPercentage || 70;
    if (letters.length >= minLen) {
      const upper = letters.replace(/[^A-Z]/g, '').length;
      const pct = Math.round((upper / letters.length) * 100);
      if (pct >= maxPct) {
        return { violated: true, moduleKey: 'antiCaps', reason: `Excessive caps lock (${pct}% uppercase >= ${maxPct}%)` };
      }
    }
  }

  // 15. Anti Repeated Lines
  if (mods.antiRepeatedLines && rawContent.includes('\n')) {
    const lines = rawContent.split(/\r?\n/).map(l => l.trim().toLowerCase()).filter(l => l.length >= 2);
    const counts = new Map();
    const limit = t.repeatedLinesLimit || 4;
    for (const line of lines) {
      const next = (counts.get(line) || 0) + 1;
      counts.set(line, next);
      if (next >= limit) {
        return { violated: true, moduleKey: 'antiRepeatedLines', reason: `Repeated line spam (${next} identical lines)` };
      }
    }
  }

  // 16. Anti Attachment Flood
  if (mods.antiAttachmentFlood && attachments.length > 0) {
    const win = t.attachmentFloodWindowMs || 10_000;
    const limit = t.attachmentFloodLimit || 5;
    const list = (attachTracker.get(key) || []).filter(ts => now - ts < win);
    for (let i = 0; i < attachments.length; i++) list.push(now);
    attachTracker.set(key, list);
    if (list.length >= limit) {
      return { violated: true, moduleKey: 'antiAttachmentFlood', reason: `Attachment flood (${list.length} attachments in ${win / 1000}s)` };
    }
  }

  // 17. Anti Cross-Channel Spam
  if (mods.antiCrossChannelSpam && normalized.length >= 4) {
    const win = t.crossChannelWindowMs || 15_000;
    const limit = t.crossChannelLimit || 3;
    const list = (crossChannelTracker.get(key) || []).filter(item => now - item.ts < win);
    list.push({ channelId, text: normalized, ts: now });
    crossChannelTracker.set(key, list);
    const matchingChannels = new Set(list.filter(i => i.text === normalized).map(i => i.channelId));
    if (matchingChannels.size >= limit) {
      return { violated: true, moduleKey: 'antiCrossChannelSpam', reason: `Cross-channel spam across ${matchingChannels.size} channels` };
    }
  }

  // 18. Anti Duplicate Message
  if (mods.antiDuplicateMessage && normalized.length >= 4) {
    const win = t.duplicateWindowMs || 12_000;
    const limit = t.duplicateCount || 3;
    const list = (dupTracker.get(key) || []).filter(item => now - item.ts < win);
    list.push({ text: normalized, ts: now });
    dupTracker.set(key, list);
    const sameCount = list.filter(i => i.text === normalized).length;
    if (sameCount >= limit) {
      return { violated: true, moduleKey: 'antiDuplicateMessage', reason: `Duplicate message spam (${sameCount}x identical messages)` };
    }
  }

  // 19. Anti Spam (Sliding Window Message Velocity)
  if (mods.antiSpam) {
    const win = t.spamWindowMs || 5000;
    const limit = t.spamCount || 5;
    const list = (spamTracker.get(key) || []).filter(ts => now - ts < win);
    list.push(now);
    spamTracker.set(key, list);
    if (list.length >= limit) {
      return { violated: true, moduleKey: 'antiSpam', reason: `Message velocity spam (${list.length} messages in ${win / 1000}s)` };
    }
  }

  return { violated: false };
}

function _resetAutoModTrackers() {
  spamTracker.clear();
  dupTracker.clear();
  attachTracker.clear();
  crossChannelTracker.clear();
}

module.exports = {
  detectAutoModViolation,
  _resetAutoModTrackers,
};
