/** UUID v7: time-ordered, made on the device so entries can be created offline. */
export function uuidv7(now = Date.now()): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let t = now;
  for (let i = 5; i >= 0; i--) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Names this device in hybrid logical clocks. Not a secret, and not tied to a person. */
export function deviceId(): string {
  let id = localStorage.getItem("cm.device");
  if (!id) {
    id = uuidv7().replaceAll("-", "").slice(-12);
    localStorage.setItem("cm.device", id);
  }
  return id;
}
