import type { Models } from 'appwrite';
import { env } from '@/lib/env';
import { updateAccountPreferences } from '@/services/preferences';
import { sendTestPush } from '@/services/projectInteractions';

export interface StoredPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  updatedAt?: string;
}

const PROMPT_DISMISSED_PREFIX = 'm1:push-prompt-dismissed:v1:';
const MAX_STORED_DEVICES = 6;

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    !env.demoMode &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    Boolean(env.vapidPublicKey)
  );
}

export function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return isIos && !standalone;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function readPushNotificationPref(
  user: Models.User<Models.Preferences> | null | undefined,
): boolean {
  if (!user || !isPushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  if (user.prefs?.push_on_submission === false) return false;
  const list = parseStoredSubscriptions(user.prefs);
  return list.length > 0;
}

export function hasDismissedPushPrompt(userId: string): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    return localStorage.getItem(PROMPT_DISMISSED_PREFIX + userId) === '1';
  } catch {
    return false;
  }
}

export function dismissPushPrompt(userId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PROMPT_DISMISSED_PREFIX + userId, '1');
  } catch {
    // Ignore storage errors.
  }
}

function parseStoredSubscriptions(prefs: Record<string, unknown> | undefined): StoredPushSubscription[] {
  const raw = prefs?.push_subscriptions;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is StoredPushSubscription =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as StoredPushSubscription).endpoint === 'string' &&
      typeof (item as StoredPushSubscription).keys?.p256dh === 'string' &&
      typeof (item as StoredPushSubscription).keys?.auth === 'string',
  );
}

function serializeSubscription(sub: PushSubscription): StoredPushSubscription | null {
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return null;
  return {
    endpoint: json.endpoint,
    keys: {
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
    },
    updatedAt: new Date().toISOString(),
  };
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  const base = import.meta.env.BASE_URL || '/';
  const existing = await navigator.serviceWorker.getRegistration(base);
  if (!existing) {
    await navigator.serviceWorker.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' });
  }
  return navigator.serviceWorker.ready;
}

async function upsertSubscriptionInPrefs(
  user: Models.User<Models.Preferences>,
  entry: StoredPushSubscription,
): Promise<void> {
  const existing = parseStoredSubscriptions(user.prefs).filter(
    (item) => item.endpoint !== entry.endpoint,
  );
  const next = [...existing, entry].slice(-MAX_STORED_DEVICES);
  await updateAccountPreferences({
    push_on_submission: true,
    push_subscriptions: next,
  });
}

export async function enablePushNotifications(
  user: Models.User<Models.Preferences>,
  options: { sendWelcomeTest?: boolean } = {},
): Promise<{ ok: true } | { ok: false; reason: 'unsupported' | 'denied' | 'default' | 'error' }> {
  if (!isPushSupported() || !env.vapidPublicKey) {
    return { ok: false, reason: 'unsupported' };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission === 'denied') {
    return { ok: false, reason: 'denied' };
  }
  if (permission !== 'granted') {
    return { ok: false, reason: 'default' };
  }

  try {
    const registration = await getReadyRegistration();
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey),
      });
    }
    const serialized = serializeSubscription(subscription);
    if (!serialized) return { ok: false, reason: 'error' };

    await upsertSubscriptionInPrefs(user, serialized);
    dismissPushPrompt(user.$id);

    if (options.sendWelcomeTest) {
      void sendTestPush().catch(() => undefined);
    }
    return { ok: true };
  } catch (err) {
    console.warn('[push] failed to subscribe', err);
    return { ok: false, reason: 'error' };
  }
}

export async function disablePushNotifications(
  user: Models.User<Models.Preferences>,
): Promise<void> {
  let removedEndpoint: string | null = null;
  if (isPushSupported()) {
    try {
      const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL || '/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        removedEndpoint = subscription.endpoint;
        await subscription.unsubscribe().catch(() => undefined);
      }
    } catch {
      // Proceed to update account preference even if browser unsubscribe fails.
    }
  }
  const existing = parseStoredSubscriptions(user.prefs);
  const remaining = removedEndpoint
    ? existing.filter((item) => item.endpoint !== removedEndpoint)
    : existing;
  await updateAccountPreferences({
    push_on_submission: false,
    push_subscriptions: remaining,
  });
}

export async function syncCurrentPushSubscription(
  user: Models.User<Models.Preferences>,
): Promise<void> {
  if (!isPushSupported() || !env.vapidPublicKey) return;
  if (Notification.permission !== 'granted') return;
  if (user.prefs?.push_on_submission === false) return;

  try {
    const registration = await getReadyRegistration();
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(env.vapidPublicKey),
      });
    }
    const serialized = serializeSubscription(subscription);
    if (!serialized) return;

    const stored = parseStoredSubscriptions(user.prefs);
    const alreadySynced = stored.some(
      (item) =>
        item.endpoint === serialized.endpoint &&
        item.keys.p256dh === serialized.keys.p256dh &&
        item.keys.auth === serialized.keys.auth,
    );
    if (!alreadySynced) {
      await upsertSubscriptionInPrefs(user, serialized);
    }
  } catch {
    // Non-fatal background sync.
  }
}

export function syncAppBadge(unreadCount: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (unreadCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(unreadCount).catch(() => undefined);
    } else if (unreadCount <= 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Ignore badge API errors on unsupported platforms.
  }
}
