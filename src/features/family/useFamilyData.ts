// What every family management screen starts from: who I am and what I may do.
import { can, type Action, type Member } from "../../../shared/policy.ts";
import { useChildren, useFamily, useMe, useMembers } from "../../lib/queries";

export function useFamilyData() {
  const me = useMe().data;
  const familyId = me?.lastFamilyId;
  const family = useFamily(familyId);
  const children = useChildren(familyId);
  const self: (Member & { userId: string }) | undefined = family.data && {
    userId: me!.user.id,
    role: family.data.role,
    childIds: family.data.childIds,
    grant: null,
  };
  const may = (action: Action) => !!self && can(self, action);
  const members = useMembers(familyId, may("viewMembers"));
  return { me, family, children, members, self, may };
}
