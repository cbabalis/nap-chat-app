import { useMutation } from "@tanstack/react-query";
import type { CreatedInvite } from "../../../shared/api.ts";
import type { CreateInvite } from "../../../shared/schemas.ts";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/queries";

export const useCreateInvite = (familyId: string) =>
  useMutation({
    mutationFn: (input: CreateInvite) =>
      api<CreatedInvite>("POST", `/api/families/${familyId}/invites`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["family", familyId, "invites"] }),
  });
