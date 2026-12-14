import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  createSign,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const DEFAULT_SITE_URL = 'https://hub.m1infinitas.com';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildSubmissionEmail({ projectTitle, card, inboxUrl }) {
  const safeTitle = escapeHtml(projectTitle || '未命名项目');
  const safeName = escapeHtml(card.name);
  const safeWechat = card.wechat ? escapeHtml(card.wechat) : '';
  const safeBio = card.bio ? escapeHtml(card.bio).replaceAll('\n', '<br />') : '';
  const safeNote = card.note ? escapeHtml(card.note).replaceAll('\n', '<br />') : '';
  const safeTags = Array.isArray(card.tags) && card.tags.length > 0
    ? card.tags.map((tag) => escapeHtml(tag)).join(' · ')
    : '';
  const safeInboxUrl = escapeHtml(inboxUrl);

  const subject = `[M1 Infinitas] 《${projectTitle || '未命名项目'}》收到来自 ${card.name} 的新投递`;
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Helvetica Neue',sans-serif;max-width:540px;margin:0 auto;padding:24px;color:#141414;background:#ffffff;">
      <p style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#737373;margin:0 0 12px;">M1 INFINITAS · 投递通知</p>
      <h1 style="font-size:20px;line-height:1.4;margin:0 0 18px;font-weight:600;">《${safeTitle}》收到新投递</h1>
      <div style="background:#f5f5f5;border-radius:16px;padding:18px 20px;margin-bottom:20px;">
        <p style="margin:0;font-size:16px;font-weight:600;">${safeName}</p>
        ${safeWechat ? `<p style="margin:6px 0 0;font-size:13px;color:#525252;">微信号：${safeWechat}</p>` : ''}
        ${safeBio ? `<p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#262626;">${safeBio}</p>` : ''}
        ${safeTags ? `<p style="margin:10px 0 0;font-size:12px;color:#737373;">${safeTags}</p>` : ''}
        ${safeNote ? `<div style="margin:14px 0 0;padding:12px 14px;background:#ffffff;border-radius:12px;font-size:14px;line-height:1.6;color:#141414;">${safeNote}</div>` : ''}
      </div>
      <a href="${safeInboxUrl}" style="display:inline-block;padding:10px 22px;background:#141414;color:#ffffff;text-decoration:none;border-radius:999px;font-size:14px;font-weight:500;">前往收件箱查看</a>
      <p style="margin:20px 0 0;font-size:12px;color:#8c8c8c;">可在 M1 hub 个人主页「资料」中随时关闭邮件提醒。</p>
    </div>
  `.trim();

  return { subject, html };
}

function toBase64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function createVapidJwt({ audience, subject, publicKeyB64Url, privateKeyB64Url }) {
  const pubRaw = Buffer.from(publicKeyB64Url, 'base64url');
  if (pubRaw.length !== 65 || pubRaw[0] !== 0x04) {
    throw new Error('Invalid VAPID public key');
  }
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: pubRaw.subarray(1, 33).toString('base64url'),
    y: pubRaw.subarray(33, 65).toString('base64url'),
    d: privateKeyB64Url,
  };
  const privateKey = createPrivateKey({ key: jwk, format: 'jwk' });
  const header = toBase64Url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = toBase64Url(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject,
  }));
  const unsigned = `${header}.${payload}`;
  const signer = createSign('SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${signature.toString('base64url')}`;
}

// RFC 8291 (aes128gcm) Web Push payload encryption using zero-dependency Node crypto.
export function encryptWebPushPayload(subscription, payloadJson) {
  const uaPublic = Buffer.from(subscription.keys.p256dh, 'base64url');
  const authSecret = Buffer.from(subscription.keys.auth, 'base64url');
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04 || authSecret.length !== 16) {
    throw new Error('Invalid Web Push subscription keys');
  }

  const serverEcdh = createECDH('prime256v1');
  serverEcdh.generateKeys();
  const asPublic = serverEcdh.getPublicKey();
  const ecdhSecret = serverEcdh.computeSecret(uaPublic);
  const salt = randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  const plaintext = Buffer.concat([Buffer.from(payloadJson, 'utf8'), Buffer.from([0x02])]);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(16 + 4 + 1 + 65);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  asPublic.copy(header, 21);

  return Buffer.concat([header, encrypted, authTag]);
}

