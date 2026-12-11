/**
 * FR-X4.02. The people the seed packs do not hold: the on-ground roles, and a sample
 * person for every role the organizational structure adds (see orgRoles.ts).
 *
 * Kept apart from access.ts on purpose: `rbac.ts` reads this at module load to
 * build the demo identities, so it may depend on nothing but the seed.
 *
 * Packs stay untouched. These rows are laid over `useLiveDB` (see accessView.ts)
 * and `identityOf` below, which is the one place a role or a stored user id turns
 * into a person. The packs' own Brand Manager holds every brand in three of the
 * four packs, so `oneBrand` adds a Brand Manager who holds exactly one, and
 * `otherBrand` a second on a different brand wherever the pack has no such person.
 */

import { ORG_PERSON_PREFIX, OVERLAY_SLOTS, orgPersonIdAt, type OverlayKey } from '@/data/seed/overlaySlots';
import { getPackDB } from '@/data/seed';
import type { AppRole, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { NEW_ORG_ROLES, ORG_FUNCTIONS, orgRoleOf, type NewOrgRole, type OrgFunction } from '@/lib/orgRoles';

export type { OverlayKey } from '@/data/seed/overlaySlots';

/** Same order as the slots. No name repeats a seeded stakeholder in its pack. */
const OVERLAY_NAMES: Readonly<Record<DemoPackId, readonly string[]>> = {
  default: ['Priya Nair', 'Marcus Bell', 'Elena Novak', 'Kofi Mensah', 'Hana Sato', 'Owen Clarke', 'Rosa Lindgren', 'Theo Marchand', 'Grace Mwangi'],
  renewable: ['Layla Mansour', 'Erik Solberg', 'Amina Yusuf', 'Carlos Vega', 'Mei Tan', 'Jonah Reed', 'Sara Lund', 'Pedro Alves', 'Wanjiru Kamau'],
  cloud: ['Arjun Rao', 'Nina Keller', 'Sean Murphy', 'Tara Singh', 'Luca Bianchi', 'Zoe Laurent', 'Ivan Petrov', 'Maya Haddad', 'Njeri Odhiambo'],
  lifesciences: ['Clara Jensen', 'Samir Aziz', 'Anna Kowalska', 'Ben Okoye', 'Yuki Mori', 'Laura Costa', 'David Levy', 'Fatima Noor', 'Achieng Otieno'],
  /* Meridian names no employees (data set, Data Guide), so people carry role-based names. The two one-brand Brand Managers hold the focus brand (Silk Hair, as in the HR tab's employee sample) and the first other brand. */
  /* LOGIN-002: the trade overlay is "Trade Marketing Manager, India" (avatar TG), so it no longer reads like the Trade Marketing Specialist, India (TM). */
  cpg: ['Sales Executive, India Modern Trade', 'Key Account Executive, Retailer Accounts', 'Regional Marketing Lead, India', 'Trade Marketing Manager, India', 'Field and Store Team, India Modern Trade', 'Marketing Finance Analyst, Meridian', 'Customer Success Manager, Distributor Accounts', 'Brand Manager, Beauty & Personal Care', 'Brand Manager, Home Care'],
  /* Harbourline names no individual, so these are role-based names in the group's language. */
  hospitality: [
    'Group Sales Director', 'Corporate Account Manager, Serviced Apartments', 'Market Marketing Lead DACH', 'Channel Partnerships Manager',
    'Front Office Manager Lumen Berlin Mitte', 'Commercial Finance Analyst', 'Guest Relations Manager', 'Brand Manager, City Hotels',
    'Brand Manager, Coastal Resorts',
  ],
  /* Halvern names people by role only (data set, Identity). The one-brand Brand Manager is the data set's USR-01 (Tidemark Home Connect, UK). */
  itservices: ['Enterprise Sales Executive', 'Key Account Executive', 'Regional Marketing Lead, United Kingdom', 'Trade Marketing Manager, Tidemark', 'Retail Field Team, Tidemark UK', 'Marketing Finance Analyst', 'Customer Success Manager, enterprise accounts', 'Brand Manager, Consumer Digital', 'Brand Manager, Halvern Secure'],
};

/**
 * Same order as `NEW_ORG_ROLES`, one person per role. Invented for this demo, and clear
 * of every seeded, overlay and people-module name in the same pack.
 */
const ORG_NAMES: Readonly<Record<DemoPackId, readonly string[]>> = {
  default: [
    'Gabriela Fontes', 'Henrik Dahl', 'Nandini Kapoor', 'Luis Arroyo', 'Amara Diallo', 'Ben Whitaker', 'Yara Nasser', 'Joon Park', 'Chiara Bruno',
    'Dawit Tesfaye', 'Fiona Gallagher', 'Vikram Shah', 'Mei Lin Zhou', 'Oscar Nyberg', 'Leila Haddad', 'Tomasz Zielinski', 'Renee Baptiste', 'Isaac Levin',
    'Sakura Ito', 'Mateus Lima', 'Ngozi Eze', 'Peter Lund', 'Alia Rahman', 'Stefan Bauer', 'Camille Roux', 'Jamal Carter', 'Ana Petrovic', 'Kenji Mori',
    'Sienna Walsh', 'Hassan Farouk', 'Julia Nowak', 'Tariq Mansoor', 'Beatriz Campos', 'Anil Kulkarni', 'Helena Strand', 'Minh Tran',
  ],
  renewable: [
    'Marta Oliveira', 'Lars Eriksen', 'Zainab Qureshi', 'Andres Molina', 'Nia Thompson', 'Viktor Hansen', 'Rania Khoury', 'Min-jun Lee', 'Giulia Conti',
    'Samuel Tadesse', 'Orla Byrne', 'Rohan Mehta', 'Lin Wei', 'Anders Holt', 'Salma Idrissi', 'Piotr Wozniak', 'Imani Clarke', 'Noah Stein',
    'Aiko Fujita', 'Thiago Rocha', 'Chioma Obi', 'Mikael Virtanen', 'Farida Hossain', 'Jonas Keller', 'Margaux Lefevre', 'Darius Cole', 'Milena Jovic', 'Haruto Kimura',
    'Tessa Doyle', 'Omar Nasser', 'Katarzyna Lis', 'Yusuf Demir', 'Paula Ibarra', 'Sanjay Bhat', 'Freya Nilsen', 'Quoc Pham',
  ],
  cloud: [
    'Adriana Silva', 'Bjorn Aasen', 'Meera Pillai', 'Javier Ortega', 'Thandiwe Moyo', 'Callum Reid', 'Dina Aziz', 'Hyun-woo Kang', 'Elisa Ricci',
    'Abel Girma', 'Niamh Connolly', 'Kunal Malhotra', 'Xiao Chen', 'Elias Berg', 'Sahar Naderi', 'Marek Dvorak', 'Simone Joseph', 'Aaron Feld',
    'Natsuki Ogawa', 'Caio Mendes', 'Adaeze Nwachukwu', 'Jussi Laine', 'Nusrat Jahan', 'Tobias Vogel', 'Elodie Martin', 'Malik Johnson', 'Jelena Savic', 'Ren Hayashi',
    'Caitlin Burke', 'Karim Saleh', 'Agnieszka Mazur', 'Emre Yildiz', 'Valeria Rojas', 'Deepak Nambiar', 'Sigrid Holm', 'Thanh Vo',
  ],
  lifesciences: [
    'Renata Alves', 'Magnus Lind', 'Shreya Iyer', 'Gonzalo Paredes', 'Zanele Dube', 'Patrick Nolan', 'Hiba Mansour', 'Seo-yeon Cho', 'Francesca Greco',
    'Yonas Bekele', 'Siobhan Kelly', 'Aditya Joshi', 'Ling Zhao', 'Nils Ekman', 'Rim Saadi', 'Jakub Novak', 'Naomi Francois', 'Eli Rosen',
    'Emi Takahashi', 'Bruno Teixeira', 'Ifeoma Okeke', 'Antti Korhonen', 'Sadia Karim', 'Lukas Hofer', 'Amelie Fournier', 'Andre Williams', 'Ivana Horvat', 'Daiki Sasaki',
    'Maeve Fitzgerald', 'Youssef Amrani', 'Zofia Wrona', 'Can Aydin', 'Ximena Flores', 'Harish Reddy', 'Ebba Lindberg', 'Hoa Nguyen',
  ],
  /* Meridian names people by role only. The channel roles follow the Marketing Tool Demo tab's channel owners. */
  cpg: [
    'VP of Retail, Meridian', 'VP of Brand, Meridian', 'VP of Digital Marketing, Meridian', 'Regional Retail Manager, India',
    'Store Marketing Manager, Bazaar Square account', 'Store Manager, Bazaar Square account', 'Visual Merchandiser, India',
    'Customer Relationship Specialist, Consumer Care', 'Local Promotions Coordinator, India', 'Event Executive, Enterprise Marketing',
    'Trade Marketing Specialist, India', 'Distributor Account Lead, Shree Ganesh Distributors', 'POS Material Designer, India',
    'Assistant Brand Manager, Beauty & Personal Care', 'Product Marketing Associate, Beauty & Personal Care', 'Digital Marketing Specialist, Enterprise Marketing',
    'Creative Lead, Enterprise Marketing', 'Copywriter, Enterprise Marketing', 'Graphic Designer, Enterprise Marketing', 'Multimedia Specialist, Enterprise Marketing',
    'Market Research Analyst, Consumer Insights', 'Junior Analyst, Consumer Insights', 'Survey Coordinator, Consumer Insights',
    'SEO Manager, Brand Websites', 'SEO Specialist, Brand Websites', 'Content Creator, Enterprise Marketing',
    'Social Media Manager, Meridian', 'Social Media Specialist, Meridian', 'Content Strategist, Enterprise Marketing',
    'Paid Media Lead, Meridian', 'Media Buyer, Programmatic & Retail Media', 'Performance Marketing Analyst, Meridian',
    'PR Lead, Brazil', 'Marketing Automation Specialist, Meridian', 'Trade Events Manager, Meridian', 'AI Operations Lead, Meridian',
  ],
  /* Harbourline names people by role only; each name is the role as a hotel group words it, in NEW_ORG_ROLES order. */
  hospitality: [
    'Vice President Distribution', 'Vice President Brand', 'Vice President Digital Marketing', 'Regional Distribution Manager DACH',
    'Property Marketing Manager Lumen Berlin Mitte', 'General Manager Lumen Amsterdam Canal', 'Lobby and Room Display Coordinator', 'Loyalty Programme Specialist',
    'Property Offers Coordinator Tidewater Malaga Bay', 'Events Executive Meridian Zurich', 'OTA Partner Marketing Specialist', 'Tour Operator Account Lead',
    'In-Hotel Collateral Designer', 'Assistant Brand Manager, City Hotels', 'Room and Package Marketing Associate', 'Digital Marketing Specialist Booking Engine',
    'Creative Lead Group Marketing', 'Copywriter Group Marketing', 'Graphic Designer Group Marketing', 'Photo and Video Specialist',
    'Guest Insight Analyst', 'Junior Revenue Insight Analyst', 'Guest Survey Coordinator', 'Search Manager Direct Booking',
    'Search Specialist Property Pages', 'Destination Content Creator', 'Social Media Manager Group', 'Social Media Specialist, Coastal Resorts',
    'Content Strategist Group Marketing', 'Paid Media Manager Group', 'Media Buyer Group Marketing', 'Performance Marketing Analyst Group',
    'Group PR Lead', 'Marketing Automation Specialist', 'Corporate Events Manager, Conference Venues', 'Marketing AI Operations Lead',
  ],
  /* Halvern names people by role only (data set, Identity). VP of Retail is the data set's VP Consumer Digital. */
  itservices: [
    'VP Consumer Digital', 'VP Brand, Group Marketing', 'VP Digital Marketing, Group Marketing', 'Regional Retail Manager, Tidemark UK',
    'Partner Store Marketing Manager, Thames Retail account', 'Partner Store Manager, Thames Retail account', 'Visual Merchandiser, Tidemark retail',
    'Customer Relationship Specialist, Tidemark', 'Local Promotions Coordinator, Tidemark UK', 'Event Executive, Group Marketing',
    'Trade Marketing Specialist, Tidemark', 'Distributor Account Lead, Brightpath and Rivage', 'Point of Sale Designer, Tidemark retail',
    'Assistant Brand Manager, Consumer Digital', 'Product Marketing Associate, Group Marketing', 'Digital Marketing Specialist, Group Marketing',
    'Creative Lead, Group Marketing', 'Copywriter, Group Marketing', 'Graphic Designer, Group Marketing', 'Multimedia Specialist, Group Marketing',
    'Market Research Analyst, Group Marketing', 'Junior Marketing Analyst, Group Marketing', 'Survey Coordinator, Group Marketing',
    'SEO Manager, Group Marketing', 'SEO Specialist, Group Marketing', 'Content Creator, Group Marketing', 'Social Media Manager, Group Marketing',
    'Social Media Specialist, Group Marketing', 'Content Strategist, Group Marketing', 'Paid Media Manager, Group Marketing',
    'Media Buyer, Group Marketing', 'Performance Marketing Analyst, Group Marketing', 'PR Lead, Corporate Communications',
    'Marketing Automation Specialist, Group Marketing', 'Corporate Event Manager, Group Marketing', 'AI Operations Lead, Group Marketing',
  ],
};

const ORG_ID_PREFIX = ORG_PERSON_PREFIX;

/**
 * EXEC-004. The reporting lines a pack records between its people, role to manager's role.
 * Meridian's creative team (Copywriter, Graphic Designer, Multimedia Specialist, Enterprise
 * Marketing) reports to the Creative Lead, Enterprise Marketing, so the lead's reports are
 * on the campaign team beside the lead and the lead follows their tasks.
 */
const REPORTING_LINES: Readonly<Partial<Record<DemoPackId, Readonly<Partial<Record<NewOrgRole, NewOrgRole>>>>>> = {
  cpg: { Copywriter: 'Creative Lead', 'Graphic Designer': 'Creative Lead', 'Multimedia Specialist': 'Creative Lead' },
};

/** The sample person the structure seats in a role. */
export function orgPersonIdOf(role: NewOrgRole): string {
  return orgPersonIdAt(NEW_ORG_ROLES.indexOf(role));
}

/** LOGIN-002: initials that would clash with another persona's are set by name. */
const AVATAR_OF: Readonly<Record<string, string>> = { 'Trade Marketing Manager, India': 'TG' };

const initialsOf = (name: string): string =>
  AVATAR_OF[name] ?? name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

/** A pack whose own Brand Manager holds one brand already has the second one-brand person. */
const needsOtherBrandManager = (pack: DemoPackId): boolean =>
  !getPackDB(pack).stakeholders.some((s) => s.role === 'Brand Manager' && s.brandIds.length === 1);

const overlayCache = new Map<DemoPackId, readonly Stakeholder[]>();

/**
 * The overlay rows for a pack. `brandIds` starts empty: what a person holds comes
 * from the grants collection, and `scopeDB` writes it onto the row it serves.
 */
export function overlayStakeholders(pack: DemoPackId = activeDemoPackId()): readonly Stakeholder[] {
  const cached = overlayCache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const domain = db.stakeholders[0]?.email.split('@')[1] ?? 'example.com';
  const row = (id: string, role: AppRole, name: string): Stakeholder => ({
    id,
    name,
    role,
    businessUnitId: db.businessUnits[0].id,
    regionId: db.regions[0].id,
    brandIds: [],
    email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@${domain}`,
    avatar: initialsOf(name),
    createdAt: db.org.createdAt,
    updatedAt: db.org.updatedAt,
  });
  const rows = [
    ...OVERLAY_SLOTS
      .map((slot, index) => ({ slot, name: OVERLAY_NAMES[pack][index] }))
      .filter(({ slot }) => slot.key !== 'otherBrand' || needsOtherBrandManager(pack))
      .map(({ slot, name }) => row(slot.id, slot.role, name)),
    ...NEW_ORG_ROLES.map((role, index) => {
      const manager = REPORTING_LINES[pack]?.[role];
      const person = row(orgPersonIdOf(role), role, ORG_NAMES[pack][index]);
      return manager ? { ...person, reportsToStakeholderId: orgPersonIdOf(manager) } : person;
    }),
  ];
  overlayCache.set(pack, rows);
  return rows;
}

export function overlayIdOf(key: OverlayKey): string {
  return OVERLAY_SLOTS.find((slot) => slot.key === key)?.id ?? '';
}

export function isOverlayId(id: string): boolean {
  return id.startsWith(ORG_ID_PREFIX) || OVERLAY_SLOTS.some((slot) => slot.id === id);
}

/** Every person in a pack: the roster first, so the role lookup finds the seed's own holder. */
export function everyone(pack: DemoPackId = activeDemoPackId()): Stakeholder[] {
  return [...getPackDB(pack).stakeholders, ...overlayStakeholders(pack)];
}

/**
 * The one place an identity resolves. A stored user id wins when it names someone
 * holding that role, so a stale id can never sign a person in under the wrong role.
 */
export function identityOf(
  role: AppRole,
  userId?: string | null,
  pack: DemoPackId = activeDemoPackId(),
): Stakeholder | undefined {
  const people = everyone(pack);
  return people.find((s) => s.id === userId && s.role === role) ?? people.find((s) => s.role === role);
}

/**
 * Report R10. The signed-in person's own record on a page's list of people. When the
 * signed-in person is known (a stored user id that holds the role), it is that person or
 * nobody: never the first other holder of the role, so a Brand Manager for Home Care is
 * never recorded as the Head of Brand. With no known person the role's holder stands in.
 */
export function signedInPersonIn<T extends { id: string; role: string }>(
  people: readonly T[],
  role: AppRole,
  userId: string,
  pack: DemoPackId = activeDemoPackId(),
): T | undefined {
  const own = people.find((p) => p.id === userId && p.role === role);
  if (own) return own;
  const known = userId !== '' && everyone(pack).some((p) => p.id === userId && p.role === role);
  return known ? undefined : people.find((p) => p.role === role);
}

/**
 * XC-019. What a brand cell reads for a brand the reader does not hold, in the words of
 * the one rule ("+1 brand outside your scope"), never "another brand".
 */
export const BRAND_OUTSIDE_SCOPE = 'Brand outside your scope';

/**
 * A brand's name, for a list that may no longer hold it. A shared record can point at a
 * brand the reader does not hold (SC-04), and printing the id there would name it.
 */
export function brandLabel(brands: readonly { id: string; name: string }[], id: string): string {
  const held = brands.find((b) => b.id === id);
  if (held) return held.name;
  return getPackDB(activeDemoPackId()).brands.some((b) => b.id === id) ? BRAND_OUTSIDE_SCOPE : id;
}

/* ------------------------------------------------------------------ */
/* The organizational structure, read per person                       */
/* ------------------------------------------------------------------ */

/** Roles the document leaves out still sign in. The picker gives them their own group. */
export const OUTSIDE_STRUCTURE = 'Outside the organizational structure';
export type PersonGroup = OrgFunction | typeof OUTSIDE_STRUCTURE;
export const PERSON_GROUPS: readonly PersonGroup[] = [...ORG_FUNCTIONS, OUTSIDE_STRUCTURE];

export const functionOf = (role: string): PersonGroup => orgRoleOf(role)?.fn ?? OUTSIDE_STRUCTURE;

/** A role's name is its job title, but for the one the document spells out. */
export const titleOf = (role: string): string => (role === 'CMO' ? 'Chief Marketing Officer' : role);

/**
 * LOGIN-001. A person whose job title is not their base role's name. Meridian's Head of
 * Brand holds the Brand Manager rights across every brand, and reads as "Head of Brand"
 * wherever a person's title shows (picker card, identity chip). Approval routing already
 * prefers the one-brand Brand Managers (EXEC-001), so the person keeps the base role.
 */
const PERSON_TITLES: Readonly<Partial<Record<DemoPackId, Readonly<Record<string, string>>>>> = {
  cpg: { 'STK-006': 'Head of Brand' },
};

export const personTitleOf = (person: Pick<Stakeholder, 'id' | 'role'>, pack: DemoPackId = activeDemoPackId()): string =>
  PERSON_TITLES[pack]?.[person.id] ?? titleOf(person.role);

/**
 * The person holding the role this one reports to, or null at the top of the structure
 * and for anyone outside it. Three people can hold Brand Manager, and the team reporting
 * to that role works the one brand the `oneBrand` Brand Manager holds, so it sits there.
 */
export function managerIdOf(person: Pick<Stakeholder, 'role'>, people: readonly Stakeholder[]): string | null {
  const reportsTo = orgRoleOf(person.role)?.reportsTo;
  if (!reportsTo) return null;
  const holders = people.filter((s) => s.role === reportsTo);
  const lead = reportsTo === 'Brand Manager' ? holders.find((s) => s.id === overlayIdOf('oneBrand')) : undefined;
  return (lead ?? holders[0])?.id ?? null;
}
