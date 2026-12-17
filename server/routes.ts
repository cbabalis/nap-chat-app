import { createCustomTracker, listCustomTrackers, updateCustomTracker } from "./customTrackers.ts";
import { getPrefs, pushKey, putPrefs, subscribe, unsubscribe } from "./push.ts";
import { homeSummary } from "./school.ts";
import type { Context } from "hono";
import { signInWithCode, signOut } from "./auth.ts";
import {
  createChild,
  deleteChild,
  listArchivedChildren,
  updateChild,
  updateChildTrackers,
} from "./children.ts";
import {
  createMyCode,
  deleteAccount,
  listDevices,
  signOutAll,
  signOutDevice,
  updateMe,
} from "./account.ts";
import { deleteFamily, listHistory, updateFamily } from "./settings.ts";
import {
  getMember,
  issueCode,
  leaveFamily,
  removeMember,
  transferOwnership,
  updateMember,
} from "./members.ts";
import { getPhoto, uploadPhoto } from "./photos.ts";
import { exportEntries, pullEntries, pushEntries, renameActivity } from "./entries.ts";
import { setDayTag } from "./dayTags.ts";
import { createSavedQuery, deleteSavedQuery, listSavedQueries } from "./savedQueries.ts";
import { events, presence } from "./events.ts";
import { createFamily, getFamily, listChildren, listMembers } from "./families.ts";
import { acceptInvite, createInvite, listInvites, previewInvite, revokeInvite } from "./invites.ts";
import { listCare, logCareView, setCareState } from "./care.ts";
import { setPack } from "./packs.ts";
import { createQuestion, createSession, getNotes, updateSession } from "./sessions.ts";
import { createExercise, createGoal, getPlan, updateExercise, updateGoal } from "./goals.ts";
import { getMe } from "./me.ts";
import type { AppEnv } from "./types.ts";

/**
 * The one table of every URL the server answers under /api (docs/spec/15, SEC-38).
 *
 * Closed by default: a route without an explicit `guard` is 'user' (needs a signed-in session).
 * - 'public': no session needed. Must be justified; keep this list short.
 * - 'user':   a valid session cookie.
 * - 'member': a session AND an active membership of the family in `:familyId`
 *             (a stranger gets 404, never 403, so family ids can't be probed).
 */
export type Guard = "public" | "user" | "member";
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface Route {
  method: Method;
  path: string;
  guard?: Guard;
  /** Rate-limited per IP (SEC-39). */
  limited?: boolean;
  handler: (c: Context<AppEnv>) => Response | Promise<Response>;
}

export const DEFAULT_GUARD: Guard = "user";

export function guardOf(route: Route): Guard {
  return route.guard ?? DEFAULT_GUARD;
}

