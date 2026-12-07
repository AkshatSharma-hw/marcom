/**
 * Halvern pack: jurisdictions, legal clauses and the glossary.
 *
 * From the data set: the consent regimes per market (GDPR for DE, FR and NL; UK GDPR
 * and PECR for the UK), the trademarks TM-01 to TM-04 with their status, the ISO 27001
 * certificate CERT-ISO27001-2025 and the SOC 2 Type II report period, and the October
 * 2026 FX rate used for UK list prices (GBP 1 = EUR 1.158).
 *
 * `JurisdictionCode` has no UK, DE or NL code. UK rules ride on the EU record, whose
 * name says it covers both regimes, and the UK-specific clauses say "UK GDPR and PECR"
 * in their own text. France has its own code and record. The clause wording is written
 * for the demo.
 */

import type { GlossaryTerm, Jurisdiction, LegalClause } from '../../../types';
import { ALL_REGIONS, REGION, at, on } from './clock';

export const jurisdictions: Jurisdiction[] = [
  {
    id: 'JUR-001',
    code: 'GLOBAL',
    name: 'Group-wide (all four markets)',
    regionIds: [...ALL_REGIONS],
    notes:
      'Floor for every asset in DE, FR, NL and the UK: trademark attribution for the Halvern and Tidemark marks, and claims only from the claim library with a market check before use (GRD-08). Amounts are reported in EUR; UK list prices are shown in GBP with the EUR value at the monthly rate.',
    createdAt: at(-700, '09:00'),
    updatedAt: on('2026-10-01', '09:00'),
  },
  {
    id: 'JUR-002',
    code: 'EU',
    name: 'EU GDPR markets and the United Kingdom (UK GDPR and PECR)',
    regionIds: [...ALL_REGIONS],
    notes:
      'Germany, France and the Netherlands follow GDPR; the United Kingdom follows UK GDPR and PECR. Consent is recorded per individual, brand, channel and market, and consent without a recorded source is not counted. The app has no UK jurisdiction code, so UK rules are carried here and named in the clause text.',
    createdAt: at(-700, '09:00'),
    updatedAt: at(-9, '11:00'),
  },
  {
    id: 'JUR-003',
    code: 'FR',
    name: 'France',
    regionIds: [REGION.fr],
    notes:
      'Customer-facing material in France is published in French, with French as the governing text. The public sector market entry (MKT-01) is under procurement review LR-005, due 2027-03-31; no public-sector prospect is contacted before it closes.',
    createdAt: at(-700, '09:00'),
    updatedAt: at(-40, '10:30'),
  },
];

const clause = (
  id: string,
  kind: LegalClause['kind'],
  jurisdictionId: string,
  locale: string,
  channelKinds: LegalClause['channelKinds'],
  text: string,
  effectiveFrom: string,
  extra: Partial<Pick<LegalClause, 'productCategory' | 'supersedesId' | 'version'>> = {},
): LegalClause => ({
  id,
  kind,
  jurisdictionId,
  locale,
  channelKinds,
  text,
  version: extra.version ?? 1,
  effectiveFrom,
  ...(extra.productCategory ? { productCategory: extra.productCategory } : {}),
  ...(extra.supersedesId ? { supersedesId: extra.supersedesId } : {}),
  createdAt: on(effectiveFrom, '08:00'),
  updatedAt: on(effectiveFrom, '08:00'),
});

