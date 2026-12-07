/**
 * Halvern pack: assets, content and content versions.
 *
 * AST-001 to AST-006 are the data set's six assets with their brand, markets, claim,
 * risk tier and state (FR-6.3.01, FR-X3.01):
 *   AST-001 one-pager, CLM-003, high risk, held for full review LR-001   -> Cataloged
 *   AST-002 white paper, CLM-002, approved with a warning, expires 2026-12-31 -> In Use
 *   AST-003 ISO 27001 sheet, CLM-001, approved, expires 2028-06-29      -> In Use
 *   AST-004 gigabit ad, CLM-005, blocked, fast track refused            -> Rejected
 *   AST-005 threat-blocking ad, CLM-006 expired 2026-09-30, retired     -> Expired
 *   AST-006 Small Business Connect email, no claim, low risk, fast track -> Approved
 * AST-007 to AST-016 are invented working assets.
 *
 * Graph density: every asset is embedded in two or more versions, except AST-004
 * (Rejected: carried only by the discarded ad it was made for) and AST-015 (Uploaded,
 * not yet catalogued). AST-005 stays referenced by the retired ad on purpose: that is
 * how its linked campaign, CMP-006, shows the expired-claim warning.
 *
 * All copy is written for the demo. It uses only claims the data set allows, and
 * the versions that broke a guardrail say which one.
 */

import type { Asset, Content, ContentVersion } from '../../../types';
import { BRAND, REGION, at, on } from './clock';

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

const asset = (
  id: string,
  filename: string,
  mediaType: Asset['mediaType'],
  brandId: string,
  status: Asset['status'],
  createdAt: string,
  updatedAt: string,
  rightsExpiry?: string,
): Asset => ({
  id,
  filename,
  mediaType,
  brandId,
  ...(rightsExpiry ? { rightsExpiry } : {}),
  status,
  createdAt,
  updatedAt,
});

export const assets: Asset[] = [
  asset('AST-001', 'halvern-managed_managed-core-service_one-pager_DE-FR-NL_CLM-003.pdf', 'document', BRAND.managed, 'Cataloged', at(-35, '10:00'), at(-8, '14:00')),
  asset('AST-002', 'halvern-cloud_cloud-platform_white-paper_DE-FR_CLM-002.pdf', 'document', BRAND.cloud, 'In Use', on('2026-03-16', '10:00'), on('2026-07-01', '09:00'), '2026-12-31'),
  asset('AST-003', 'halvern-secure_iso-27001_compliance-sheet_DE-FR-NL-UK_CLM-001.pdf', 'document', BRAND.secure, 'In Use', on('2026-05-25', '10:00'), on('2026-06-01', '09:00'), '2028-06-29'),
  asset('AST-004', 'tidemark_home-connect-plus_gigabit-ad_UK_CLM-005.png', 'image', BRAND.tidemark, 'Rejected', on('2026-10-29', '11:00'), on('2026-10-31', '17:00')),
  asset('AST-005', 'halvern-secure_threat-blocking_social-ad_DE-NL_CLM-006.png', 'image', BRAND.secure, 'Expired', on('2026-06-08', '10:00'), on('2026-10-01', '08:30'), '2026-09-30'),
  asset('AST-006', 'tidemark_small-business-connect_email_UK.png', 'image', BRAND.tidemark, 'Approved', at(-21, '10:00'), at(-18, '15:00')),
  asset('AST-007', 'halvern-secure_soc-analysts_berlin_photo-set.jpg', 'image', BRAND.secure, 'In Use', on('2026-04-20', '10:00'), at(-40, '10:00'), '2027-12-31'),
  asset('AST-008', 'halvern-managed_delivery-centres_photo-set.jpg', 'image', BRAND.managed, 'In Use', on('2026-01-19', '10:00'), at(-60, '10:00'), '2027-06-30'),
  asset('AST-009', 'tidemark_households-at-home_photo-set_UK.jpg', 'image', BRAND.tidemark, 'In Use', on('2026-05-11', '10:00'), at(-90, '10:00'), '2027-05-10'),
  asset('AST-010', 'tidemark_winter-offer_key-visual_UK.png', 'image', BRAND.tidemark, 'In Use', on('2026-09-14', '10:00'), on('2026-09-28', '15:00'), '2026-12-15'),
  asset('AST-011', 'halvern-secure_mdr_explainer_90s.mp4', 'video', BRAND.secure, 'Approved', at(-26, '10:00'), at(-19, '16:00'), '2027-11-30'),
  asset('AST-012', 'halvern-cloud_migration-assessment_explainer_60s.mp4', 'video', BRAND.cloud, 'In Use', on('2026-02-23', '10:00'), on('2026-03-02', '09:00'), '2027-03-01'),
  asset('AST-013', 'halvern-group_logo-pack_all-brands.zip', 'image', BRAND.managed, 'In Use', on('2025-11-03', '09:00'), on('2026-01-12', '09:00')),
  asset('AST-014', 'tidemark_spring-switch_key-visual_UK.png', 'image', BRAND.tidemark, 'Archived', on('2026-02-16', '10:00'), on('2026-06-01', '09:00'), '2026-05-31'),
  asset('AST-015', 'tidemark_preference-centre_screens_draft.png', 'image', BRAND.tidemark, 'Uploaded', at(-4, '16:20'), at(-4, '16:20')),
  asset('AST-016', 'halvern-group_townhall_slide-template.pptx', 'document', BRAND.managed, 'Approved', at(-14, '10:00'), at(-9, '11:00')),
];

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

