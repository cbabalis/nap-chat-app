// Server state for families, members, children and invites (docs/spec/02). Entries are not here:
// they are local-first and arrive with Dexie in M3.
import { QueryCache, QueryClient, useQuery } from "@tanstack/react-query";
import type {
  ArchivedChild,
  AuditRow,
  CareMember,
  Child,
  Device,
  Family,
  FamilyMember,
  MemberDetail,
  PendingInvite,
  ReminderPrefs,
} from "../../shared/api.ts";
import { rememberExercises, type CarePlan } from "../../shared/care.ts";
import { rememberCustom, type CustomTracker } from "../../shared/custom.ts";
import type { SavedQuery } from "../../shared/insights.ts";
import type { CareNotes } from "../../shared/sessions.ts";
import { api, ApiError } from "./api";
import { cachedFamily, cachedMe } from "./cache";

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      // Signed out elsewhere: let the guard notice.
      if (error instanceof ApiError && error.status === 401) {
        void queryClient.invalidateQueries({ queryKey: ["me"] });
      }
    },
  }),
  defaultOptions: {
    queries: {
      // Fail (and offer a retry) when offline, instead of pausing forever.
      networkMode: "always",
      retry: (count, error) => !(error instanceof ApiError) && count < 2,
      staleTime: 30_000,
    },
    mutations: { networkMode: "always" },
  },
});

/** `data === null` means signed out; an error means offline with nothing cached. */
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: cachedMe });

function useFamilyResource<T>(familyId: string | null | undefined, resource: string, on = true) {
  return useQuery({
    queryKey: ["family", familyId, resource],
    queryFn: () =>
      cachedFamily(familyId!, resource, () =>
        api<T>("GET", `/api/families/${familyId}${resource && `/${resource}`}`),
      ),
    enabled: !!familyId && on,
  });
}

export const useFamily = (id?: string | null) => useFamilyResource<Family>(id, "");
export const useChildren = (id?: string | null) => useFamilyResource<Child[]>(id, "children");
export const useMembers = (id?: string | null, on = true) =>
  useFamilyResource<FamilyMember[]>(id, "members", on);
export const useCare = (id?: string | null, on = true) =>
  useFamilyResource<CareMember[]>(id, "care", on);
export const useInvites = (id?: string | null, on = true) =>
  useFamilyResource<PendingInvite[]>(id, "invites", on);
export const useMember = (id: string | null | undefined, userId: string) =>
  useFamilyResource<MemberDetail>(id, `members/${userId}`);
export const useArchived = (id?: string | null, on = true) =>
  useFamilyResource<ArchivedChild[]>(id, "archived-children", on);
export const useHistory = (id?: string | null, on = true) =>
  useFamilyResource<AuditRow[]>(id, "history", on);
/**
 * The family's own trackers (M14). Also teaches the device their definitions, so that an entry
 * of one is named and drawn wherever it shows up: any screen that shows entries calls this, and
 * is drawn again when the list arrives.
 */
export const useCustomTrackers = (id?: string | null, on = true) =>
  useQuery({
    queryKey: ["family", id, "custom-trackers"],
    queryFn: async () => {
      const list = await cachedFamily(id!, "custom-trackers", () =>
        api<CustomTracker[]>("GET", `/api/families/${id}/custom-trackers`),
      );
      rememberCustom(list);
      return list;
    },
    enabled: !!id && on,
  });
/**
 * The goals and exercises this person may read (docs/spec/16), kept for offline. Also teaches the
 * device the exercises' titles, so that their practice entries are named.
 */
export const useCarePlan = (id?: string | null, on = true) =>
  useQuery({
    queryKey: ["family", id, "care-plan"],
    queryFn: async () => {
      const plan = await cachedFamily(id!, "care-plan", () =>
        api<CarePlan>("GET", `/api/families/${id}/care-plan`),
      );
      rememberExercises(plan.exercises);
      return plan;
    },
    enabled: !!id && on,
  });
/** Session notes and the parents' questions (M17): for parents and specialists only. */
export const useCareNotes = (id?: string | null, on = true) =>
  useFamilyResource<CareNotes>(id, "care-notes", on);
export const useSavedQueries = (id?: string | null, on = true) =>
  useFamilyResource<SavedQuery[]>(id, "saved-queries", on);
/** Who has the family open now (docs/spec/06). Not kept offline: it is only true now. */
export const usePresence = (id?: string | null, on = true) =>
  useQuery({
    queryKey: ["presence", id],
    queryFn: () => api<string[]>("GET", `/api/families/${id}/presence`),
    enabled: !!id && on,
    refetchInterval: 60_000,
  });
export const useReminderPrefs = (id?: string | null) =>
  useQuery({
    queryKey: ["reminders", id],
    queryFn: () => api<ReminderPrefs>("GET", `/api/families/${id}/reminders`),
    enabled: !!id,
  });
export const useDevices = () =>
  useQuery({ queryKey: ["devices"], queryFn: () => api<Device[]>("GET", "/api/me/devices") });

/** After a change to the family: everything about it may be different, and who I am in it. */
export const refreshFamily = (familyId: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["family", familyId] }),
    queryClient.invalidateQueries({ queryKey: ["me"] }),
  ]);
