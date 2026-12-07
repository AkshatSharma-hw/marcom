/** FR-X4.05. What a person sees once their last grant has gone: no data at all. */

import { useNavigate } from "react-router-dom";
import { ShieldOff } from "lucide-react";

import { EmptyState } from "@/components/marcomm/EmptyState";
import { useRole } from "@/lib/rbac";

export function AccessRemoved() {
  const { currentUser } = useRole();
  const navigate = useNavigate();
  return (
    <div className="p-6">
      <EmptyState
        icon={ShieldOff}
        title="Your access has been removed"
        hint={`${currentUser.name} holds no active grant, so no data is shown. A Platform Admin can restore access from Roles & access.`}
        action={{ label: "Switch identity", onClick: () => navigate("/login") }}
      />
    </div>
  );
}