async function sendWebPush(subscription, payloadObj, vapid) {
  const endpointUrl = new URL(subscription.endpoint);
  if (endpointUrl.protocol !== 'https:') {
    throw Object.assign(new Error('Push endpoint must use HTTPS'), { status: 400, expired: true });
  }
  const jwt = createVapidJwt({
    audience: endpointUrl.origin,
    subject: vapid.subject,
    publicKeyB64Url: vapid.publicKey,
    privateKeyB64Url: vapid.privateKey,
  });
  const body = encryptWebPushPayload(subscription, JSON.stringify(payloadObj));
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(body.length),
      TTL: '86400',
      Urgency: 'high',
    },
    body,
  });
  if (response.status === 404 || response.status === 410) {
    throw Object.assign(new Error(`Push subscription expired (${response.status})`), {
      status: response.status,
      expired: true,
    });
  }
  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw Object.assign(new Error(`Web Push failed (${response.status}): ${errBody.slice(0, 120)}`), {
      status: response.status,
    });
  }
  return response.status;
}

function parsePushSubscriptions(prefs) {
  const raw = prefs?.push_subscriptions;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item) =>
      item &&
      typeof item === 'object' &&
      typeof item.endpoint === 'string' &&
      item.endpoint.startsWith('https://') &&
      item.keys &&
      typeof item.keys.p256dh === 'string' &&
      typeof item.keys.auth === 'string',
  );
}

function isStoredFileId(value) {
  return typeof value === 'string' && value.length > 0 && !/^(https?:|data:|blob:)/.test(value);
}

function sanitizePushUrl(raw) {
  if (typeof raw !== 'string') return './';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return './';
  if (trimmed.startsWith('./') || trimmed.startsWith('/#/') || trimmed.startsWith('#/') || trimmed === '/') {
    return trimmed;
  }
  if (trimmed.startsWith(DEFAULT_SITE_URL)) return trimmed;
  return './';
}

function normalizeMemberToken(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s_·•\-]+/g, '')
    .trim();
}

