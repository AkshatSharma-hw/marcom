/**
 * XC-RESTRICT, GOV-001. The incidents the signed-in person sits in, read from the whole
 * collection: a war-room seat opens an incident whatever brand it is on.
 */
import { warRoomIncidentsOf } from "@/data/enterprise/crisis";
import { getSeedDB } from "@/data/seed";
import type { CrisisIncident } from "@/data/types";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

export function useWarRoomIncidents(): CrisisIncident[] {
  const { userId } = useRole();
  const incidents = useCollection<CrisisIncident>("crisisIncidents", getSeedDB().crisisIncidents).records;
  return warRoomIncidentsOf(incidents, userId);
}
