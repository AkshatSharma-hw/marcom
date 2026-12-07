/**
 * FR-X4.04. The one rule for which fields are restricted for which role, including the
 * persona-level data permissions of the X4 scenario line.
 *
 * A masked value is replaced, never hidden: `<Masked />` renders `MASK` and the real
 * value reaches neither the DOM, a title attribute, a CSV nor a search index.
 */

import type { AppRole } from '@/data/types';
import { canSeeContactEmail } from '@/data/enterprise/accounts';
import { BUDGET_LINE_ROLES, canSeeBudgetLine } from '@/lib/budgetAccess';
import { MASK, canSeePii } from '@/data/enterprise/customerData';

export { MASK };
export { canSeeBudgetLine } from '@/lib/budgetAccess';

export type RestrictedField =
  | 'customer.email'
  | 'customer.phone'
  | 'contact.email'
  | 'persona.transactional'
  | 'persona.cohort'
  | 'budget.line';

/** Persona-level data permissions: who reads a persona's spend and cohort figures. */
export const PERSONA_DATA_ROLES: readonly AppRole[] = [
  'CMO',
  'Campaign Manager',
  'Brand Manager',
  'Legal/Compliance Reviewer',
  'Platform Admin',
];

const CUSTOMER_CONTACT_OPEN_TO =
  'Roles that manage customer records: Campaign Manager, Legal/Compliance Reviewer, Platform Admin, and the Customer Relationship Specialist for the customers of their own scope';

interface FieldRule {
  label: string;
  rule: (role: AppRole) => boolean;
  /** Who it is open to, as read on the access page. */
  openTo: string;
}

export const FIELD_RULES: Readonly<Record<RestrictedField, FieldRule>> = {
  'customer.email': { label: 'Customer email', rule: canSeePii, openTo: CUSTOMER_CONTACT_OPEN_TO },
  'customer.phone': { label: 'Customer phone', rule: canSeePii, openTo: CUSTOMER_CONTACT_OPEN_TO },
  'contact.email': {
    label: 'Account contact email',
    rule: canSeeContactEmail,
    openTo: 'In the organizational structure, the same as customer email, so the CMO and Brand Manager see the mask. Outside it, everyone who opens accounts except the Executive view, with sales roles on their own accounts.',
  },
  'persona.transactional': {
    label: 'Persona transactional data',
    rule: (role) => PERSONA_DATA_ROLES.includes(role),
    openTo: PERSONA_DATA_ROLES.join(', '),
  },
  'persona.cohort': {
    label: 'Persona cohort size and consent',
    rule: (role) => PERSONA_DATA_ROLES.includes(role),
    openTo: PERSONA_DATA_ROLES.join(', '),
  },
  'budget.line': {
    label: 'Budget actuals and committed spend',
    rule: (role) => canSeeBudgetLine(role),
    openTo: `${BUDGET_LINE_ROLES.join(', ')}, Finance Analyst. Each for their own lines. Agencies see the mask. Store, field and specialist roles see the mask.`,
  },
};

export const canSeeField = (role: AppRole, field: RestrictedField): boolean => FIELD_RULES[field].rule(role);

/** The value, or the mask. Use this for anything that is not rendered through `<Masked />`. */
export function fieldText(role: AppRole, field: RestrictedField, value: string): string {
  return canSeeField(role, field) ? value : MASK;
}

/** Text a search may match: a masked value contributes nothing, so it cannot be found. */
export const searchableText = (role: AppRole, field: RestrictedField, value: string): string =>
  canSeeField(role, field) ? value : '';

/** CSV columns by header. `customer.*` is the widest rule, so an unknown email column takes it. */
const MASKED_COLUMNS: readonly { pattern: RegExp; field: RestrictedField }[] = [
  { pattern: /e-?mail/i, field: 'customer.email' },
  { pattern: /phone|mobile/i, field: 'customer.phone' },
];

/**
 * The last line of defence for an export. A list passes what it shows, which is masked
 * already, but a column added later without thinking still lands here.
 */
export function maskExportRows(rows: readonly Record<string, unknown>[], role: AppRole): Record<string, unknown>[] {
  const masked = (column: string): boolean =>
    MASKED_COLUMNS.some(({ pattern, field }) => pattern.test(column) && !canSeeField(role, field));
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([column, value]) => [column, masked(column) && value ? MASK : value])),
  );
}