export const legalClauses: LegalClause[] = [
  clause(
    'LGL-001',
    'trademark',
    'JUR-001',
    'en-GB',
    ['web', 'email', 'press', 'social', 'event'],
    'Halvern® is a registered trademark of Halvern Technologies Group GmbH in the European Union. Halvern Secure™ is the subject of a pending application.',
    '2026-01-12',
  ),
  clause(
    'LGL-002',
    'trademark',
    'JUR-001',
    'en-GB',
    ['web', 'email', 'social'],
    'Tidemark® is a registered trademark of Halvern Technologies UK Ltd in the United Kingdom.',
    '2026-01-12',
    { productCategory: 'home-connectivity' },
  ),
  clause(
    'LGL-003',
    'regulatory',
    'JUR-002',
    'en-GB',
    ['web', 'email', 'press'],
    'Halvern Technologies Group GmbH is certified to ISO/IEC 27001 for managed security operations under certificate CERT-ISO27001-2025, valid until 29 June 2028. The certificate covers the scope stated on it and no other service.',
    '2025-07-01',
    { productCategory: 'security' },
  ),
  clause(
    'LGL-004',
    'regulatory',
    'JUR-002',
    'de-DE',
    ['web', 'email', 'press'],
    'Die Halvern Technologies Group GmbH ist für Managed Security Operations nach ISO/IEC 27001 zertifiziert (Zertifikat CERT-ISO27001-2025, gültig bis 29. Juni 2028). Das Zertifikat gilt nur für den darauf genannten Geltungsbereich.',
    '2025-07-01',
    { productCategory: 'security' },
  ),
  clause(
    'LGL-005',
    'regulatory',
    'JUR-003',
    'fr-FR',
    ['web', 'email', 'press'],
    'Halvern Technologies Group GmbH est certifiée ISO/IEC 27001 pour ses opérations de sécurité managées (certificat CERT-ISO27001-2025, valable jusqu\'au 29 juin 2028). Le certificat ne couvre que le périmètre qui y est indiqué.',
    '2025-07-01',
    { productCategory: 'security' },
  ),
  clause(
    'LGL-006',
    'regulatory',
    'JUR-002',
    'en-GB',
    ['web', 'email'],
    'Halvern Cloud holds a SOC 2 Type II report for the period 1 July 2025 to 30 June 2026, available to customers under a non-disclosure agreement. The renewal report is due by 31 December 2026.',
    '2026-07-01',
    { productCategory: 'cloud' },
  ),
  clause(
    'LGL-007',
    'regulatory',
    'JUR-002',
    'en-GB',
    ['email'],
    'You receive this email because you agreed to hear from this Halvern brand. Your consent covers this brand only. Manage your preferences or unsubscribe at any time using the link below.',
    '2025-11-03',
  ),
  clause(
    'LGL-008',
    'regulatory',
    'JUR-002',
    'de-DE',
    ['email'],
    'Sie erhalten diese E-Mail, weil Sie dem Empfang von Informationen dieser Halvern-Marke zugestimmt haben. Ihre Einwilligung gilt nur für diese Marke. Über den Link unten können Sie Ihre Einstellungen ändern oder sich abmelden.',
    '2025-11-03',
  ),
  clause(
    'LGL-009',
    'regulatory',
    'JUR-003',
    'fr-FR',
    ['email'],
    'Vous recevez cet e-mail parce que vous avez accepté d\'être informé par cette marque Halvern. Votre consentement ne vaut que pour cette marque. Vous pouvez gérer vos préférences ou vous désinscrire à tout moment via le lien ci-dessous.',
    '2025-11-03',
  ),
  clause(
    'LGL-010',
    'regulatory',
    'JUR-002',
    'nl-NL',
    ['email'],
    'U ontvangt deze e-mail omdat u heeft ingestemd met berichten van dit Halvern-merk. Uw toestemming geldt alleen voor dit merk. Via de link hieronder past u uw voorkeuren aan of meldt u zich af.',
    '2025-11-03',
  ),
  clause(
    'LGL-011',
    'regulatory',
    'JUR-002',
    'en-GB',
    ['email'],
    'Tidemark Home Connect sends marketing email only to people who opted in to Tidemark email (UK GDPR and PECR). This email was sent because our records show your consent, its source and its date.',
    '2025-06-02',
    { productCategory: 'home-connectivity' },
  ),
  clause(
    'LGL-012',
    'regulatory',
    'JUR-002',
    'en-GB',
    ['email'],
    'Tidemark Home Connect sends marketing email only to people with a recorded opt-in for Tidemark email under UK GDPR and PECR, checked at the moment of sending. Households without a recorded consent are skipped and the skip is logged.',
    '2026-11-02',
    { productCategory: 'home-connectivity', supersedesId: 'LGL-011', version: 2 },
  ),
  clause(
    'LGL-013',
    'disclaimer',
    'JUR-001',
    'en-GB',
    ['web', 'email', 'social'],
    'Prices exclude VAT. UK prices are set in GBP; EUR equivalents use the October 2026 monthly average rate (GBP 1 = EUR 1.158) and move with the monthly rate.',
    '2026-10-01',
  ),
  clause(
    'LGL-014',
    'disclaimer',
    'JUR-001',
    'en-GB',
    ['web', 'email', 'press', 'event'],
    'Service levels are set in your contract schedule. Figures in this material describe measured performance for the period shown and are not a contractual commitment.',
    '2026-03-02',
  ),
  clause(
    'LGL-015',
    'disclaimer',
    'JUR-003',
    'fr-FR',
    ['web', 'email', 'social'],
    'Prix hors TVA. Les niveaux de service sont fixés dans votre contrat ; les chiffres présentés décrivent des performances mesurées sur la période indiquée et ne constituent pas un engagement contractuel.',
    '2026-03-02',
  ),
  clause(
    'LGL-016',
    'disclaimer',
    'JUR-002',
    'de-DE',
    ['web', 'email', 'event'],
    'Servicelevels sind in Ihrem Vertrag festgelegt. Die Angaben in diesem Material beschreiben gemessene Leistungen im genannten Zeitraum und sind keine vertragliche Zusage.',
    '2026-03-02',
  ),
];

