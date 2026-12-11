/**
 * XC-012. Records by name, and audit rows as one sentence.
 *
 * The rule: every person, brand, persona, segment, region and record is shown by its name;
 * its id is small secondary text after the name at most. `labelOf` resolves an id to that
 * name from the records the reader holds (pass the page's live `db`, so a record the reader
 * may not see stays an id and nothing leaks); `auditSentence` turns an audit row into
 * "<What> | <record name> | <actor> changed <field> from <old> to <new>" instead of
 * printing the stored diff.
 */

import { overlayStakeholders } from "@/data/enterprise/accessUsers";
import { getEnterpriseDB } from "@/data/enterprise";
import { getSeedDB } from "@/data/seed";
import { DATASET_PERSONA_KEYS } from "@/data/seed/packs/cpg/base";
import type { EntityName, SeedDB } from "@/data/types";
import { activeDemoPackId } from "@/lib/demoPack";
import { entityNoun } from "@/lib/entityNouns";

/** Records a label is read from: a pack's seed, or the live, scoped db a page holds. */
export type LabelSource = Partial<SeedDB>;
export type LabelEntity = EntityName | "CascadeNode";

type Rows = readonly object[] | undefined;

const POOLS: Partial<Record<LabelEntity, (db: LabelSource) => Rows>> = {
  BusinessUnit: (db) => db.businessUnits,
  Brand: (db) => db.brands,
  Region: (db) => db.regions,
  /* The organizational structure's people are not seed rows; the live db already holds them. */
  Stakeholder: (db) => (db.stakeholders?.some((s) => s.id.startsWith("STK-O")) ? db.stakeholders : [...(db.stakeholders ?? []), ...overlayStakeholders()]),
  Agency: (db) => db.agencies,
  Idea: (db) => db.ideas,
  Strategy: (db) => db.strategies,
  Campaign: (db) => db.campaigns,
  CampaignActivity: (db) => db.campaignActivities,
  Brief: (db) => db.briefs,
  Communication: (db) => db.communications,
  ChannelExecution: (db) => db.channelExecutions,
  Channel: (db) => db.channels,
  Content: (db) => db.contents,
  Asset: (db) => db.assets,
  Audience: (db) => db.audiences,
  Segment: (db) => db.segments,
  Workflow: (db) => db.workflows,
  WorkflowStage: (db) => db.workflowStages,
  Approval: (db) => db.approvals,
  Policy: (db) => db.policies,
  Budget: (db) => db.budgets,
  KPI: (db) => db.kpis,
  Journey: (db) => db.journeys,
  Event: (db) => db.events,
  CrisisIncident: (db) => db.crisisIncidents,
  MediaContact: (db) => db.mediaContacts,
  CustomerPersona: (db) => db.customerPersonas,
  Competitor: (db) => db.competitors,
  CascadeNode: () => getEnterpriseDB().cascadeNodes,
};

/** Id prefix → entity, for a bare id such as a value in an audit diff. */
const ID_PREFIXES: Readonly<Record<string, LabelEntity>> = {
  STK: "Stakeholder", BRD: "Brand", REG: "Region", BU: "BusinessUnit", PER: "CustomerPersona", SEG: "Segment",
  CHN: "Channel", CNT: "Content", CHX: "ChannelExecution", APR: "Approval", CMP: "Campaign", ACT: "CampaignActivity",
  AUD: "Audience", AST: "Asset", COM: "Communication", CRI: "CrisisIncident", POL: "Policy", BRF: "Brief",
  CAS: "CascadeNode", KPI: "KPI", AGY: "Agency", IDE: "Idea", JRN: "Journey", EVT: "Event", BUD: "Budget",
};

const NAME_KEYS = ["name", "title", "label", "subject", "headline", "filename"] as const;