export const routes: Route[] = [
  {
    method: "GET",
    path: "/api/health",
    guard: "public",
    handler: async (c) => {
      try {
        await c.get("sql")`select 1`;
        return c.json({ ok: true, db: true });
      } catch {
        return c.json({ ok: false, db: false }, 503);
      }
    },
  },
  // Invite tokens travel in the body, never in the path (SEC-12, SEC-43).
  {
    method: "POST",
    path: "/api/invites/preview",
    guard: "public",
    limited: true,
    handler: previewInvite,
  },
  {
    method: "POST",
    path: "/api/invites/accept",
    guard: "public",
    limited: true,
    handler: acceptInvite,
  },
  {
    method: "POST",
    path: "/api/auth/signin-code",
    guard: "public",
    limited: true,
    handler: signInWithCode,
  },
  { method: "POST", path: "/api/auth/signout", limited: true, handler: signOut },
  { method: "GET", path: "/api/me", handler: getMe },
  { method: "POST", path: "/api/families", handler: createFamily },
  { method: "GET", path: "/api/families/:familyId", guard: "member", handler: getFamily },
  {
    method: "GET",
    path: "/api/families/:familyId/children",
    guard: "member",
    handler: listChildren,
  },
  { method: "GET", path: "/api/families/:familyId/members", guard: "member", handler: listMembers },
  {
    method: "GET",
    path: "/api/families/:familyId/home-summary",
    guard: "member",
    handler: homeSummary,
  },
  { method: "GET", path: "/api/families/:familyId/invites", guard: "member", handler: listInvites },
  {
    method: "POST",
    path: "/api/families/:familyId/invites",
    guard: "member",
    handler: createInvite,
  },
  {
    method: "DELETE",
    path: "/api/families/:familyId/invites/:inviteId",
    guard: "member",
    handler: revokeInvite,
  },
  {
    method: "GET",
    path: "/api/families/:familyId/entries",
    guard: "member",
    handler: pullEntries,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/entries/batch",
    guard: "member",
    handler: pushEntries,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/activities/rename",
    guard: "member",
    handler: renameActivity,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/day-tags",
    guard: "member",
    handler: setDayTag,
  },
  {
    method: "GET",
    path: "/api/families/:familyId/custom-trackers",
    guard: "member",
    handler: listCustomTrackers,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/custom-trackers",
    guard: "member",
    handler: createCustomTracker,
  },
  {
    method: "PUT",
    path: "/api/families/:familyId/custom-trackers/:trackerId",
    guard: "member",
    handler: updateCustomTracker,
  },
  {
    method: "GET",
    path: "/api/families/:familyId/saved-queries",
    guard: "member",
    handler: listSavedQueries,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/saved-queries",
    guard: "member",
    handler: createSavedQuery,
  },
  {
    method: "DELETE",
    path: "/api/families/:familyId/saved-queries/:queryId",
    guard: "member",
    handler: deleteSavedQuery,
  },
  {
    method: "GET",
    path: "/api/families/:familyId/export",
    guard: "member",
    handler: exportEntries,
  },
  { method: "PATCH", path: "/api/families/:familyId", guard: "member", handler: updateFamily },
  { method: "DELETE", path: "/api/families/:familyId", guard: "member", handler: deleteFamily },
  { method: "GET", path: "/api/families/:familyId/history", guard: "member", handler: listHistory },
  {
    method: "GET",
    path: "/api/families/:familyId/members/:userId",
    guard: "member",
    handler: getMember,
  },
  {
    method: "PATCH",
    path: "/api/families/:familyId/members/:userId",
    guard: "member",
    handler: updateMember,
  },
  {
    method: "DELETE",
    path: "/api/families/:familyId/members/:userId",
    guard: "member",
    handler: removeMember,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/members/:userId/signin-code",
    guard: "member",
    handler: issueCode,
  },
  { method: "GET", path: "/api/families/:familyId/care", guard: "member", handler: listCare },
  {
    method: "POST",
    path: "/api/families/:familyId/care/views",
    guard: "member",
    handler: logCareView,
  },
  {
    method: "PUT",
    path: "/api/families/:familyId/care/:userId",
    guard: "member",
    handler: setCareState,
  },
  { method: "GET", path: "/api/families/:familyId/care-plan", guard: "member", handler: getPlan },
  { method: "POST", path: "/api/families/:familyId/goals", guard: "member", handler: createGoal },
  {
    method: "PATCH",
    path: "/api/families/:familyId/goals/:goalId",
    guard: "member",
    handler: updateGoal,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/exercises",
    guard: "member",
    handler: createExercise,
  },
  {
    method: "PATCH",
    path: "/api/families/:familyId/exercises/:exerciseId",
    guard: "member",
    handler: updateExercise,
  },
  { method: "GET", path: "/api/families/:familyId/care-notes", guard: "member", handler: getNotes },
  {
    method: "POST",
    path: "/api/families/:familyId/care-sessions",
    guard: "member",
    handler: createSession,
  },
  {
    method: "PATCH",
    path: "/api/families/:familyId/care-sessions/:sessionId",
    guard: "member",
    handler: updateSession,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/care-questions",
    guard: "member",
    handler: createQuestion,
  },
  {
    method: "PUT",
    path: "/api/families/:familyId/packs/:pack",
    guard: "member",
    handler: setPack,
  },
  { method: "POST", path: "/api/families/:familyId/leave", guard: "member", handler: leaveFamily },
  {
    method: "POST",
    path: "/api/families/:familyId/transfer",
    guard: "member",
    handler: transferOwnership,
  },
  {
    method: "POST",
    path: "/api/families/:familyId/children",
    guard: "member",
    handler: createChild,
  },
  {
    method: "GET",
    path: "/api/families/:familyId/archived-children",
    guard: "member",
    handler: listArchivedChildren,
  },
  {
    method: "PATCH",
    path: "/api/families/:familyId/children/:childId",
    guard: "member",
    handler: updateChild,
  },
  {
    method: "PUT",
    path: "/api/families/:familyId/children/:childId/trackers",
    guard: "member",
    handler: updateChildTrackers,
  },
  {
    method: "DELETE",
    path: "/api/families/:familyId/children/:childId",
    guard: "member",
    handler: deleteChild,
  },
  { method: "POST", path: "/api/families/:familyId/photos", guard: "member", handler: uploadPhoto },
  {
    method: "GET",
    path: "/api/families/:familyId/photos/:photoId",
    guard: "member",
    handler: getPhoto,
  },
  { method: "PATCH", path: "/api/me", handler: updateMe },
  { method: "GET", path: "/api/push/key", handler: pushKey },
  { method: "POST", path: "/api/me/push", limited: true, handler: subscribe },
  { method: "DELETE", path: "/api/me/push", handler: unsubscribe },
  {
    method: "GET",
    path: "/api/families/:familyId/reminders",
    guard: "member",
    handler: getPrefs,
  },
  {
    method: "PUT",
    path: "/api/families/:familyId/reminders",
    guard: "member",
    handler: putPrefs,
  },
  {
    method: "GET",
    path: "/api/families/:familyId/presence",
    guard: "member",
    handler: presence,
  },
  { method: "DELETE", path: "/api/me", handler: deleteAccount },
  { method: "GET", path: "/api/me/devices", handler: listDevices },
  { method: "DELETE", path: "/api/me/devices/:deviceId", handler: signOutDevice },
  { method: "POST", path: "/api/me/signout-all", handler: signOutAll },
  { method: "POST", path: "/api/me/signin-code", handler: createMyCode },
  // Live updates: carries no data, only which family to pull.
  { method: "GET", path: "/api/events", handler: events },
];