function extractEmailsFromContacts(rawContacts) {
  let list = [];
  if (Array.isArray(rawContacts)) {
    list = rawContacts;
  } else if (typeof rawContacts === 'string' && rawContacts.trim()) {
    try {
      const parsed = JSON.parse(rawContacts);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  }
  const emails = [];
  for (const item of list) {
    if (item && typeof item === 'object' && item.kind === 'email' && typeof item.value === 'string') {
      const trimmed = item.value.trim().toLowerCase();
      if (trimmed) emails.push(trimmed);
    }
  }
  return emails;
}

function matchMemberCard({ memberRow, userEmail, candidateNames }) {
  const normUserEmail = String(userEmail || '').trim().toLowerCase();
  if (normUserEmail) {
    const cardEmails = extractEmailsFromContacts(memberRow.contacts);
    if (cardEmails.includes(normUserEmail)) {
      return { matched: true, reason: 'email' };
    }
  }

  const cardTokens = new Set();
  const addToken = (raw) => {
    const token = normalizeMemberToken(raw);
    if (token.length >= 2) cardTokens.add(token);
  };
  addToken(memberRow.name);
  for (const part of String(memberRow.name || '').split(/\s+/)) {
    addToken(part);
  }
  if (Array.isArray(memberRow.aliases)) {
    for (const alias of memberRow.aliases) {
      addToken(alias);
    }
  }

  for (const rawCandidate of candidateNames) {
    const token = normalizeMemberToken(rawCandidate);
    if (token.length >= 2 && cardTokens.has(token)) {
      return { matched: true, reason: 'name' };
    }
  }
  return { matched: false, reason: null };
}

// Node 22 Appwrite Function. Only accept executions from registered members.
export default async function main({ req, res, error }) {
  const env = process.env;
  const headers = { 'Content-Type': 'application/json', 'X-Appwrite-Project': env.APPWRITE_FUNCTION_PROJECT_ID };
  const endpoint = (env.APPWRITE_FUNCTION_API_ENDPOINT || '').replace(/\/+$/, '');
  const jwt = req.headers['x-appwrite-user-jwt'];
  if (!jwt) return res.json({ error: 'Sign in required' }, 401);
  const apiKey = req.headers['x-appwrite-key'];
  if (!apiKey) return res.json({ error: 'Server configuration error' }, 500);
  const privileged = { 'X-Appwrite-Key': apiKey };
  const asUser = { 'X-Appwrite-JWT': jwt };
  const databaseId = env.DATABASE_ID || 'm1_internal';
  const bucketId = env.BUCKET_ID || 'm1_media';
  const db = '/databases/' + encodeURIComponent(databaseId) + '/collections/';

  async function api(path, auth, body, methodOverride) {
    const method = methodOverride || (body !== undefined ? 'POST' : 'GET');
    const response = await fetch(endpoint + path, {
      method,
      headers: { ...headers, ...auth },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw Object.assign(new Error(`Appwrite request failed (${response.status}): ${text.slice(0, 160)}`), {
        status: response.status,
      });
    }
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  async function listAllDocuments(collectionId, extraQueries = []) {
    const all = [];
    let cursor;
    do {
      const params = new URLSearchParams();
      for (const q of extraQueries) params.append('queries[]', JSON.stringify(q));
      params.append('queries[]', JSON.stringify({ method: 'limit', values: [100] }));
      if (cursor) params.append('queries[]', JSON.stringify({ method: 'cursorAfter', values: [cursor] }));
      const page = await api(db + encodeURIComponent(collectionId) + '/documents?' + params, privileged);
      const docs = Array.isArray(page?.documents) ? page.documents : [];
      all.push(...docs);
      cursor = docs.length === 100 ? docs.at(-1)?.$id : undefined;
    } while (cursor);
    return all;
  }

  async function listAllUsers() {
    const all = [];
    let cursor;
    do {
      const params = new URLSearchParams();
      params.append('queries[]', JSON.stringify({ method: 'limit', values: [100] }));
      if (cursor) params.append('queries[]', JSON.stringify({ method: 'cursorAfter', values: [cursor] }));
      const page = await api('/users?' + params, privileged);
      const users = Array.isArray(page?.users) ? page.users : [];
      all.push(...users);
      cursor = users.length === 100 ? users.at(-1)?.$id : undefined;
    } while (cursor);
    return all;
  }

  async function notifyRecipientByEmail({ recipient, projectTitle, card }) {
    const useMessaging = env.USE_APPWRITE_MESSAGING === 'true';
    const resendKey = (env.RESEND_API_KEY || '').trim();
    const brevoKey = (env.BREVO_API_KEY || '').trim();
    const mailFrom = (env.MAIL_FROM || '').trim();
    if (!useMessaging && !(resendKey && mailFrom) && !(brevoKey && mailFrom)) return;
    if (!recipient?.email || recipient.status === false || recipient.prefs?.email_on_submission === false) return;

    const siteUrl = (env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
    const inboxUrl = `${siteUrl}/#/me?tab=inbox`;
    const { subject, html } = buildSubmissionEmail({ projectTitle, card, inboxUrl });

    if (useMessaging) {
      const messageId = randomBytes(16).toString('hex');
      await api('/messaging/messages/email', privileged, {
        messageId,
        subject,
        content: html,
        users: [recipient.$id],
        html: true,
        draft: false,
      });
      return;
    }

    if (resendKey && mailFrom) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: mailFrom,
          to: [recipient.email],
          subject,
          html,
        }),
      });
      if (!response.ok) throw new Error(`Resend failed (${response.status})`);
      return;
    }

    if (brevoKey && mailFrom) {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'M1 Infinitas', email: mailFrom },
          to: [{ email: recipient.email, name: recipient.name || undefined }],
          subject,
          htmlContent: html,
        }),
      });
      if (!response.ok) throw new Error(`Brevo failed (${response.status})`);
    }
  }

  async function notifyRecipientByPush({ recipient, payload, ignorePreference = false }) {
    const publicKey = (env.VAPID_PUBLIC_KEY || '').trim();
    const privateKey = (env.VAPID_PRIVATE_KEY || '').trim();
    const subject = (env.VAPID_SUBJECT || 'mailto:contact@m1infinitas.com').trim();
    if (!publicKey || !privateKey) return { sent: 0, failed: 0, pruned: 0 };
    if (!recipient || recipient.status === false) return { sent: 0, failed: 0, pruned: 0 };
    if (!ignorePreference && recipient.prefs?.push_on_submission === false) {
      return { sent: 0, failed: 0, pruned: 0 };
    }

    const subscriptions = parsePushSubscriptions(recipient.prefs);
    if (subscriptions.length === 0) return { sent: 0, failed: 0, pruned: 0 };

    const expiredEndpoints = new Set();
    let sent = 0;
    let failed = 0;

    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await sendWebPush(sub, payload, { publicKey, privateKey, subject });
          sent += 1;
        } catch (pushErr) {
          failed += 1;
          if (pushErr?.expired) {
            expiredEndpoints.add(sub.endpoint);
          } else {
            error('Web Push delivery failed: ' + (pushErr?.message || pushErr?.status || 'unknown'));
          }
        }
      }),
    );

    if (expiredEndpoints.size > 0) {
      const remaining = subscriptions.filter((sub) => !expiredEndpoints.has(sub.endpoint));
      try {
        await api(
          '/users/' + encodeURIComponent(recipient.$id) + '/prefs',
          privileged,
          { prefs: { ...(recipient.prefs || {}), push_subscriptions: remaining } },
          'PATCH',
        );
      } catch (pruneErr) {
        error('Failed to prune expired push subscriptions: ' + (pruneErr?.message || 'unknown'));
      }
    }

    return { sent, failed, pruned: expiredEndpoints.size };
  }

  let input;
  try {
    input = req.bodyJson;
  } catch {
    return res.json({ error: 'Invalid JSON body' }, 400);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return res.json({ error: 'Invalid request body' }, 400);
  }

  try {
    const account = await api('/account', asUser);
    if (!account?.email) return res.json({ error: 'Registered account required' }, 403);

    if (input.action === 'counts') {
      const counts = Object.create(null);
      const users = await listAllUsers();
      for (const user of users) {
        if (!user.email || user.status === false) continue;
        const ids = user.prefs?.favorite_project_ids;
        if (Array.isArray(ids)) {
          for (const id of new Set(ids)) {
            if (typeof id === 'string') counts[id] = (counts[id] || 0) + 1;
          }
        }
      }
      return res.json(counts);
    }

    if (input.action === 'testPush') {
      const caller = await api('/users/' + encodeURIComponent(account.$id), privileged);
      const result = await notifyRecipientByPush({
        recipient: caller,
        ignorePreference: true,
        payload: {
          title: 'M1 hub · 消息通知已开启',
          body: '收件箱有新投递时，这里会第一时间弹出提醒。',
          url: '/#/me?tab=inbox',
          tag: 'm1-push-test',
        },
      });
      return res.json(result);
    }

    if (input.action === 'adminPushStats') {
      const caller = await api('/users/' + encodeURIComponent(account.$id), privileged);
      const isAdmin = Array.isArray(caller?.labels) && caller.labels.includes('admin');
      if (!isAdmin) return res.json({ error: 'Forbidden' }, 403);

      const [rawUsers, profiles, members] = await Promise.all([
        listAllUsers(),
        listAllDocuments('profiles'),
        listAllDocuments('members'),
      ]);
      const users = rawUsers.filter((u) => u && u.email && u.status !== false);
      const profileById = new Map(profiles.map((p) => [p.$id, p]));
      const memberByUserId = new Map(
        members
          .filter((m) => typeof m.bound_user_id === 'string' && m.bound_user_id)
          .map((m) => [m.bound_user_id, m]),
      );

      let subscribedUsers = 0;
      let totalDevices = 0;
      const subscribedMembers = [];
      const unsubscribedMembers = [];

      for (const u of users) {
        const p = profileById.get(u.$id);
        const m = memberByUserId.get(u.$id);
        const displayName = (m?.name || p?.name || u.name || u.email.split('@')[0] || '').trim();
        const rawAccountName = (p?.name || u.name || '').trim();
        const accountName = rawAccountName && rawAccountName !== displayName ? rawAccountName : '';
        const subs = u.prefs?.push_on_submission === false ? [] : parsePushSubscriptions(u.prefs);
        if (subs.length > 0) {
          subscribedUsers += 1;
          totalDevices += subs.length;
          subscribedMembers.push({
            userId: u.$id,
            name: displayName,
            accountName,
            devices: subs.length,
            isSelf: u.$id === account.$id,
          });
        } else {
          unsubscribedMembers.push({
            userId: u.$id,
            name: displayName,
            accountName,
            devices: 0,
            isSelf: u.$id === account.$id,
          });
        }
      }

      subscribedMembers.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.name.localeCompare(b.name, 'zh-CN'));
      unsubscribedMembers.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

      const selfDevices = parsePushSubscriptions(caller?.prefs).length;
      return res.json({
        totalUsers: users.length,
        subscribedUsers,
        unsubscribedUsers: Math.max(0, users.length - subscribedUsers),
        totalDevices,
        selfDevices,
        subscribedMembers,
        unsubscribedMembers,
      });
    }

    if (input.action === 'adminBroadcastPush') {
      const caller = await api('/users/' + encodeURIComponent(account.$id), privileged);
      const isAdmin = Array.isArray(caller?.labels) && caller.labels.includes('admin');
      if (!isAdmin) return res.json({ error: 'Forbidden' }, 403);

      const title = typeof input.title === 'string' ? input.title.trim() : '';
      const body = typeof input.body === 'string' ? input.body.trim() : '';
      if (!title || title.length > 60 || !body || body.length > 200) {
        return res.json({ error: 'Invalid title or body' }, 400);
      }
      const targetUrl = sanitizePushUrl(input.url);
      const testOnlySelf = input.testOnlySelf === true;
      const payload = {
        title,
        body,
        url: targetUrl,
        tag: `m1-admin-broadcast-${Date.now()}`,
        badge: 1,
      };

      if (testOnlySelf) {
        const selfSubs = parsePushSubscriptions(caller?.prefs);
        const result = await notifyRecipientByPush({
          recipient: caller,
          ignorePreference: true,
          payload,
        });
        return res.json({
          mode: 'self',
          totalUsers: 1,
          subscribedUsers: selfSubs.length > 0 ? 1 : 0,
          unsubscribedUsers: selfSubs.length > 0 ? 0 : 1,
          deliveredDevices: result.sent,
          failedDevices: result.failed,
          prunedDevices: result.pruned,
        });
      }

      const users = (await listAllUsers()).filter((u) => u && u.email && u.status !== false);
      const targets = users.filter(
        (u) => u.prefs?.push_on_submission !== false && parsePushSubscriptions(u.prefs).length > 0,
      );

      let deliveredDevices = 0;
      let failedDevices = 0;
      let prunedDevices = 0;
      const BATCH_SIZE = 8;
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const chunk = targets.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          chunk.map((recipient) => notifyRecipientByPush({ recipient, payload, ignorePreference: false })),
        );
        for (const r of results) {
          deliveredDevices += r.sent;
          failedDevices += r.failed;
          prunedDevices += r.pruned;
        }
      }

      return res.json({
        mode: 'broadcast',
        totalUsers: users.length,
        subscribedUsers: targets.length,
        unsubscribedUsers: Math.max(0, users.length - targets.length),
        deliveredDevices,
        failedDevices,
        prunedDevices,
      });
    }

    if (input.action === 'claimMemberCard') {
      if (typeof input.memberId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.memberId)) {
        return res.json({ error: 'Invalid memberId' }, 400);
      }
      const memberId = input.memberId;
      const allMembers = await listAllDocuments('members');
      const existingBound = allMembers.find((row) => row.bound_user_id === account.$id);
      if (existingBound) {
        return res.json({ error: 'already_bound', memberId: existingBound.$id }, 409);
      }
      const target = allMembers.find((row) => row.$id === memberId);
      if (!target) {
        return res.json({ error: 'member_not_found' }, 404);
      }
      if (target.bound_user_id) {
        return res.json({ error: 'card_already_claimed' }, 409);
      }

      let profileDoc = null;
      try {
        profileDoc = await api(db + 'profiles/documents/' + encodeURIComponent(account.$id), privileged);
      } catch (profileErr) {
        if (profileErr.status !== 404) throw profileErr;
      }

      const candidateNames = [profileDoc?.name, account.name].filter(
        (v) => typeof v === 'string' && v.trim().length > 0,
      );
      const match = matchMemberCard({
        memberRow: target,
        userEmail: account.email,
        candidateNames,
      });
      if (!match.matched) {
        return res.json({ error: 'match_required' }, 403);
      }

      await api(
        db + 'members/documents/' + encodeURIComponent(memberId),
        privileged,
        { data: { bound_user_id: account.$id } },
        'PATCH',
      );
      return res.json({
        claimed: true,
        memberId,
        matchedBy: match.reason,
      });
    }

    if (input.action === 'adminListBindings') {
      const caller = await api('/users/' + encodeURIComponent(account.$id), privileged);
      const isAdmin = Array.isArray(caller?.labels) && caller.labels.includes('admin');
      if (!isAdmin) return res.json({ error: 'Forbidden' }, 403);

      const [users, profiles, members] = await Promise.all([
        listAllUsers(),
        listAllDocuments('profiles'),
        listAllDocuments('members'),
      ]);
      const profileById = new Map(profiles.map((p) => [p.$id, p]));
      const cleanUsers = users
        .filter((u) => u && u.email && u.status !== false)
        .map((u) => {
          const p = profileById.get(u.$id);
          return {
            id: u.$id,
            name: (p?.name || u.name || u.email.split('@')[0] || '').trim(),
            email: u.email,
            wechat: typeof p?.wechat === 'string' ? p.wechat : '',
            isAdmin: Array.isArray(u.labels) && u.labels.includes('admin'),
          };
        });
      const cleanMembers = members
        .map((m) => ({
          id: m.$id,
          name: m.name || m.$id,
          aliases: Array.isArray(m.aliases) ? m.aliases : [],
          boundUserId: typeof m.bound_user_id === 'string' && m.bound_user_id ? m.bound_user_id : null,
          priority: typeof m.priority === 'number' ? m.priority : null,
        }))
        .sort((a, b) => (a.priority ?? 999999) - (b.priority ?? 999999) || a.name.localeCompare(b.name, 'zh-CN'));

      return res.json({ users: cleanUsers, members: cleanMembers });
    }

    if (input.action === 'adminSetMemberBinding') {
      const caller = await api('/users/' + encodeURIComponent(account.$id), privileged);
      const isAdmin = Array.isArray(caller?.labels) && caller.labels.includes('admin');
      if (!isAdmin) return res.json({ error: 'Forbidden' }, 403);

      if (typeof input.memberId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.memberId)) {
        return res.json({ error: 'Invalid memberId' }, 400);
      }
      const nextUserId =
        input.userId === null || input.userId === ''
          ? null
          : typeof input.userId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(input.userId)
            ? input.userId
            : undefined;
      if (nextUserId === undefined) {
        return res.json({ error: 'Invalid userId' }, 400);
      }

      const memberId = input.memberId;
      const allMembers = await listAllDocuments('members');
      const target = allMembers.find((row) => row.$id === memberId);
      if (!target) {
        return res.json({ error: 'member_not_found' }, 404);
      }

      if (nextUserId) {
        await api('/users/' + encodeURIComponent(nextUserId), privileged);
        // Keep 1-to-1 binding invariant: unbind any other card previously linked to this user.
        for (const row of allMembers) {
          if (row.$id !== memberId && row.bound_user_id === nextUserId) {
            await api(
              db + 'members/documents/' + encodeURIComponent(row.$id),
              privileged,
              { data: { bound_user_id: null } },
              'PATCH',
            );
          }
        }
      }

      await api(
        db + 'members/documents/' + encodeURIComponent(memberId),
        privileged,
        { data: { bound_user_id: nextUserId } },
        'PATCH',
      );
      return res.json({ updated: true, memberId, userId: nextUserId });
    }

    if (input.action === 'deleteProject') {
      if (typeof input.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.projectId)) {
        return res.json({ error: 'Invalid projectId' }, 400);
      }
      const projectId = input.projectId;
      const caller = await api('/users/' + encodeURIComponent(account.$id), privileged);
      const isAdmin = Array.isArray(caller?.labels) && caller.labels.includes('admin');

      let project;
      try {
        project = await api(db + 'projects/documents/' + encodeURIComponent(projectId), privileged);
      } catch (err) {
        if (err.status === 404) {
          return res.json({ deleted: true, alreadyMissing: true, projectId });
        }
        throw err;
      }

      const isOwner = project?.owner_id === account.$id;
      if (!isAdmin && !isOwner) {
        return res.json({ error: 'Forbidden: only the owner or an admin can delete this project' }, 403);
      }

      const fileIdsToDelete = new Set();
      if (isStoredFileId(project.cover_file_id)) {
        fileIdsToDelete.add(project.cover_file_id);
      }

      // 1. Delete all updates tied to this project and collect their media file IDs.
      const updates = await listAllDocuments('updates', [{ method: 'equal', attribute: 'project_id', values: [projectId] }]);
      for (const update of updates) {
        if (Array.isArray(update.file_ids)) {
          for (const fid of update.file_ids) {
            if (isStoredFileId(fid)) fileIdsToDelete.add(fid);
          }
        }
        try {
          await api(db + 'updates/documents/' + encodeURIComponent(update.$id), privileged, undefined, 'DELETE');
        } catch (err) {
          if (err.status !== 404) throw err;
        }
      }

      // 2. Delete all project submissions tied to this project.
      const submissions = await listAllDocuments('project_submissions', [
        { method: 'equal', attribute: 'project_id', values: [projectId] },
      ]);
      for (const sub of submissions) {
        try {
          await api(db + 'project_submissions/documents/' + encodeURIComponent(sub.$id), privileged, undefined, 'DELETE');
        } catch (err) {
          if (err.status !== 404) throw err;
        }
      }

      // 3. Delete project media files safely (never touch any user's profile avatar).
      let deletedFiles = 0;
      if (fileIdsToDelete.size > 0) {
        const profiles = await listAllDocuments('profiles');
        const protectedAvatars = new Set(
          profiles.map((p) => p?.avatar_file_id).filter((fid) => isStoredFileId(fid)),
        );
        for (const fid of fileIdsToDelete) {
          if (protectedAvatars.has(fid)) continue;
          try {
            await api(
              '/storage/buckets/' + encodeURIComponent(bucketId) + '/files/' + encodeURIComponent(fid),
              privileged,
              undefined,
              'DELETE',
            );
            deletedFiles += 1;
          } catch (err) {
            if (err.status !== 404) {
              error(`Failed deleting project media ${fid}: ${err.message || err.status}`);
            }
          }
        }
      }

      // 4. Remove the deleted project from any user's saved favorite_project_ids.
      let cleanedFavorites = 0;
      try {
        const users = await listAllUsers();
        for (const user of users) {
          const favs = user?.prefs?.favorite_project_ids;
          if (!Array.isArray(favs) || !favs.includes(projectId)) continue;
          const nextFavs = favs.filter((id) => id !== projectId);
          await api(
            '/users/' + encodeURIComponent(user.$id) + '/prefs',
            privileged,
            { prefs: { ...(user.prefs || {}), favorite_project_ids: nextFavs } },
            'PATCH',
          );
          cleanedFavorites += 1;
        }
      } catch (favErr) {
        error('Failed cleaning favorite_project_ids: ' + (favErr?.message || favErr?.status || 'unknown'));
      }

      // 5. Finally delete the project document itself.
      try {
        await api(db + 'projects/documents/' + encodeURIComponent(projectId), privileged, undefined, 'DELETE');
      } catch (err) {
        if (err.status !== 404) throw err;
      }

      return res.json({
        deleted: true,
        projectId,
        deletedBy: isAdmin && !isOwner ? 'admin' : 'owner',
        deletedUpdates: updates.length,
        deletedSubmissions: submissions.length,
        deletedFiles,
        cleanedFavorites,
      });
    }

    if (input.action !== 'send' || typeof input.projectId !== 'string' || !input.projectId) {
      return res.json({}, 400);
    }

    const snapshot = input.snapshot;
    const limits = { name: 100, wechat: 100, bio: 4000, note: 500 };
    if (
      !snapshot ||
      typeof snapshot !== 'object' ||
      !Object.entries(limits).every(([key, limit]) => typeof snapshot[key] === 'string' && snapshot[key].length <= limit) ||
      !snapshot.name.trim() ||
      !Array.isArray(snapshot.tags) ||
      snapshot.tags.length > 100 ||
      !snapshot.tags.every((tag) => typeof tag === 'string' && tag.length <= 100)
    ) {
      return res.json({}, 400);
    }

    const project = await api(db + 'projects/documents/' + encodeURIComponent(input.projectId), asUser);
    if (!project.owner_id || typeof project.owner_id !== 'string') {
      return res.json({ error: 'Invalid project owner' }, 400);
    }
    if (project.status !== 'active') return res.json({ error: 'Project is not active' }, 403);
    if (project.owner_id === account.$id) return res.json({}, 403);

    const documentId = createHash('sha256')
      .update(JSON.stringify([account.$id, project.$id]))
      .digest('hex')
      .slice(0, 36);
    const cleanCard = {
      name: snapshot.name.trim(),
      wechat: snapshot.wechat.trim(),
      bio: snapshot.bio,
      tags: snapshot.tags,
      note: snapshot.note.trim(),
    };
    const projectTitle = typeof project.title === 'string' ? project.title.slice(0, 80) : '';
    const data = {
      sender_id: account.$id,
      recipient_id: project.owner_id,
      project_id: project.$id,
      project_title: projectTitle,
      snapshot: JSON.stringify(cleanCard),
    };

    let created = false;
    try {
      await api(db + 'project_submissions/documents', privileged, {
        documentId,
        data,
        permissions: [account.$id, project.owner_id].map((id) => 'read("user:' + id + '")'),
      });
      created = true;
    } catch (err) {
      if (err.status !== 409) throw err;
    }

    if (created) {
      try {
        const recipient = await api('/users/' + encodeURIComponent(project.owner_id), privileged);
        const [mailRes, pushRes] = await Promise.allSettled([
          notifyRecipientByEmail({ recipient, projectTitle, card: cleanCard }),
          notifyRecipientByPush({
            recipient,
            payload: {
              title: `《${projectTitle || '未命名项目'}》收到新投递`,
              body: `${cleanCard.name}${cleanCard.note ? `：${cleanCard.note.slice(0, 60)}` : ' 向你的项目投递了名片，点击查看'}`,
              url: '/#/me?tab=inbox',
              tag: `m1-submission-${project.$id}`,
              badge: 1,
            },
          }),
        ]);
        if (mailRes.status === 'rejected') {
          error('Submission email notification failed: ' + (mailRes.reason?.message || mailRes.reason?.status || 'unknown'));
        }
        if (pushRes.status === 'rejected') {
          error('Submission push notification failed: ' + (pushRes.reason?.message || pushRes.reason?.status || 'unknown'));
        }
      } catch (notifyErr) {
        error('Submission notification lookup failed: ' + (notifyErr?.message || notifyErr?.status || 'unknown'));
      }
    }

    return res.json({ sent: true });
  } catch (err) {
    error('Project interaction failed (' + (err.status || 500) + '): ' + (err.message || 'unknown'));
    return res.json({ error: 'Request failed' }, err.status || 500);
  }
}
