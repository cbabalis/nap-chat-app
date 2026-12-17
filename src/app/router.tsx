import { createBrowserRouter } from "react-router-dom";
import { Navigate } from "react-router-dom";
import { AppLayout } from "./AppLayout";
import { RouteError } from "./RouteError";
import { RequireSession } from "./guards";
import { JoinScreen } from "../features/auth/JoinScreen";
import { SignInScreen } from "../features/auth/SignInScreen";
import { WelcomeScreen } from "../features/auth/WelcomeScreen";
import { ChildStep } from "../features/onboarding/ChildStep";
import { InviteStep } from "../features/onboarding/InviteStep";
import { OnboardingLayout } from "../features/onboarding/OnboardingLayout";
import { TrackersStep } from "../features/onboarding/TrackersStep";
import { Home } from "./Home";
import { CareChildScreen } from "../features/care/CareChildScreen";
import { ChildGoalsScreen } from "../features/care/ChildGoalsScreen";
import { CareScreen } from "../features/care/CareScreen";
import { CaseloadScreen } from "../features/care/CaseloadScreen";
import { DayScreen } from "../features/day/DayScreen";
import { WeekScreen } from "../features/week/WeekScreen";
import { BedtimeScreen } from "../features/sleep/BedtimeScreen";
import { SummaryScreen } from "../features/export/SummaryScreen";
import { BulkScreen } from "../features/school/BulkScreen";
import { SchoolScreen } from "../features/school/SchoolScreen";
import { InsightsScreen } from "../features/insights/InsightsScreen";
import { FamilyScreen } from "../features/family/FamilyScreen";
import { ChildNewScreen } from "../features/family/ChildNewScreen";
import { ChildScreen } from "../features/family/child/ChildScreen";
import { FamilySettingsScreen } from "../features/family/FamilySettingsScreen";
import { TrackerEditor } from "../features/family/trackers/TrackerEditor";
import { TrackersScreen } from "../features/family/trackers/TrackersScreen";
import { MemberScreen } from "../features/family/MemberScreen";
import { MeScreen } from "../features/me/MeScreen";
import { InstallScreen } from "../features/install/InstallScreen";

const routes = [
  { path: "/welcome", element: <WelcomeScreen /> },
  { path: "/signin", element: <SignInScreen /> },
  { path: "/join", element: <JoinScreen /> },
  { path: "/install", element: <InstallScreen /> },
  { path: "*", element: <Navigate to="/" replace /> },
  {
    element: <RequireSession />,
    children: [
      {
        element: <OnboardingLayout />,
        children: [
          { path: "/onboarding/child", element: <ChildStep /> },
          { path: "/onboarding/trackers", element: <TrackersStep /> },
          { path: "/onboarding/invite", element: <InviteStep /> },
        ],
      },
    ],
  },
  {
    element: <RequireSession family />,
    children: [
      // A dark screen of its own, without the tabs.
      { path: "/bedtime", element: <BedtimeScreen /> },
      { path: "/export/summary", element: <SummaryScreen /> },
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <Home /> },
          { path: "/day/:date?", element: <DayScreen /> },
          { path: "/week/:week?", element: <WeekScreen /> },
          { path: "/insights", element: <InsightsScreen /> },
          { path: "/school", element: <SchoolScreen /> },
          { path: "/school/bulk/:tracker/:slot?", element: <BulkScreen /> },
          { path: "/family", element: <FamilyScreen /> },
          { path: "/family/invite", element: <FamilyScreen inviting /> },
          { path: "/family/members/:userId", element: <MemberScreen /> },
          { path: "/family/children/new", element: <ChildNewScreen /> },
          { path: "/family/children/:id", element: <ChildScreen /> },
          { path: "/family/children/:id/goals", element: <ChildGoalsScreen /> },
          { path: "/family/settings", element: <FamilySettingsScreen /> },
          { path: "/family/care", element: <CareScreen /> },
          { path: "/care", element: <CaseloadScreen /> },
          { path: "/care/child/:id", element: <CareChildScreen /> },
          { path: "/family/trackers", element: <TrackersScreen /> },
          { path: "/family/trackers/:id", element: <TrackerEditor /> },
          { path: "/me", element: <MeScreen /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter([{ errorElement: <RouteError />, children: routes }]);