function nameIn(row: object | undefined): string | null {
  if (!row) return null;
  const r = row as Record<string, unknown>;
  for (const key of NAME_KEYS) {
    const value = r[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return null;
}

/** The entity a bare id belongs to, from its prefix, or null for an id it does not know. */
export function entityOfId(id: string): LabelEntity | null {
  const prefix = /^([A-Z]+)-/.exec(id)?.[1];
  return (prefix && ID_PREFIXES[prefix]) || null;
}

/**
 * A record's name, or its id when the reader holds no such record. An approval reads as the
 * item it decides; a version as its content's title and number.
 */
export function labelOf(entity: LabelEntity, id: string, db: LabelSource = getSeedDB()): string {
  if (!id) return "";
  if (entity === "Approval") {
    const approval = db.approvals?.find((a) => a.id === id);
    return approval ? labelOf(approval.subjectEntity, approval.subjectId, db) : id;
  }
  if (entity === "ContentVersion") {
    const version = db.contentVersions?.find((v) => v.id === id);
    const content = version && db.contents?.find((c) => c.id === version.contentId);
    return version && content ? `${content.title} ${version.versionNumber}` : id;
  }
  const row = POOLS[entity]?.(db)?.find((r) => (r as { id?: string }).id === id);
  return nameIn(row) ?? id;
}

/** A bare id's name, its entity told by the prefix; anything else comes back as it was. */
export function labelOfId(id: string, db: LabelSource = getSeedDB()): string {
  const entity = entityOfId(id);
  return entity ? labelOf(entity, id, db) : id;
}

/* ------------------------------------------------------------------ */
/* Running text, names first                                           */
/* ------------------------------------------------------------------ */

/** A record id in running text ("CS-2026-0412", "CH-001", "BRD-003"); one capture group, for `split`. */
export const ID_TOKEN = /\b([A-Z]{2,4}-(?:[A-Z]{2,3}-)?\d{3,4}(?:-\d{2,4})?)\b/;

/**
 * Running text with names first: a bare id the reader holds a record for becomes
 * "<name> (<id>)"; an id already in brackets after its name is left as it is.
 */
export function namesFirst(text: string, db: LabelSource = getSeedDB()): string {
  const pattern = new RegExp(ID_TOKEN.source, "g");
  return text.replace(pattern, (id: string, _match: string, at: number) => {
    if (text[at - 1] === "(" || text[at + id.length] === ")") return id;
    const name = labelOfId(id, db);
    return name === id ? id : `${name} (${id})`;
  });
}

/* ------------------------------------------------------------------ */
/* Segment rules by name                                               */
/* ------------------------------------------------------------------ */

/** A data set's persona key ("PS-004") to the app's persona id, where the pack keeps one. */
const PERSONA_KEY_TO_ID: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(DATASET_PERSONA_KEYS).map(([personaId, key]) => [key, personaId]),
);

function personaName(key: string, db: LabelSource): string {
  const name = labelOf("CustomerPersona", key, db);
  if (name !== key || activeDemoPackId() !== "cpg") return name;
  return labelOf("CustomerPersona", PERSONA_KEY_TO_ID[key] ?? key, db);
}

function marketName(code: string, db: LabelSource): string {
  return db.regions?.find((r) => r.code === code)?.name ?? code;
}

/**
 * A segment rule as a reader says it: "persona = PS-004 AND account.shared = true" reads
 * "Persona: Household purchaser; account shared". Clauses it does not know keep their words.
 */
export function ruleText(rule: string, db: LabelSource = getSeedDB()): string {
  if (!rule.trim()) return rule;
  const clauses = rule.split(/\s+AND\s+/i).map((clause) => /^([\w.]+)\s*(=|IN)\s*([\w(), -]+)$/i.exec(clause.trim()));
  /* A rule in any other grammar (quotes, BETWEEN, OR) is shown as written rather than half read. */
  if (clauses.some((m) => m === null)) return rule;
  return clauses
    .map((m) => {
      const [, field, op, raw] = m as RegExpExecArray;
      const values = op.toUpperCase() === "IN" ? raw.replace(/^\(|\)$/g, "").split(/\s*,\s*/) : [raw.trim()];
      if (field === "persona") return `Persona: ${values.map((v) => personaName(v, db)).join(", ")}`;
      if (field === "market") return `${values.length > 1 ? "Markets" : "Market"}: ${values.map((v) => marketName(v, db)).join(", ")}`;
      const said = words(field);
      if (values.length === 1 && values[0] === "true") return said;
      if (values.length === 1 && values[0] === "false") return `not ${said}`;
      return `${said}: ${values.map((v) => labelOfId(v, db)).join(", ")}`;
    })
    .join("; ");
}

/* ------------------------------------------------------------------ */
/* Audit rows as sentences                                             */
/* ------------------------------------------------------------------ */

/** What an audit row needs: the shape of `AuditRecord`, the actor already named. */
export interface AuditInput {
  action: string;
  entityType: string;
  entityId: string;
  detail: string;
  actorName: string;
}

export interface AuditLine {
  /** "Owner changed", "Incident declared". */
  what: string;
  /** "Home Care target"; the id when the record has no name the reader may see. */
  record: string;
  /** "Chief Marketing Officer, Meridian changed the owner from … to …". */
  sentence: string;
}

/** Field → how a sentence names it. Fields not here read as their words ("riskTier" → "the risk tier"). */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  ownerStakeholderId: "the owner",
  approverStakeholderId: "the approver",
  authorStakeholderId: "the author",
  assigneeStakeholderId: "the assignee",
  affectedBrandIds: "the brands affected",
  brandId: "the brand",
  brandIds: "the brands",
  regionId: "the region",
  regionIds: "the regions",
  personaId: "the persona",
  personaIds: "the personas",
  segmentId: "the segment",
  segmentIds: "the segments",
  status: "the status",
  severity: "the severity",
  target: "the target",
};

