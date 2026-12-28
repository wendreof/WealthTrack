import type { SupabaseClient } from "@supabase/supabase-js"

// Public VAPID key — it ships in the browser bundle by design. The private key
// exists only as an Edge Function secret and never in this repository.
export const VAPID_PUBLIC_KEY =
  "BM8pEfGCfKiyNDQ5uDkV9eJqnZZeLm5-HtC-zn1O0ZExjS15JMFFGBjHlh7swR8k5eyXBNOOpdJHPvBZaHaTvtI"

export type PushSupportEnv = {
  serviceWorker?: unknown
  PushManager?: unknown
  Notification?: unknown
}

export function isPushSupported(env: PushSupportEnv): boolean {
  return "serviceWorker" in env && "PushManager" in env && "Notification" in env
}

export function currentPushSupport(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false
  return isPushSupported({
    serviceWorker: navigator.serviceWorker,
    PushManager: window.PushManager,
    Notification: window.Notification,
  })
}

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/")
  const binary = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] as number)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export type SubscriptionRow = {
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
}

export type KeyedSubscription = {
  endpoint: string
  getKey(name: "p256dh" | "auth"): ArrayBuffer | null
}

export function subscriptionRow(sub: KeyedSubscription, userId: string): SubscriptionRow {
  const p256dh = sub.getKey("p256dh")
  const auth = sub.getKey("auth")
  if (!p256dh || !auth) throw new Error("Push subscription is missing encryption keys")
  return {
    user_id: userId,
    endpoint: sub.endpoint,
    p256dh: arrayBufferToBase64Url(p256dh),
    auth: arrayBufferToBase64Url(auth),
  }
}

async function ensureRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return await navigator.serviceWorker.register("/sw.js")
  } catch {
    return null
  }
}

async function saveSubscription(
  supabase: SupabaseClient,
  sub: PushSubscription,
  userId: string,
): Promise<void> {
  const row = subscriptionRow(sub, userId)
  const { error } = await supabase
    .from("push_subscriptions")
    .upsert(row, { onConflict: "endpoint" })
  if (error) throw error
  const { error: pruneError } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", userId)
    .neq("endpoint", row.endpoint)
  if (pruneError) throw pruneError
}

export type EnablePushResult = "enabled" | "denied" | "unsupported" | "error"

export async function enablePush(
  supabase: SupabaseClient,
  userId: string,
): Promise<EnablePushResult> {
  if (!currentPushSupport()) return "unsupported"
  try {
    const permission = await Notification.requestPermission()
    if (permission !== "granted") return "denied"
    const registration = await ensureRegistration()
    if (!registration) return "unsupported"
    let sub = await registration.pushManager.getSubscription()
    if (!sub) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      })
    }
    await saveSubscription(supabase, sub, userId)
    return "enabled"
  } catch {
    return "error"
  }
}

export async function disablePush(
  supabase: SupabaseClient,
  userId: string,
): Promise<"disabled" | "unsupported"> {
  if (!currentPushSupport()) return "unsupported"
  const registration = await navigator.serviceWorker.getRegistration()
  if (registration) {
    const sub = await registration.pushManager.getSubscription()
    if (sub) {
      const endpoint = sub.endpoint
      await sub.unsubscribe()
      const { error } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint)
        .eq("user_id", userId)
      if (error) throw error
    }
  }
  return "disabled"
}

export type SyncPushResult = "synced" | "unsupported" | "idle" | "error"

export async function syncPushOnOpen(
  supabase: SupabaseClient,
  userId: string,
): Promise<SyncPushResult> {
  if (!currentPushSupport() || Notification.permission !== "granted") return "idle"
  try {
    const registration = await ensureRegistration()
    if (!registration) return "idle"
    let sub = await registration.pushManager.getSubscription()
    if (!sub) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      })
    }
    await saveSubscription(supabase, sub, userId)
    return "synced"
  } catch {
    return "error"
  }
}
