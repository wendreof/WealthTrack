export function onPushSubscriptionChange(handler: () => void): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => {}
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string } | null
    if (data && data.type === "pushsubscriptionchange") handler()
  }
  navigator.serviceWorker.addEventListener("message", onMessage)
  return () => navigator.serviceWorker.removeEventListener("message", onMessage)
}
