import { Building2, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { companyChoices, switchCompany } from "@/lib/companySwitch";
import { activeDemoPack, activeDemoPackId } from "@/lib/demoPack";
import { homeRouteOf, useRole } from "@/lib/rbac";
import { cn } from "@/lib/utils";

interface CompanyMenuProps {
  /** Where the reload lands. Left out, the signed-in role's home page. */
  to?: string;
  /** Keeps the company name on narrow screens, where the top bar shows the icon only. */
  wide?: boolean;
  className?: string;
}

/**
 * Lists the user's companies and switches between them. A switch reloads the app, so
 * the seed, the demo clock and every selector are rebuilt for the chosen company.
 */
export function CompanyMenu({ to, wide = false, className }: CompanyMenuProps) {
  const { role } = useRole();
  const current = activeDemoPackId();
  const label = activeDemoPack().label;
  const choices = companyChoices(current);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Company: ${label}. Switch company`}
          className={cn(
            "flex h-8 min-w-0 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className={cn("max-w-[180px] truncate", !wide && "max-md:hidden")}>{label}</span>
          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Company. Switching reloads the app; each company keeps its own changes.
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(id) => {
            const choice = choices.find((c) => c.id === id);
            if (choice) switchCompany(choice.id, current, to ?? homeRouteOf(role));
          }}
        >
          {choices.map((choice) => (
            <DropdownMenuRadioItem key={choice.id} value={choice.id} aria-current={choice.current ? "true" : undefined}>
              <div className="min-w-0">
                <div className="truncate text-sm">{choice.label}</div>
                <div className="truncate text-xs text-muted-foreground">{choice.industry}</div>
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