const content = (row: Omit<Content, 'workflowId' | 'createdAt' | 'updatedAt'> & { created: string; updated: string }): Content => {
  const { created, updated, ...rest } = row;
  return { ...rest, workflowId: 'WF-001', createdAt: created, updatedAt: updated };
};

export const contents: Content[] = [
  content({ id: 'CNT-001', title: 'Managed Core Service one-pager', contentType: 'page', status: 'In Review', classification: 'Internal', briefId: 'BRF-001', campaignId: 'CMP-001', brandId: BRAND.managed, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-002', created: at(-34, '10:00'), updated: at(-8, '14:00') }),
  content({ id: 'CNT-002', title: 'Pilot announcement email', contentType: 'email', status: 'Draft', classification: 'Internal', briefId: 'BRF-001', campaignId: 'CMP-001', brandId: BRAND.managed, ownerStakeholderId: 'STK-006', currentVersionId: 'CV-003', created: at(-12, '10:00'), updated: at(-12, '10:06') }),
  content({ id: 'CNT-003', title: 'MDR launch email, DE and NL', contentType: 'email', status: 'Approved', classification: 'Public', briefId: 'BRF-002', campaignId: 'CMP-002', brandId: BRAND.secure, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-006', created: at(-24, '10:00'), updated: at(-6, '15:00') }),
  content({ id: 'CNT-004', title: 'MDR detection results webinar invitation', contentType: 'email', status: 'Rework', classification: 'Public', briefId: 'BRF-002', campaignId: 'CMP-002', brandId: BRAND.secure, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-008', created: at(-15, '10:00'), updated: at(-4, '10:24') }),
  content({ id: 'CNT-005', title: 'Home Connect Plus retention email', contentType: 'email', status: 'Published', classification: 'Public', briefId: 'BRF-003', campaignId: 'CMP-003', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-010', created: on('2026-06-15', '10:00'), updated: at(-30, '11:00') }),
  content({ id: 'CNT-006', title: 'Home Connect Plus subscriptions page', contentType: 'page', status: 'Published', classification: 'Public', campaignId: 'CMP-003', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-011', created: on('2026-07-20', '10:00'), updated: on('2026-08-03', '09:00') }),
  content({ id: 'CNT-007', title: 'Retention paid social set', contentType: 'post', status: 'Published', classification: 'Public', campaignId: 'CMP-003', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-012', created: on('2026-07-27', '10:00'), updated: on('2026-08-07', '09:00') }),
  content({ id: 'CNT-008', title: 'Home Connect Plus gigabit ad', contentType: 'post', status: 'Discarded', classification: 'Public', campaignId: 'CMP-003', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-013', created: on('2026-10-29', '11:00'), updated: on('2026-10-31', '17:00') }),
  content({ id: 'CNT-009', title: 'Winter broadband offer email', contentType: 'email', status: 'Published', classification: 'Public', briefId: 'BRF-004', campaignId: 'CMP-005', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-015', created: on('2026-09-21', '10:00'), updated: on('2026-10-20', '15:00') }),
  content({ id: 'CNT-010', title: 'Winter offer retail media banners', contentType: 'post', status: 'Approved', classification: 'Public', briefId: 'BRF-004', campaignId: 'CMP-005', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-016', created: on('2026-09-24', '10:00'), updated: on('2026-10-02', '12:00') }),
  content({ id: 'CNT-011', title: 'ISO 27001 compliance sheet', contentType: 'page', status: 'Published', classification: 'Public', briefId: 'BRF-005', campaignId: 'CMP-006', brandId: BRAND.secure, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-019', created: on('2026-05-25', '10:00'), updated: on('2026-06-12', '09:00') }),
  content({ id: 'CNT-012', title: 'Threat-blocking social ad', contentType: 'post', status: 'Retired', classification: 'Public', briefId: 'BRF-005', campaignId: 'CMP-006', brandId: BRAND.secure, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-021', created: on('2026-06-08', '10:00'), updated: on('2026-10-01', '08:30') }),
  content({ id: 'CNT-013', title: 'Regulated-sector account-based ad set', contentType: 'post', status: 'Published', classification: 'Public', campaignId: 'CMP-006', brandId: BRAND.secure, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-022', created: on('2026-07-27', '10:00'), updated: on('2026-08-07', '09:00') }),
  content({ id: 'CNT-014', title: 'Cloud migration credit partner email', contentType: 'email', status: 'Archived', classification: 'Internal', campaignId: 'CMP-007', brandId: BRAND.cloud, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-023', created: on('2026-09-21', '10:00'), updated: at(-4, '17:00') }),
  content({ id: 'CNT-015', title: 'Managed Services renewal email, France', contentType: 'email', status: 'Published', classification: 'Public', campaignId: 'CMP-008', brandId: BRAND.managed, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-025', created: on('2026-01-19', '10:00'), updated: on('2026-04-06', '09:00') }),
  content({ id: 'CNT-016', title: 'Rivage volume rebate partner note (TP-05)', contentType: 'email', status: 'Approved', classification: 'Internal', campaignId: 'CMP-008', brandId: BRAND.managed, ownerStakeholderId: 'STK-006', currentVersionId: 'CV-026', created: on('2026-09-28', '10:00'), updated: on('2026-10-05', '12:00') }),
  content({ id: 'CNT-017', title: 'Cloud platform white paper', contentType: 'page', status: 'Published', classification: 'Public', briefId: 'BRF-006', campaignId: 'CMP-009', brandId: BRAND.cloud, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-028', created: on('2026-03-16', '10:00'), updated: on('2026-07-01', '09:00') }),
  content({ id: 'CNT-018', title: 'Cloud Migration Assessment offer email', contentType: 'email', status: 'Published', classification: 'Public', briefId: 'BRF-006', campaignId: 'CMP-009', brandId: BRAND.cloud, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-030', created: on('2026-03-23', '10:00'), updated: on('2026-04-06', '09:00') }),
  content({ id: 'CNT-019', title: 'Tidemark preference centre page', contentType: 'page', status: 'In Review', classification: 'Public', briefId: 'BRF-007', campaignId: 'CMP-010', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-032', created: at(-10, '10:00'), updated: at(-3, '10:05') }),
  content({ id: 'CNT-020', title: 'Small Business Connect email', contentType: 'email', status: 'Approved', classification: 'Public', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-034', created: at(-21, '10:00'), updated: at(-18, '15:00') }),
  content({ id: 'CNT-021', title: 'Zeeland Health case study', contentType: 'page', status: 'Draft', classification: 'Confidential', campaignId: 'CMP-011', brandId: BRAND.managed, ownerStakeholderId: 'STK-006', currentVersionId: 'CV-035', created: on('2026-09-07', '10:00'), updated: at(-25, '16:00') }),
  content({ id: 'CNT-022', title: 'Spring switch offer email', contentType: 'email', status: 'Archived', classification: 'Public', campaignId: 'CMP-012', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-007', currentVersionId: 'CV-037', created: on('2026-02-16', '10:00'), updated: on('2026-06-01', '09:00') }),
  content({ id: 'CNT-023', title: 'Holding statement: UK email consent query', contentType: 'PR', status: 'Published', classification: 'Public', brandId: BRAND.tidemark, ownerStakeholderId: 'STK-004', currentVersionId: 'CV-038', created: at(-9, '09:05'), updated: at(-9, '11:40') }),
  content({ id: 'CNT-024', title: 'Statement: expired threat-blocking claim withdrawn', contentType: 'PR', status: 'Published', classification: 'Public', brandId: BRAND.secure, ownerStakeholderId: 'STK-004', currentVersionId: 'CV-039', created: on('2026-10-01', '09:10'), updated: on('2026-10-01', '12:00') }),
  content({ id: 'CNT-025', title: 'October engagement survey results', contentType: 'page', status: 'Approved', classification: 'Internal', brandId: BRAND.managed, ownerStakeholderId: 'STK-009', currentVersionId: 'CV-041', created: at(-6, '10:00'), updated: at(-2, '15:00') }),
  content({ id: 'CNT-026', title: 'ISO 27001 certification press release', contentType: 'PR', status: 'Published', classification: 'Public', briefId: 'BRF-005', campaignId: 'CMP-006', brandId: BRAND.secure, ownerStakeholderId: 'STK-008', currentVersionId: 'CV-043', created: on('2026-05-27', '10:00'), updated: on('2026-06-02', '08:00') }),
  content({ id: 'CNT-027', title: 'Cloud Platform Operations launch email, France', contentType: 'email', status: 'Draft', classification: 'Confidential', briefId: 'BRF-008', campaignId: 'CMP-004', brandId: BRAND.cloud, ownerStakeholderId: 'STK-002', currentVersionId: 'CV-044', created: at(-14, '10:00'), updated: at(-14, '10:05') }),
];

/* ------------------------------------------------------------------ */
/* Content versions                                                    */
/* ------------------------------------------------------------------ */

const GEN = 'simulated-ai · deterministic';

const version = (
  id: string,
  contentId: string,
  versionNumber: string,
  locale: string,
  body: string,
  createdAt: string,
  extra: Partial<Pick<ContentVersion, 'regionId' | 'assetIds' | 'approvalId' | 'provenance'>> = {},
): ContentVersion => ({
  id,
  contentId,
  versionNumber,
  locale,
  body,
  aiGenerated: extra.provenance !== undefined && extra.provenance.source !== 'manual',
  ...extra,
  createdAt,
  updatedAt: createdAt,
});

export const contentVersions: ContentVersion[] = [
  // CNT-001: held for full review LR-001, because it carries CLM-003.
  version('CV-001', 'CNT-001', 'V1', 'en-GB',
    'Managed Core Service runs your endpoints from our Hamburg, Lyon and Utrecht delivery centres for EUR 18.50 per managed endpoint a month. In Q3 2026 our average response time for critical incidents was 13 minutes. Service levels are set in your contract schedule.',
    at(-34, '10:00'), { assetIds: ['AST-001', 'AST-008'], approvalId: 'APR-007' }),
  version('CV-002', 'CNT-001', 'V1.1', 'de-DE',
    'Der Managed Core Service betreut Ihre Endgeräte aus unseren Delivery Centern in Hamburg, Lyon und Utrecht für EUR 18,50 pro verwaltetem Endgerät und Monat. Im dritten Quartal 2026 lag unsere durchschnittliche Reaktionszeit bei kritischen Vorfällen bei 13 Minuten. Servicelevels sind in Ihrem Vertrag festgelegt.',
    at(-8, '14:00'), { regionId: REGION.de, assetIds: ['AST-001'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the one-pager into de-DE; keep the Q3 2026 measured figure and the contract-schedule sentence verbatim.', derivedFromVersionId: 'CV-001' } }),

  // CNT-002: an agent draft nobody has accepted yet; the campaign is blocked at G4.
  version('CV-003', 'CNT-002', 'V1', 'en-GB',
    'Two of your sites can run Managed Core Service before anyone else. The pilot covers endpoint management from our Hamburg Delivery Centre, reported every month against the service levels in your schedule. We will confirm the start date once the service passes its final launch gate.',
    at(-12, '10:06'), { assetIds: ['AST-013'], provenance: { source: 'ai-draft', generator: GEN, basis: 'Draft a pilot invitation for the IT champion persona; no response-time figure while CLM-003 is in review.', personaId: 'PER-002', channelId: 'CHN-001' } }),

  // CNT-003: approved MDR launch email, with two agent localisations.
  version('CV-004', 'CNT-003', 'V1', 'en-GB',
    'Managed Detection and Response watches your endpoints around the clock from our certified security operations, for EUR 14.20 per endpoint a month. In our TST-002 test of 27 August 2026, the service detected 92% of the tested attack scenarios against a 90% target. Halvern Secure is certified to ISO/IEC 27001 for managed security operations.',
    at(-24, '10:00'), { assetIds: ['AST-011', 'AST-013'], approvalId: 'APR-008' }),
  version('CV-005', 'CNT-003', 'V1', 'de-DE',
    'Managed Detection and Response überwacht Ihre Endgeräte rund um die Uhr aus unserem zertifizierten Security Operations Center, für EUR 14,20 pro Endgerät und Monat. Im Test TST-002 vom 27. August 2026 erkannte der Dienst 92 % der getesteten Angriffsszenarien bei einem Ziel von 90 %.',
    at(-20, '10:04'), { regionId: REGION.de, assetIds: ['AST-011'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the MDR launch email into de-DE; keep the TST-002 reference and the tested-scenarios wording.', derivedFromVersionId: 'CV-004' } }),
  version('CV-006', 'CNT-003', 'V1', 'nl-NL',
    'Managed Detection and Response bewaakt uw endpoints dag en nacht vanuit onze gecertificeerde security operations, voor EUR 14,20 per endpoint per maand. In test TST-002 van 27 augustus 2026 detecteerde de dienst 92% van de geteste aanvalsscenario\'s, tegen een doel van 90%.',
    at(-20, '10:14'), { regionId: REGION.nl, assetIds: ['AST-011'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the MDR launch email into nl-NL; keep the TST-002 reference and the tested-scenarios wording.', derivedFromVersionId: 'CV-004' } }),

  // CNT-004: V1 broke GRD-07; the agent's refinement is waiting for a person.
  version('CV-007', 'CNT-004', 'V1', 'en-GB',
    'Join our webinar on 9 December: see how Managed Detection and Response blocks 99% of threats before they reach your network. Our analysts will walk through live detections.',
    at(-15, '10:00'), { assetIds: ['AST-011'], approvalId: 'APR-009' }),
  version('CV-008', 'CNT-004', 'V1.1', 'en-GB',
    'Join our webinar on 9 December: we walk through the TST-002 detection test of 27 August 2026, in which Managed Detection and Response detected 92% of the tested attack scenarios against a 90% target. Our analysts explain which scenarios were tested and what the result does and does not cover.',
    at(-4, '10:24'), { assetIds: ['AST-011'], provenance: { source: 'refinement', generator: GEN, basis: 'Remove the expired CLM-006 claim and restate detection performance as the TST-002 result for the tested scenarios only.', derivedFromVersionId: 'CV-007', feedback: 'POL-008 (GRD-07): "blocks 99% of threats" expired with CLM-006 on 2026-09-30. Cite TST-002 under POL-007.', preservedFragments: ['Join our webinar on 9 December'] } }),

  // CNT-005: the retention email, two waves.
  version('CV-009', 'CNT-005', 'V1', 'en-GB',
    'Your Home Connect Plus trial is halfway through. Keep the same connection for GBP 25.00 a month, with set-up help at home if you need it. You can change or pause your plan at any time.',
    on('2026-06-29', '10:00'), { regionId: REGION.uk, assetIds: ['AST-009', 'AST-013'] }),
  version('CV-010', 'CNT-005', 'V2', 'en-GB',
    'Winter evenings at home are better connected. Stay with Home Connect Plus for GBP 25.00 a month, and talk to us any time something drops. You are receiving this because you agreed to hear from Tidemark Home Connect.',
    at(-30, '11:00'), { regionId: REGION.uk, assetIds: ['AST-009'], approvalId: 'APR-010' }),

  version('CV-011', 'CNT-006', 'V1', 'en-GB',
    'Home Connect Plus: one home connection, one monthly price of GBP 25.00, and help in your language when you need it. Change, pause or end your plan from this page.',
    on('2026-08-03', '09:00'), { regionId: REGION.uk, assetIds: ['AST-009'] }),
  version('CV-012', 'CNT-007', 'V1', 'en-GB',
    'Staying in? Home Connect Plus keeps the whole house online for GBP 25.00 a month. Questions about your connection? Our UK team answers seven days a week.',
    on('2026-08-07', '09:00'), { regionId: REGION.uk, assetIds: ['AST-009'] }),

  // CNT-008: the gigabit ad (AST-004), refused under POL-005.
  version('CV-013', 'CNT-008', 'V1', 'en-GB',
    'Gigabit home broadband with 99.9% uptime. Switch to Home Connect Plus today.',
    on('2026-10-29', '11:00'), { regionId: REGION.uk, assetIds: ['AST-004'], approvalId: 'APR-011' }),

  // CNT-009: wave 1 went out on 13 October; wave 2 is held by CRI-002.
  version('CV-014', 'CNT-009', 'V1', 'en-GB',
    'The winter broadband offer is here. Home Connect Plus for GBP 25.00 a month in store at Thames Retail Group or online until 15 December. Prices exclude VAT.',
    on('2026-10-06', '10:00'), { regionId: REGION.uk, assetIds: ['AST-010', 'AST-013'], approvalId: 'APR-012' }),
  version('CV-015', 'CNT-009', 'V1.1', 'en-GB',
    'Still thinking about the winter offer? Home Connect Plus is GBP 25.00 a month until 15 December, with set-up help at home included. Prices exclude VAT.',
    on('2026-10-20', '15:00'), { regionId: REGION.uk, assetIds: ['AST-010'], provenance: { source: 'variant', generator: GEN, basis: 'Second-wave variant for the subscriber persona; same offer terms, no speed or uptime figures.', derivedFromVersionId: 'CV-014', personaId: 'PER-007', channelId: 'CHN-001' } }),

  version('CV-016', 'CNT-010', 'V1', 'en-GB',
    'Winter offer: Home Connect Plus, GBP 25.00 a month. Ask in store.',
    on('2026-10-02', '12:00'), { regionId: REGION.uk, assetIds: ['AST-010', 'AST-009'] }),

  // CNT-011: ISO 27001 sheet, with two agent localisations.
  version('CV-017', 'CNT-011', 'V1', 'en-GB',
    'Halvern Secure is certified to ISO/IEC 27001 for managed security operations under certificate CERT-ISO27001-2025, issued on 30 June 2025 and valid until 29 June 2028. This sheet sets out the certificate scope, the controls it covers and how we report on them to regulated customers.',
    on('2026-06-01', '09:00'), { assetIds: ['AST-003', 'AST-007'], approvalId: 'APR-013' }),
  version('CV-018', 'CNT-011', 'V1', 'de-DE',
    'Halvern Secure ist für Managed Security Operations nach ISO/IEC 27001 zertifiziert (Zertifikat CERT-ISO27001-2025, ausgestellt am 30. Juni 2025, gültig bis 29. Juni 2028). Dieses Datenblatt beschreibt den Geltungsbereich des Zertifikats und unser Reporting gegenüber regulierten Kunden.',
    on('2026-06-08', '10:05'), { regionId: REGION.de, assetIds: ['AST-003'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the compliance sheet into de-DE using LGL-004.', derivedFromVersionId: 'CV-017' } }),
  version('CV-019', 'CNT-011', 'V1', 'nl-NL',
    'Halvern Secure is gecertificeerd volgens ISO/IEC 27001 voor managed security operations (certificaat CERT-ISO27001-2025, afgegeven op 30 juni 2025, geldig tot 29 juni 2028). Dit overzicht beschrijft de reikwijdte van het certificaat en onze rapportage aan gereguleerde klanten.',
    on('2026-06-12', '09:00'), { regionId: REGION.nl, assetIds: ['AST-003'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the compliance sheet into nl-NL; keep the certificate number and dates verbatim.', derivedFromVersionId: 'CV-017' } }),

  // CNT-012: retired with AST-005 when CLM-006 expired.
  version('CV-020', 'CNT-012', 'V1', 'en-GB',
    'Halvern Secure blocks 99% of threats. Managed security for regulated sectors.',
    on('2026-06-08', '10:00'), { assetIds: ['AST-005', 'AST-007'], approvalId: 'APR-014' }),
  version('CV-021', 'CNT-012', 'V1', 'de-DE',
    'Halvern Secure blockiert 99 % aller Bedrohungen. Managed Security für regulierte Branchen.',
    on('2026-06-10', '10:00'), { regionId: REGION.de, assetIds: ['AST-005'] }),

  version('CV-022', 'CNT-013', 'V1', 'en-GB',
    'Healthcare, finance or public sector? Our security operations are certified to ISO/IEC 27001 for managed security operations. Download the compliance sheet.',
    on('2026-08-07', '09:00'), { assetIds: ['AST-007', 'AST-003'] }),

  version('CV-023', 'CNT-014', 'V1', 'de-DE',
    'Für Ihre Kunden im Oktober: ein Gutschein für das Cloud Migration Assessment. Gültig vom 1. bis 31. Oktober 2026 über Brightpath Distribution. Halvern Cloud verfügt über einen SOC-2-Type-II-Bericht für den Zeitraum 1. Juli 2025 bis 30. Juni 2026.',
    on('2026-09-28', '10:00'), { regionId: REGION.de, assetIds: ['AST-002', 'AST-012'] }),

  version('CV-024', 'CNT-015', 'V1', 'fr-FR',
    'Votre contrat Halvern Managed arrive à échéance : renouvelez-le et ajoutez la sécurité managée au même contrat. Nos niveaux de service sont mesurés chaque mois et présentés lors de votre revue de service.',
    on('2026-01-26', '10:00'), { regionId: REGION.fr, assetIds: ['AST-008', 'AST-013'] }),
  version('CV-025', 'CNT-015', 'V2', 'fr-FR',
    'Renouvelez votre contrat Halvern Managed avant la fin de l\'année et ajoutez Managed Detection and Response au même contrat. Les chiffres présentés décrivent des performances mesurées sur la période indiquée et ne constituent pas un engagement contractuel.',
    on('2026-04-06', '09:00'), { regionId: REGION.fr, assetIds: ['AST-008'] }),

  version('CV-026', 'CNT-016', 'V1', 'fr-FR',
    'Remise sur volume distributeur (TP-05) : du 1er octobre au 31 décembre 2026, les renouvellements Halvern Managed passés par Rivage Channel bénéficient de la remise convenue. Merci de transmettre ces conditions à vos revendeurs actifs.',
    on('2026-10-05', '12:00'), { regionId: REGION.fr, assetIds: ['AST-008'] }),

  version('CV-027', 'CNT-017', 'V1', 'en-GB',
    'How we move and run cloud workloads: the reference architecture, the operating model and the controls behind our SOC 2 Type II report for the period 1 July 2025 to 30 June 2026. The report is available to customers under a non-disclosure agreement; the renewal report is due by 31 December 2026.',
    on('2026-03-16', '10:00'), { assetIds: ['AST-002', 'AST-012'], approvalId: 'APR-015' }),
  version('CV-028', 'CNT-017', 'V1', 'fr-FR',
    'Comment nous migrons et exploitons vos charges cloud : architecture de référence, modèle opérationnel et contrôles couverts par notre rapport SOC 2 Type II pour la période du 1er juillet 2025 au 30 juin 2026. Le rapport est disponible sous accord de confidentialité.',
    on('2026-07-01', '09:00'), { regionId: REGION.fr, assetIds: ['AST-002'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the white paper summary into fr-FR; keep the report period and the NDA condition.', derivedFromVersionId: 'CV-027' } }),

  version('CV-029', 'CNT-018', 'V1', 'fr-FR',
    'Avant de migrer, mesurez. Le Cloud Migration Assessment cartographie vos charges et vos dépendances pour un forfait de EUR 42 000 par projet. Prix hors TVA.',
    on('2026-03-30', '10:00'), { regionId: REGION.fr, assetIds: ['AST-012', 'AST-013'], approvalId: 'APR-016' }),
  version('CV-030', 'CNT-018', 'V1', 'nl-NL',
    'Meet voordat u migreert. Het Cloud Migration Assessment brengt uw workloads en afhankelijkheden in kaart voor een vast bedrag van EUR 42.000 per project. Prijzen exclusief btw.',
    on('2026-04-06', '09:00'), { regionId: REGION.nl, assetIds: ['AST-012'] }),

  // CNT-019: in review past its SLA; the agent variant waits for a person.
  version('CV-031', 'CNT-019', 'V1', 'en-GB',
    'Choose what you hear from us. Set your preferences for Tidemark Home Connect by channel: email, text messages and post. Your choice applies to Tidemark only and you can change it at any time.',
    at(-10, '10:00'), { regionId: REGION.uk, assetIds: ['AST-013'], approvalId: 'APR-017' }),
  version('CV-032', 'CNT-019', 'V1.1', 'en-GB',
    'You decide what Tidemark Home Connect sends you. Pick email, texts or post, or none at all. Every message we send checks your choice first, and you can change it here whenever you like.',
    at(-3, '10:05'), { regionId: REGION.uk, assetIds: ['AST-013'], provenance: { source: 'variant', generator: GEN, basis: 'Plain-English variant for the household member persona (POL-009), same consent choices.', derivedFromVersionId: 'CV-031', personaId: 'PER-006', channelId: 'CHN-003' } }),

  // CNT-020: AST-006 through the fast track with a sample check (FR-X3.02).
  version('CV-033', 'CNT-020', 'V1', 'en-GB',
    'Running a shop, a studio or a small office? Tell us what your site needs from its connection and we will let you know when Small Business Connect is ready.',
    at(-21, '10:00'), { regionId: REGION.uk, assetIds: ['AST-006'], approvalId: 'APR-018' }),
  version('CV-034', 'CNT-020', 'V1.1', 'en-GB',
    'Running a shop, a studio or a small office? Tell us what your site needs from its connection and we will let you know when Small Business Connect is ready. No commitment, and you can unsubscribe at any time.',
    at(-18, '15:00'), { regionId: REGION.uk, assetIds: ['AST-006'] }),

  version('CV-035', 'CNT-021', 'V1', 'en-GB',
    'How a Dutch healthcare group runs its IT estate with Halvern Managed from our Utrecht Delivery Centre. Draft: on hold while the customer relationship is under review.',
    on('2026-09-21', '10:00'), { regionId: REGION.nl, assetIds: ['AST-008'], approvalId: 'APR-019' }),

  version('CV-036', 'CNT-022', 'V1', 'en-GB',
    'Spring into a better connection: switch to Home Connect Plus this spring for GBP 25.00 a month.',
    on('2026-02-23', '10:00'), { regionId: REGION.uk, assetIds: ['AST-014'] }),
  version('CV-037', 'CNT-022', 'V2', 'en-GB',
    'Last chance to switch this spring: Home Connect Plus for GBP 25.00 a month, offer ends 29 May. Prices exclude VAT.',
    on('2026-05-11', '10:00'), { regionId: REGION.uk, assetIds: ['AST-014'] }),

  // CNT-023: the CRI-002 holding statement.
  version('CV-038', 'CNT-023', 'V1', 'en-GB',
    'We have received a query from the UK data protection regulator about a marketing email sent to a Tidemark Home Connect customer without a recorded consent. We have paused Tidemark marketing email in the UK while every consent record on our lists is verified, and we will respond to the regulator by 28 November. Service to customers is not affected.',
    at(-9, '11:20'), { regionId: REGION.uk, approvalId: 'APR-020' }),
  version('CV-039', 'CNT-024', 'V1', 'en-GB',
    'The claim that Halvern Secure "blocks 99% of threats" expired on 30 September 2026 and has been withdrawn from all our materials. Our current detection result is from test TST-002 of 27 August 2026: 92% of the tested scenarios against a 90% target.',
    on('2026-10-01', '11:30'), { approvalId: 'APR-023' }),

  version('CV-040', 'CNT-025', 'V1', 'en-GB',
    'Thank you to the 81% of colleagues who answered the October survey. Our engagement index is 74 against a target of 76, and our employee net promoter score rose from +18 in April to +22. Career progression for grades G2 and G3 scored lowest; the plan will be reviewed by 31 January 2027.',
    at(-6, '10:00'), { assetIds: ['AST-016'], approvalId: 'APR-028' }),
  version('CV-041', 'CNT-025', 'V1', 'de-DE',
    'Vielen Dank an die 81 % der Kolleginnen und Kollegen, die an der Oktober-Umfrage teilgenommen haben. Unser Engagement-Index liegt bei 74 (Ziel 76), der Employee Net Promoter Score stieg von +18 im April auf +22.',
    at(-2, '15:00'), { regionId: REGION.de, assetIds: ['AST-016'] }),

  version('CV-042', 'CNT-026', 'V1', 'en-GB',
    'Halvern Technologies Group GmbH confirms that its managed security operations are certified to ISO/IEC 27001 under certificate CERT-ISO27001-2025, valid until 29 June 2028. Halvern Secure serves regulated customers in Germany, France, the Netherlands and the United Kingdom.',
    on('2026-05-27', '10:00'), { assetIds: ['AST-007', 'AST-013'], approvalId: 'APR-022' }),
  version('CV-043', 'CNT-026', 'V1', 'fr-FR',
    'Halvern Technologies Group GmbH confirme que ses opérations de sécurité managées sont certifiées ISO/IEC 27001 (certificat CERT-ISO27001-2025, valable jusqu\'au 29 juin 2028).',
    on('2026-06-02', '08:00'), { regionId: REGION.fr, assetIds: ['AST-007'], provenance: { source: 'localization', generator: GEN, basis: 'Localise the certification release into fr-FR using LGL-005.', derivedFromVersionId: 'CV-042' } }),

  // CNT-027: agent draft for a launch that cannot happen before G5.
  version('CV-044', 'CNT-027', 'V1', 'fr-FR',
    'Cloud Platform Operations exploite vos charges cloud pour EUR 310 par charge et par mois. Brouillon : ne pas envoyer avant le passage du produit en G5 et la réussite du nouveau test de charge.',
    at(-14, '10:05'), { regionId: REGION.fr, assetIds: ['AST-012'], provenance: { source: 'ai-draft', generator: GEN, basis: 'Draft a French launch email for the technical evaluator persona; no cost-reduction percentage (CLM-004 withdrawn).', personaId: 'PER-003', channelId: 'CHN-001' } }),
];
