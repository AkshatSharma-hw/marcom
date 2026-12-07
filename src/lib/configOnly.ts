/**
 * XC-020. One rule for the Platform Admin: it configures the platform and reads everything
 * else. It configures connectors and integrations, customer data sources and identity
 * rules, the AI context sources, lifecycle automation (held for a VP's approval), users
 * and access, and Administration. On every other module it reads: no create, edit,
 * approve, publish, release, declare, run or delete on a business record.
 *
 * The role matrix (`canDo` in rbac.ts) asks this before any list, so a module list that
 * names the Platform Admin again cannot hand it a business right without the matrix test
 * failing. Kept free of imports so any data module can read it at load.
 */

/** The roles that configure the platform and do no business work. */
export const CONFIG_ONLY_ROLES: readonly string[] = ['Platform Admin'];

export const isConfigOnly = (role: string): boolean => CONFIG_ONLY_ROLES.includes(role);

/**
 * The modules a config-only role writes to, all of them configuration: Administration,
 * Integrations, Roles & access, AI context sources, customer data sources and identity
 * rules, and lifecycle automation (held for a VP's approval). Everywhere else it reads.
 */
export const PLATFORM_CONFIG_MODULES: readonly string[] = ['admin', 'integrations', 'access', 'aicontext', 'customers', 'automation'];

/**
 * Configuration that sits on a business module's page and stays the Platform Admin's: a
 * connector feed retry, where a personalization rule lands on the page, a KPI pipeline
 * refresh, and the CRM scoring rules shared with lifecycle automation. The matrix shows
 * these as M, never as an edit of the module's records.
 */
export const PLATFORM_CONFIG_ON_PAGES: readonly string[] = ['commerce', 'personalization', 'scorecard', 'personas'];

/** Whether a config-only role may write to this module at all. */
export const configOnlyWrites = (navKey: string): boolean => PLATFORM_CONFIG_MODULES.includes(navKey);
