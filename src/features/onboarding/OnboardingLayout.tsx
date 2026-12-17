import { useState } from "react";
import { Outlet } from "react-router-dom";
import type { ChildDraft, Onboarding } from "./draft";

/** Holds step 1's answers until step 2 creates everything at once. */
export function OnboardingLayout() {
  const [child, setChild] = useState<ChildDraft | null>(null);
  return (
    <main>
      <Outlet context={{ child, setChild } satisfies Onboarding} />
    </main>
  );
}
