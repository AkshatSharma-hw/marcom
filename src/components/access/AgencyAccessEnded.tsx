/**
 * Report R18. What an agency's person sees once the agency's access has ended (Inactive,
 * no contract, past its exit date): no client data at all, on every page, with the reason.
 * The pages are empty anyway (their agency scope is empty); this says why.
 */

import { useNavigate } from "react-router-dom";
import { ShieldOff } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { useRole } from "@/lib/rbac";

export function AgencyAccessEnded({ reason }: { reason: string }) {
  const { currentUser } = useRole();
  const navigate = useNavigate();
  return (
    <div className="p-6">
      <EmptyState
        icon={ShieldOff}
        title="Your agency's access has ended"
        hint={`${reason} ${currentUser.name} sees no campaigns, content or assets. The agency manager reinstates the agency on Agencies.`}
        action={{ label: "Switch identity", onClick: () => navigate("/login") }}
      />
    </div>
  );
}
