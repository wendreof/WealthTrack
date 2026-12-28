self.addEventListener("push", (event) => {
  let title = "WealthTrack"
  let body = "Você tem uma nova atualização."
  try {
    const data = event.data ? event.data.json() : null
    if (data) {
      if (typeof data.title === "string" && data.title) title = data.title
      if (typeof data.body === "string" && data.body) body = data.body
    }
  } catch {}
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
    }),
  )
})

self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) client.postMessage({ type: "pushsubscriptionchange" })
      }),
  )
})
