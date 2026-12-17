import { useOutletContext } from "react-router-dom";
import type { CreateFamily } from "../../../shared/schemas.ts";

export type ChildDraft = CreateFamily["child"];

export interface Onboarding {
  child: ChildDraft | null;
  setChild: (child: ChildDraft) => void;
}

export const useOnboarding = () => useOutletContext<Onboarding>();
