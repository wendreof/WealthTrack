import { describe, expect, it } from "vitest"
import {
  arrayBufferToBase64Url,
  isPushSupported,
  subscriptionRow,
  urlBase64ToUint8Array,
} from "@/lib/push-subscribe"

describe("isPushSupported", () => {
  it("requires service worker, PushManager and Notification", () => {
    expect(isPushSupported({})).toBe(false)
    expect(isPushSupported({ serviceWorker: {} })).toBe(false)
    expect(isPushSupported({ serviceWorker: {}, PushManager: {} })).toBe(false)
    expect(isPushSupported({ serviceWorker: {}, PushManager: {}, Notification: {} })).toBe(true)
  })
})

describe("urlBase64ToUint8Array", () => {
  it("decodes url-safe base64 and restores padding", () => {
    expect(Array.from(urlBase64ToUint8Array("AQID"))).toEqual([1, 2, 3])
    expect(Array.from(urlBase64ToUint8Array("AQI"))).toEqual([1, 2])
  })

  it("maps - and _ to + and /", () => {
    const bytes = urlBase64ToUint8Array("-_-_")
    expect(Array.from(bytes)).toEqual([251, 255, 191])
  })

  it("roundtrips through arrayBufferToBase64Url", () => {
    const original = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    const encoded = arrayBufferToBase64Url(original.buffer as ArrayBuffer)
    expect(Array.from(urlBase64ToUint8Array(encoded))).toEqual(Array.from(original))
  })
})

describe("arrayBufferToBase64Url", () => {
  it("emits url-safe base64 without padding", () => {
    const buffer = new Uint8Array([251, 239, 190]).buffer as ArrayBuffer
    expect(arrayBufferToBase64Url(buffer)).toBe("----")
    expect(arrayBufferToBase64Url(new Uint8Array([1, 2, 3]).buffer as ArrayBuffer)).toBe("AQID")
  })
})

describe("subscriptionRow", () => {
  const sub = {
    endpoint: "https://push.example.com/abc",
    getKey: (name: "p256dh" | "auth") =>
      name === "p256dh"
        ? (new Uint8Array([1, 2, 3]).buffer as ArrayBuffer)
        : (new Uint8Array([4, 5, 6]).buffer as ArrayBuffer),
  }

  it("builds an insert payload that carries user_id for the RLS with check", () => {
    expect(subscriptionRow(sub, "user-1")).toEqual({
      user_id: "user-1",
      endpoint: "https://push.example.com/abc",
      p256dh: "AQID",
      auth: "BAUG",
    })
  })

  it("rejects a subscription without encryption keys", () => {
    expect(() =>
      subscriptionRow({ endpoint: "e", getKey: () => null }, "user-1"),
    ).toThrow(/encryption keys/)
  })
})