/** Fields every write touches; a sentence names only what someone changed. */
const HOUSEKEEPING = new Set(["createdAt", "updatedAt", "id"]);

/**
 * Collections whose rows change a field of another record rather than standing alone. A
 * create there is a change to that record, so the sentence reads "from" its value before.
 */
const OVERRIDES: Readonly<Record<string, { entity: LabelEntity; suffix: string; before: (id: string) => Record<string, unknown> | undefined }>> = {
  "strategy.cascadeOwners": {
    entity: "CascadeNode",
    suffix: " target",
    before: (id) => getEnterpriseDB().cascadeNodes.find((n) => n.id === id) as unknown as Record<string, unknown> | undefined,
  },
};

/** Past-tense headline for a created record, where a plain "created" undersells it. */
const CREATED_AS: Readonly<Record<string, string>> = {
  crisisIncident: "Incident declared",
};

const NOUNS: Readonly<Record<string, string>> = {
  crisis: "incident",
  crisisIncident: "incident",
  crisisIncidents: "incident",
};

function words(camel: string): string {
  return camel.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[._-]+/g, " ").toLowerCase().trim();
}

const capital = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function fieldLabel(field: string): string {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  const bare = field.replace(/(StakeholderIds?|Ids?)$/, "");
  return `the ${words(bare || field)}`;
}

function nounOf(raw: string, entityType: string): string {
  if (NOUNS[raw]) return NOUNS[raw];
  const known = entityNoun(entityType as EntityName);
  if (known && entityType !== "AuditRecord") return known;
  const said = words(raw.split(".").pop() ?? raw);
  return /[^isu]s$/.test(said) ? said.slice(0, -1) : said;
}

/** One stored value, as a reader names it. */
function valueName(raw: string, db: LabelSource): string {
  const v = raw.trim();
  if (v === "—" || v === "") return "nothing";
  const items = /^\[(\d+) items?\]$/.exec(v);
  if (items) return `${items[1]} item${items[1] === "1" ? "" : "s"}`;
  if (v === "{…}") return "a new value";
  const unquoted = v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v;
  return labelOfId(unquoted, db);
}

interface Change {
  field: string;
  from: string | null;
  to: string | null;
}

