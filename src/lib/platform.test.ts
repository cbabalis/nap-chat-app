import { describe, expect, it } from "vitest";
import { platformOf, shortcutMayLog } from "./platform";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.0 Safari/605.1.15";

describe("platform", () => {
  it("tells Safari on iOS from other browsers there", () => {
    expect(platformOf(IPHONE, 5)).toBe("ios-safari");
    expect(platformOf(`${IPHONE} CriOS/120`, 5)).toBe("ios-other");
    expect(platformOf(MAC, 5)).toBe("ios-safari"); // an iPad
    expect(platformOf(MAC, 0)).toBe("other");
    expect(platformOf("Mozilla/5.0 (Linux; Android 14) Chrome/120", 5)).toBe("other");
  });

  it("lets only a shortcut in the installed app log by itself (SEC-27)", () => {
    expect(shortcutMayLog("shortcut", true)).toBe(true);
    expect(shortcutMayLog("shortcut", false)).toBe(false);
    expect(shortcutMayLog(null, true)).toBe(false);
    expect(shortcutMayLog("pwa", true)).toBe(false);
  });
});
