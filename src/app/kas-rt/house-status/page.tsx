/**
 * House Status Page (Server Component)
 *
 * Fetches house payment status data server-side and delegates
 * rendering to the client component.
 */

import { getBusinessDate } from "@/lib/business-calendar";
import {
  requireAuth,
  fetchKasRtCommunityInfo,
  fetchKasRtPermissions,
  fetchKasRtHouseStatuses,
} from "../data";
import HouseStatusClient from "./HouseStatusClient";

export default async function HouseStatusPage() {
  const session = await requireAuth();
  const year = getBusinessDate().year;

  const [communityName, permissions] = await Promise.all([
    fetchKasRtCommunityInfo(),
    fetchKasRtPermissions(session.userId),
  ]);
  const statuses = permissions.canSubmitTransaction ? await fetchKasRtHouseStatuses(year) : [];

  return (
    <HouseStatusClient
      year={year}
      communityName={communityName}
      canView={permissions.canSubmitTransaction}
      canManage={permissions.canSubmitTransaction}
      initialStatuses={statuses}
    />
  );
}