/** `diffFields` output back into changes: `field: old → new; field: changed (value not logged)`. */
function parseDiff(diff: string): Change[] {
  if (/^no field values changed/.test(diff)) return [];
  return diff
    .split("; ")
    .filter((part) => !/^\+\d+ more field/.test(part))
    .map((part) => {
      const colon = part.indexOf(": ");
      if (colon === -1) return null;
      const field = part.slice(0, colon);
      const rest = part.slice(colon + 2);
      if (rest === "changed (value not logged)") return { field, from: null, to: null };
      const arrow = rest.indexOf(" → ");
      return arrow === -1 ? null : { field, from: rest.slice(0, arrow), to: rest.slice(arrow + 3) };
    })
    .filter((c): c is Change => c !== null && !HOUSEKEEPING.has(c.field));
}

const RUNTIME_DETAIL = /^(Created|Updated|Deleted) (\S+) (\S+)\. ([\s\S]*)$/;

/**
 * An audit row as a reader says it. A row the app wrote ("Created crisisIncident CRI-003.
 * affectedBrandIds: — → [1 item] …") becomes a sentence; a seeded row, already written as
 * prose, keeps its words and gains a headline and the record's name.
 */
export function auditSentence(row: AuditInput, db: LabelSource = getSeedDB()): AuditLine {
  const runtime = RUNTIME_DETAIL.exec(row.detail);
  if (!runtime) {
    const [noun = row.action, verb = ""] = [row.action.slice(0, row.action.lastIndexOf(".")), row.action.slice(row.action.lastIndexOf(".") + 1)];
    const what = row.action.includes(".") ? capital(`${nounOf(noun, row.entityType)} ${words(verb)}`) : capital(words(row.action));
    return { what, record: recordName(row.entityType, row.entityId, db), sentence: row.detail };
  }
  const [, verb, noun, id] = runtime;
  const changes = parseDiff(runtime[4]);
  const override = OVERRIDES[noun];
  const record = override ? `${labelOf(override.entity, id, db)}${override.suffix}` : recordName(row.entityType, id, db);
  const thing = nounOf(noun, row.entityType);

  if (verb === "Deleted") {
    return { what: capital(`${thing} deleted`), record, sentence: `${row.actorName} deleted the ${thing} ${record}` };
  }
  if (verb === "Created" && !override) {
    const what = CREATED_AS[noun] ?? capital(`${thing} created`);
    return { what, record, sentence: `${what} by ${row.actorName}` };
  }
  /* An override row's first write is still a change to the record it overrides. */
  const before = verb === "Created" ? override?.before(id) : undefined;
  const said = changes.map((c) => {
    if (c.to === null) return `changed ${fieldLabel(c.field)}`;
    const from = before && c.field in before ? valueName(JSON.stringify(before[c.field]), db) : valueName(c.from ?? "", db);
    return from === "nothing"
      ? `set ${fieldLabel(c.field)} to ${valueName(c.to, db)}`
      : `changed ${fieldLabel(c.field)} from ${from} to ${valueName(c.to, db)}`;
  });
  const what = changes.length === 1 ? capital(`${words(fieldLabel(changes[0].field).replace(/^the /, ""))} changed`) : capital(`${thing} changed`);
  const sentence = said.length > 0 ? `${row.actorName} ${joinAnd(said)}` : `${row.actorName} saved the ${thing} with no change`;
  return { what, record, sentence };
}

function recordName(entityType: string, id: string, db: LabelSource): string {
  if (!id) return "";
  const entity = (entityType in POOLS || entityType === "Approval" || entityType === "ContentVersion")
    ? (entityType as LabelEntity)
    : entityOfId(id);
  return entity ? labelOf(entity, id, db) : id;
}

function joinAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** XC-013. Who proposed a record, as a reader says it: "AI assistant", never the generator's id. */
export function producerLabel(generator: string | undefined): string | undefined {
  if (!generator) return generator;
  return /simulated-ai|deterministic/.test(generator) ? "AI assistant" : generator;
}
