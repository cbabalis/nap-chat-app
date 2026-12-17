// Choices offered on the invite sheet. Kept free of zod so the browser bundle stays small.
export const INVITE_EXPIRY_HOURS = [24, 168, 720] as const;
export const HISTORY_DAYS = [7, 30] as const;