const term = (
  id: string,
  locale: string,
  termText: string,
  approved: string,
  avoid: string[],
  createdOffset: number,
): GlossaryTerm => ({
  id,
  term: termText,
  approved,
  avoid,
  locale,
  createdAt: at(createdOffset, '10:00'),
  updatedAt: at(Math.min(createdOffset + 120, -2), '10:00'),
});

export const glossaryTerms: GlossaryTerm[] = [
  term('GLS-001', 'en-GB', 'Halvern Managed', 'Halvern Managed', ['Halvern Managed Services', 'HM'], -800),
  term('GLS-002', 'en-GB', 'Tidemark Home Connect', 'Tidemark Home Connect', ['Tidemark Broadband', 'Tidemark Connect'], -800),
  term('GLS-003', 'en-GB', 'Managed Detection and Response', 'Managed Detection and Response', ['MDR+', 'managed SOC'], -500),
  term('GLS-004', 'en-GB', 'ISO 27001', 'ISO/IEC 27001', ['ISO 27K', 'ISO-certified product'], -500),
  term('GLS-005', 'en-GB', 'SOC 2 Type II', 'SOC 2 Type II report', ['SOC 2 certified', 'SOC2 certification'], -400),
  term('GLS-006', 'en-GB', 'delivery centre', 'delivery centre', ['delivery center', 'factory', 'plant'], -600),
  term('GLS-007', 'en-GB', 'Cloud Migration Assessment', 'Cloud Migration Assessment', ['free cloud audit', 'cost-cut review'], -300),
  term('GLS-008', 'en-GB', 'UK GDPR', 'UK GDPR and PECR', ['GDPR (UK)', 'EU GDPR'], -400),
  term('GLS-009', 'de-DE', 'GDPR', 'Datenschutz-Grundverordnung (DSGVO)', ['GDPR', 'DS-GVO'], -400),
  term('GLS-010', 'de-DE', 'delivery centre', 'Delivery Center', ['Fabrik', 'Werk'], -400),
  term('GLS-011', 'fr-FR', 'GDPR', 'RGPD', ['GDPR'], -400),
  term('GLS-012', 'fr-FR', 'Managed Detection and Response', 'détection et réponse managées (MDR)', ['SOC managé'], -300),
  term('GLS-013', 'nl-NL', 'GDPR', 'AVG', ['GDPR'], -400),
  term('GLS-014', 'nl-NL', 'service level', 'serviceniveau', ['SLA-garantie'], -300),
];
