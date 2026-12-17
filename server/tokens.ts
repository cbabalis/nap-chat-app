import { createHash, randomBytes, randomInt } from "node:crypto";

/** 32 random bytes, base64url. Used for session cookies and invite links. */
export const newToken = () => randomBytes(32).toString("base64url");
export const newSigninCode = () => String(randomInt(0, 100_000_000)).padStart(8, "0");
/** Only this hash is ever stored. */
export const hashToken = (value: string) => createHash("sha256").update(value).digest();
