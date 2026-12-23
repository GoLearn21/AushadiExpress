/* Runs inside the service worker: shows a message from Rally, and opens what it is about when tapped. */
self.addEventListener("push", (event) => {
  let message = {};
  try { message = event.data.json(); } catch { /* A push must always show something, even one we can't read. */ }
  event.waitUntil(self.registration.showNotification(message.title || "Something new on Rally", {
    body: message.body || "Tap to see it.", icon: "/icon.svg", data: { link: message.link || "/messages" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const home = self.location.origin, to = new URL(event.notification.data?.link ?? "/", home), href = to.origin === home ? to.href : `${home}/`;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (!open) return self.clients.openWindow(href);
    await open.focus();
    // A page this worker doesn't control yet can't be moved.
    return open.navigate(href).catch(() => self.clients.openWindow(href));
  })());
});
