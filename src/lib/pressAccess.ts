/**
 * CONT-006: who reads a press statement in the Content studio.
 *
 * A press release or holding statement (`contentType` 'PR') is read by the roles that hold
 * PR & media, read only unless they also edit content, so the PR lead can open the
 * statement it has to defend. The commercial and finance roles that reach Content studio
 * for their own work do not open press statements.
 */
import type { AppRole, ContentType } from '@/data/types';
import { APP_ROLES, canSeeNav } from '@/lib/rbac';

export const PRESS_CONTENT_TYPES: readonly ContentType[] = ['PR'];

/** Roles that reach Content studio for their own work but not for press statements. */
export const PRESS_STATEMENT_DENIED: readonly AppRole[] = [
  'Sales Executive',
  'Account Executive',
  'Customer Success Manager',
  'Field and Store Team',
  'Finance Analyst',
];

export const isPressStatement = (contentType: string | undefined): boolean =>
  contentType !== undefined && (PRESS_CONTENT_TYPES as readonly string[]).includes(contentType);

/** Whether this role may open a content item of this type. */
export function canOpenContentItem(role: AppRole, contentType: string | undefined): boolean {
  if (!isPressStatement(contentType)) return canSeeNav(role, 'content');
  if (PRESS_STATEMENT_DENIED.includes(role)) return false;
  return canSeeNav(role, 'content') || canSeeNav(role, 'pr');
}

/** The roles the restricted screen names for a press statement. */
export const pressStatementReaders = (): AppRole[] => APP_ROLES.filter((r) => canOpenContentItem(r, 'PR'));

/** The content id in `/content/<id>`, if the path is one. */
export function contentIdOfPath(pathname: string): string | undefined {
  return /^\/content\/([^/?#]+)/.exec(pathname)?.[1];
}
