// Web Push for Nap Chat (M13, docs/spec/11). Pulled into the generated service worker by
// workbox.importScripts in vite.config.ts. A push carries only a title, a line of text, a tag
// and a path in this app (server/reminders.ts): nothing else about the child.

/** Only a path of this app, never another site. */
function samePath(url) {
  try {
    const u = new URL(typeof url === "string" ? url : "/", self.location.origin);
    return u.origin === self.location.origin ? u.pathname + u.search : "/";
  } catch {
    return "/";
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" ? data.title : "Nap Chat";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      icon: "/icons/icon-192.png",
      lang: "el",
      data: { url: samePath(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = samePath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      const mine = open.find((c) => new URL(c.url).origin === self.location.origin);
      if (mine) {
        return mine.focus().then((c) => (c && "navigate" in c ? c.navigate(path) : c));
      }
      return self.clients.openWindow(path);
    }),
  );
});
