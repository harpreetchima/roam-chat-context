import { createFileRoute, Navigate } from "@tanstack/react-router";
import { RoamSettings } from "../components/settings/RoamSettings";
import { useRoamAvailable } from "../components/settings/useAvailableSettingsSearchItems";
export const Route = createFileRoute("/_chat/settings/roam")({ component: RoamRoute });
function RoamRoute() {
  return useRoamAvailable() ? <RoamSettings /> : <Navigate to="/settings/general" replace />;
}
