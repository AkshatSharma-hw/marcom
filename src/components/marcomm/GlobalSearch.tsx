import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { searchableText } from "@/data/enterprise/accessMasking";
import { accountsForViewer } from "@/data/enterprise/access";
import { getAccountsSeed, type Account, type AccountContact } from "@/data/enterprise/accounts";
import { DATA_COLLECTIONS, getCustomerDataSeed, type Individual } from "@/data/enterprise/customerData";
import type { SeedDB } from "@/data/types";
import { canSeeNav, useRole, type AppRole, type NavKey } from "@/lib/rbac";
import { agencyScopeForRole, type AgencyScope } from "@/lib/agencyScope";

const MAX_PER_GROUP = 8;

/** Roles allowed to read Restricted communication subjects. */
const RESTRICTED_VIEWERS: readonly AppRole[] = [
  "Corporate Comms Manager",
  "CMO",
  "Executive",
  "Platform Admin",
];

interface SearchItem {
  id: string;
  label: string;
  status: string;
  to: string;
  /** Extra text a query may match. Masked values are never in it. */
  match?: string;
}

/** The people search reaches. Their restricted fields are only searchable where visible. */
interface PeopleIndex {
  individuals: readonly Individual[];
  contacts: readonly AccountContact[];
}

interface SearchGroup {
  heading: string;
  navKey: NavKey;
  items: SearchItem[];
}

function buildGroups(
  db: SeedDB,
  query: string,
  role: AppRole,
  agencyScope: AgencyScope | null,
  canSeeRestricted: boolean,
  people: PeopleIndex,
): SearchGroup[] {
  const q = query.trim().toLowerCase();
  const matches = (label: string) => q === "" || label.toLowerCase().includes(q);
  const top = (items: SearchItem[]) => items.slice(0, MAX_PER_GROUP);

  const groups: SearchGroup[] = [
    {
      heading: "Campaigns",
      navKey: "campaigns",
      items: top(
        db.campaigns
          .filter((c) => !agencyScope || agencyScope.campaignIds.has(c.id))
          .filter((c) => matches(c.name))
          .map((c) => ({ id: c.id, label: c.name, status: c.status, to: `/campaigns/${c.id}` })),
      ),
    },
    {
      heading: "Content",
      navKey: "content",
      items: top(
        db.contents
          .filter((c) => !agencyScope || agencyScope.contentIds.has(c.id))
          .filter((c) => matches(c.title))
          .map((c) => ({ id: c.id, label: c.title, status: c.status, to: `/content/${c.id}` })),
      ),
    },
    {
      heading: "Ideas",
      navKey: "ideas",
      items: agencyScope
        ? []
        : top(
            db.ideas
              .filter((i) => matches(i.title))
              .map((i) => ({ id: i.id, label: i.title, status: i.status, to: `/ideas?id=${i.id}` })),
          ),
    },
    {
      heading: "Assets",
      navKey: "assets",
      items: top(
        db.assets
          .filter((a) => !agencyScope || agencyScope.assetIds.has(a.id))
          .filter((a) => matches(a.filename))
          .map((a) => ({ id: a.id, label: a.filename, status: a.status, to: `/assets?id=${a.id}` })),
      ),
    },
    {
      heading: "Audiences",
      navKey: "audiences",
      items: top(
        db.audiences
          .filter((a) => matches(a.name))
          .map((a) => ({ id: a.id, label: a.name, status: a.audienceKind, to: `/audiences?id=${a.id}` })),
      ),
    },
    {
      heading: "Communications",
      navKey: "communications",
      items: top(
        db.communications
          .map((c) => ({
            id: c.id,
            label:
              c.classification === "Restricted" && !canSeeRestricted
                ? "Restricted communication"
                : c.subject,
            status: c.status,
            to: `/communications?id=${c.id}`,
          }))
          .filter((c) => matches(c.label)),
      ),
    },
    /* FR-X4.04. People match on their name, and on a restricted field only for a role
       that can see it. Listed only once there is a query: this is a lookup, not a roster. */
    {
      heading: "Customer profiles",
      navKey: "customers",
      items: q === "" ? [] : top(
        people.individuals
          .filter((p) => !p.anonymised)
          .map((p) => ({
            id: p.id,
            label: p.name,
            status: p.lifecycleStage,
            to: `/customers/${p.id}`,
            match: `${searchableText(role, "customer.email", p.email)} ${searchableText(role, "customer.phone", p.phone)}`,
          }))
          .filter((p) => matches(`${p.label} ${p.match}`)),
      ),
    },
    {
      heading: "Account contacts",
      navKey: "accounts",
      items: q === "" ? [] : top(
        people.contacts
          .map((c) => ({
            id: c.id,
            label: c.name,
            status: c.engagement,
            to: `/accounts/${c.accountId}`,
            /* A contact is often a customer profile too, under the same address, so the
               stricter rule decides: a value masked anywhere is not found here. */
            match: searchableText(role, "customer.email", searchableText(role, "contact.email", c.email)),
          }))
          .filter((c) => matches(`${c.label} ${c.match}`)),
      ),
    },
  ];

  return groups.filter(
    (group) => canSeeNav(role, group.navKey) && group.items.length > 0,
  );
}

export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { role, userId } = useRole();
  const db = useLiveDB();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const canSeeRestricted = RESTRICTED_VIEWERS.includes(role);
  const agencyScope = useMemo(() => agencyScopeForRole(db, role), [db, role]);

  const individuals = useHeldCollection<Individual>(DATA_COLLECTIONS.individuals, getCustomerDataSeed().individuals).records;
  const allContacts = useHeldCollection<AccountContact>("accounts.contacts", getAccountsSeed().contacts).records;
  const accounts = useHeldCollection<Account>("accounts.records", getAccountsSeed().accounts).records;
  /* An owner-scoped role finds the contacts of its own book, as on /accounts. */
  const contacts = useMemo(() => {
    const open = new Set(accountsForViewer(accounts, role, userId).map((a) => a.id));
    return allContacts.filter((c) => open.has(c.accountId));
  }, [accounts, allContacts, role, userId]);
  const people = useMemo(() => ({ individuals, contacts }), [individuals, contacts]);

  const groups = useMemo(
    () => buildGroups(db, query, role, agencyScope, canSeeRestricted, people),
    [db, query, role, agencyScope, canSeeRestricted, people],
  );

  const handleSelect = (to: string) => {
    setOpen(false);
    setQuery("");
    navigate(to);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-2 rounded-md border bg-background px-3 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label="Search everything"
      >
        <Search className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Search</span>
        <kbd className="pointer-events-none rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          ⌘K
        </kbd>
      </button>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput
          placeholder="Search campaigns, content, ideas, assets…"
          value={query}
          onValueChange={setQuery}
          aria-describedby="global-search-scope"
        />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          {groups.map((group) => (
            <CommandGroup key={group.heading} heading={group.heading}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.id}
                  value={`${item.label} ${item.match ?? ""} ${item.id}`}
                  onSelect={() => handleSelect(item.to)}
                >
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <StatusBadge status={item.status} className="ml-2 shrink-0" />
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
        <p id="global-search-scope" className="border-t px-3 py-2 text-xs text-muted-foreground">
          Searches every brand you hold, whatever the scope filters are set to.
        </p>
      </CommandDialog>
    </>
  );
}
