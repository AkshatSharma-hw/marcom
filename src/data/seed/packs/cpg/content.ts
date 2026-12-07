/**
 * CPG pack, part 4: assets, content and content versions.
 *
 * Every asset except two is embedded in at least two versions; AST-016 is Uploaded and
 * AST-017 is Rejected, and referencing either from live copy would make its status a lie.
 * AST-010 (the Silk Hair salon routine film) has rights expiring inside sixty days;
 * AST-012 (a Glow Pure model portrait for Brazil) has already expired and is still
 * embedded in the live Brazil cream page.
 */

import type { Asset, Content, ContentVersion } from '../../../types';
import { BR, BW, GP, HT, SD, SH, at, d } from './base';

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

function asset(
  id: string,
  filename: string,
  mediaType: Asset['mediaType'],
  brandId: string,
  status: Asset['status'],
  created: number,
  updated: number,
  rightsExpiry?: string,
): Asset {
  return { id, filename, mediaType, brandId, ...(rightsExpiry ? { rightsExpiry } : {}), status, createdAt: at(created, '09:00'), updatedAt: at(updated, '11:00') };
}

export const assets: Asset[] = [
  asset('AST-001', 'sparkle-dish-festive-kitchen.jpg', 'image', SD, 'In Use', -100, -30, d(300)),
  asset('AST-002', 'sparkle-dish-750ml-packshot.png', 'image', SD, 'In Use', -400, -60),
  asset('AST-003', 'glow-pure-serum-30ml-render.png', 'image', GP, 'Approved', -120, -15),
  asset('AST-004', 'glow-pure-texture-macro.jpg', 'image', GP, 'Cataloged', -120, -20, d(420)),
  asset('AST-005', 'hearth-tea-club-12-pack-shot.png', 'image', HT, 'In Use', -300, -40),
  asset('AST-006', 'hearth-tea-kitchen-table.jpg', 'image', HT, 'In Use', -200, -30, d(200)),
  asset('AST-007', 'brightwash-colour-care-1l.png', 'image', BW, 'Archived', -380, -20),
  asset('AST-008', 'brightwash-washing-line.jpg', 'image', BW, 'In Use', -200, -50, d(330)),
  asset('AST-009', 'hearth-tea-zero-sugar-label-closeup.jpg', 'image', HT, 'In Use', -80, -4),
  // Rights end in 45 days: the salon and stylist releases for the film, not a stock licence.
  asset('AST-010', 'silk-hair-salon-routine.mp4', 'video', SH, 'In Use', -130, -3, d(45)),
  asset('AST-011', 'silk-hair-repair-duo-packshot.png', 'image', SH, 'In Use', -420, -14),
  // Model release ended on 5 October; the live Brazil cream page still carries it.
  asset('AST-012', 'glow-pure-model-portrait-brazil.jpg', 'image', GP, 'Expired', -330, -26, d(-26)),
  asset('AST-013', 'glow-pure-daily-cream-50g.png', 'image', GP, 'In Use', -400, -60),
  asset('AST-014', 'sparkle-dish-500ml-packshot.png', 'image', SD, 'In Use', -400, -26),
  asset('AST-015', 'brightwash-1-5l-packshot.png', 'image', BW, 'In Use', -300, -50),
  asset('AST-016', 'hearth-tea-cold-brew-sachet-concept.png', 'image', HT, 'Uploaded', -9, -9),
  asset('AST-017', 'glow-pure-before-after-comparison.jpg', 'image', GP, 'Rejected', -60, -55),
  asset('AST-018', 'sparkle-dish-refill-pouch-render.png', 'image', SD, 'Approved', -230, -70),
  asset('AST-019', 'silk-hair-salao-parceiro-sao-paulo.jpg', 'image', SH, 'Cataloged', -60, -8, d(500)),
  asset('AST-020', 'meridian-statement-letterhead.pdf', 'document', HT, 'In Use', -500, -4),
];

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

function content(
  id: string,
  title: string,
  contentType: Content['contentType'],
  status: Content['status'],
  classification: Content['classification'],
  brandId: string,
  owner: string,
  currentVersionId: string,
  workflowId: string,
  created: number,
  updated: number,
  links: { briefId?: string; campaignId?: string; embargoAt?: string; embargoTimeZone?: string } = {},
): Content {
  return {
    id, title, contentType, status, classification, ...links, brandId, ownerStakeholderId: owner, currentVersionId, workflowId,
    createdAt: at(created, '09:00'), updatedAt: at(updated, '10:00'),
  };
}

/* CAL-006: each press release carries its embargo lift time, 09:00 in the market it is
   announced in (Hearth Tea in the US, Sparkle Dish in India). */
export const contents: Content[] = [
  content('CNT-001', 'Multi-buy season social posts', 'post', 'Published', 'Public', SD, 'STK-007', 'CV-002', 'WF-001', -95, -2, { briefId: 'BRF-001', campaignId: 'CMP-001' }),
  content('CNT-002', 'Festive recipe email', 'email', 'Published', 'Public', SD, 'STK-002', 'CV-003', 'WF-001', -46, -40, { briefId: 'BRF-001', campaignId: 'CMP-001' }),
  content('CNT-003', 'Glow Pure serum launch page', 'page', 'Rework', 'Confidential', GP, 'STK-002', 'CV-005', 'WF-001', -40, -6, { briefId: 'BRF-002', campaignId: 'CMP-002' }),
  content('CNT-004', 'Glow Pure serum launch email', 'email', 'Draft', 'Confidential', GP, 'STK-002', 'CV-006', 'WF-001', -14, -14, { briefId: 'BRF-002', campaignId: 'CMP-002' }),
  content('CNT-005', 'Club value email', 'email', 'Published', 'Public', HT, 'STK-008', 'CV-008', 'WF-001', -150, -60, { briefId: 'BRF-003', campaignId: 'CMP-003' }),
  content('CNT-006', 'Autumn club email with the zero added sugar note', 'email', 'Approved', 'Public', HT, 'STK-008', 'CV-009', 'WF-001', -20, -4, { briefId: 'BRF-003', campaignId: 'CMP-003' }),
  content('CNT-007', 'Club pack social', 'post', 'Published', 'Public', HT, 'STK-008', 'CV-010', 'WF-001', -30, -20, { campaignId: 'CMP-003' }),
  content('CNT-008', 'Colour care multi-pack social', 'post', 'Retired', 'Public', BW, 'STK-010', 'CV-012', 'WF-001', -70, -20, { campaignId: 'CMP-004' }),
  content('CNT-009', 'Zero added sugar product page', 'page', 'Published', 'Public', HT, 'STK-008', 'CV-014', 'WF-001', -60, -4, { briefId: 'BRF-004', campaignId: 'CMP-005' }),
  content('CNT-010', 'Zero added sugar social burst', 'post', 'Approved', 'Public', HT, 'STK-008', 'CV-015', 'WF-001', -25, -4, { briefId: 'BRF-004', campaignId: 'CMP-005' }),
  content('CNT-011', 'Zero added sugar email', 'email', 'Approved', 'Public', HT, 'STK-002', 'CV-016', 'WF-001', -18, -4, { briefId: 'BRF-004', campaignId: 'CMP-005' }),
  content('CNT-012', 'Repair routine social', 'post', 'Published', 'Public', SH, 'STK-007', 'CV-018', 'WF-001', -125, -14, { briefId: 'BRF-005', campaignId: 'CMP-006' }),
  content('CNT-013', 'Repair routine email series', 'email', 'Published', 'Public', SH, 'STK-002', 'CV-019', 'WF-001', -40, -7, { briefId: 'BRF-005', campaignId: 'CMP-006' }),
  content('CNT-014', 'Gift with purchase social, US', 'post', 'Published', 'Public', SH, 'STK-008', 'CV-020', 'WF-001', -35, -26, { campaignId: 'CMP-007' }),
  content('CNT-015', 'Salon partners social (pt-BR)', 'post', 'In Review', 'Public', SH, 'STK-007', 'CV-022', 'WF-001', -20, -1, { briefId: 'BRF-006', campaignId: 'CMP-008' }),
  content('CNT-016', 'Salon partner launch invitation (pt-BR)', 'email', 'Approved', 'Public', SH, 'STK-007', 'CV-023', 'WF-001', -16, -6, { briefId: 'BRF-006', campaignId: 'CMP-008' }),
  content('CNT-017', 'Refill pouch pre-launch email', 'email', 'Draft', 'Public', SD, 'STK-002', 'CV-024', 'WF-001', -40, -26, { briefId: 'BRF-007', campaignId: 'CMP-009' }),
  content('CNT-018', 'Glow Pure gift with purchase social (pt-BR)', 'post', 'Archived', 'Public', GP, 'STK-007', 'CV-026', 'WF-001', -70, -25, { campaignId: 'CMP-010' }),
  content('CNT-019', 'Refill pilot sign-up page', 'page', 'Discarded', 'Internal', SD, 'STK-002', 'CV-027', 'WF-001', -215, -150, { campaignId: 'CMP-012' }),
  content('CNT-020', 'Winter repair social', 'post', 'Archived', 'Public', SH, 'STK-008', 'CV-028', 'WF-001', -360, -250, { campaignId: 'CMP-013' }),
  content('CNT-021', 'Big pack value social', 'post', 'Published', 'Public', BW, 'STK-007', 'CV-029', 'WF-001', -58, -50, { campaignId: 'CMP-014' }),
  content('CNT-022', 'In-store announcement: big pack value', 'script', 'Approved', 'Internal', BW, 'STK-007', 'CV-030', 'WF-001', -20, -5, { campaignId: 'CMP-014' }),
  content('CNT-023', 'Festive stock-up social', 'post', 'Published', 'Public', SD, 'STK-010', 'CV-032', 'WF-001', -30, -5, { briefId: 'BRF-008', campaignId: 'CMP-015' }),
  content('CNT-024', 'December price-off shelf talker', 'shelf-talker', 'In Review', 'Internal', SD, 'STK-007', 'CV-033', 'WF-001', -6, -1, { briefId: 'BRF-008', campaignId: 'CMP-015' }),
  content('CNT-025', 'Scalp-care concept test invitation', 'email', 'Draft', 'Confidential', SH, 'STK-002', 'CV-034', 'WF-001', -3, -2, { campaignId: 'CMP-016' }),
  content('CNT-026', 'Hearth Tea statement on label questions', 'PR', 'Published', 'Public', HT, 'STK-004', 'CV-035', 'WF-003', -4, -4, { embargoAt: at(-4, '13:00'), embargoTimeZone: 'America/New_York' }),
  content('CNT-027', 'Sparkle Dish pump closure statement', 'PR', 'Retired', 'Public', SD, 'STK-004', 'CV-036', 'WF-003', -253, -239, { embargoAt: at(-239, '03:30'), embargoTimeZone: 'Asia/Kolkata' }),
  content('CNT-028', 'Sparkle Dish plant-based surfactants release', 'PR', 'Published', 'Public', SD, 'STK-004', 'CV-037', 'WF-003', -30, -24, { campaignId: 'CMP-015', embargoAt: at(-24, '03:30'), embargoTimeZone: 'Asia/Kolkata' }),
  content('CNT-029', 'Employee note: Hearth Tea label questions', 'page', 'Approved', 'Internal', HT, 'STK-009', 'CV-038', 'WF-003', -3, -2),
  content('CNT-030', 'Glow Pure daily cream page, Brazil', 'page', 'Published', 'Public', GP, 'STK-007', 'CV-039', 'WF-001', -160, -150),
];

/* ------------------------------------------------------------------ */
/* Content versions                                                    */
/* ------------------------------------------------------------------ */

/** Generator identity for every agent-produced version in this pack. */
const GEN = 'simulated-ai · deterministic';

function version(
  id: string,
  contentId: string,
  versionNumber: string,
  locale: string,
  body: string,
  assetIds: string[],
  created: number,
  updated: number,
  extra: Partial<Pick<ContentVersion, 'approvalId' | 'provenance' | 'regionId'>> = {},
): ContentVersion {
  return {
    id, contentId, versionNumber, locale, ...(extra.regionId ? { regionId: extra.regionId } : {}), body,
    ...(assetIds.length > 0 ? { assetIds } : {}),
    ...(extra.approvalId ? { approvalId: extra.approvalId } : {}),
    aiGenerated: Boolean(extra.provenance),
    ...(extra.provenance ? { provenance: extra.provenance } : {}),
    createdAt: at(created, '10:00'), updatedAt: at(updated, '11:00'),
  };
}

export const contentVersions: ContentVersion[] = [
  version('CV-001', 'CNT-001', 'V1', 'en-IN', 'Two bottles of Sparkle Dish 750 ml, one easy price, at Bazaar Square from 4 to 18 August. Clean plates after every dinner, without the scrubbing.', ['AST-001', 'AST-002'], -95, -88),
  version('CV-002', 'CNT-001', 'V2', 'en-IN', 'The festive table is set; the washing up can wait less. Sparkle Dish multi-buy at Bazaar Square from 1 to 24 October, while stocks last. MRP inclusive of all taxes.', ['AST-001'], -35, -2, { approvalId: 'APR-007' }),
  version('CV-003', 'CNT-002', 'V1', 'en-IN', 'Three festive recipes that leave fewer pans behind, and one bottle of Sparkle Dish that handles the rest. The multi-buy runs at Bazaar Square until 24 October.', ['AST-002'], -46, -40, {
    provenance: { source: 'ai-draft', generator: GEN, basis: 'Draft a festive recipe email for the household purchaser persona that names the multi-buy dates and retailer from PR-IN-2026-023.', personaId: 'PER-004', channelId: 'CHN-001' },
  }),
  version('CV-004', 'CNT-003', 'V1', 'en-IN', 'Meet the Glow Pure lightweight serum: dermatologist tested, fast-absorbing, in an airless pump that keeps the formula as it was made. The next step in your daily routine.', ['AST-003', 'AST-004'], -40, -9, { approvalId: 'APR-009' }),
  version('CV-005', 'CNT-003', 'V2', 'en-IN', 'Meet the Glow Pure lightweight serum, in an airless pump that keeps the formula as it was made. A light layer between cleanse and moisturise, made at our India Beauty Plant. For external use only. Results may vary. Patch test before first use.', ['AST-003', 'AST-004'], -8, -6, {
    approvalId: 'APR-010',
    provenance: {
      source: 'refinement', generator: GEN, derivedFromVersionId: 'CV-004',
      basis: 'Remove the claim rejected under POL-005 and POL-001 (CL-2026-012 is pending); add the India skin care clause LGL-007; keep the airless pump sentence.',
      preservedFragments: ['in an airless pump that keeps the formula as it was made'],
      feedback: 'Claims Counsel: "Dermatologist tested" cannot appear until the study report is in and the claim is substantiated.',
    },
  }),
  version('CV-006', 'CNT-004', 'V1', 'en-IN', 'Your routine has a new step in 2027. Be first to hear when the Glow Pure lightweight serum arrives, and how it sits with the daily cream you already use.', ['AST-003'], -14, -14, {
    provenance: { source: 'ai-draft', generator: GEN, basis: 'Draft a pre-launch email for daily skincare routine builders; no claims beyond the substantiated register.', personaId: 'PER-003', channelId: 'CHN-001' },
  }),
  version('CV-007', 'CNT-005', 'V1', 'en-US', 'Twelve boxes, one trip, the whole household covered. Hearth Tea club packs at Costwise Club.', ['AST-005', 'AST-006'], -150, -140),
  version('CV-008', 'CNT-005', 'V2', 'en-US', 'August at the club: Hearth Tea 12-packs with the club pack discount, 1 to 31 August, for members while supplies last. One trip, the whole household covered.', ['AST-005'], -70, -60),
  version('CV-009', 'CNT-006', 'V1', 'en-US', 'Autumn is tea season. Every Hearth Tea classic box says zero added sugar, and so do we: read the label, it says the same. Twelve-packs at your club now.', ['AST-009'], -20, -4),
  version('CV-010', 'CNT-007', 'V1', 'en-US', 'A mug for everyone at the table. Hearth Tea 12-packs, at the club.', ['AST-005', 'AST-006'], -30, -20),
  version('CV-011', 'CNT-008', 'V1', 'en-GB', 'Keep your colours bright for longer. Brightwash Colour Care multi-pack at Daily Fresh Grocers, 7 to 27 September.', ['AST-007', 'AST-008'], -70, -60),
  version('CV-012', 'CNT-008', 'V2', 'en-GB', 'Last week of the Brightwash Colour Care multi-pack at Daily Fresh Grocers: ends 27 September. Price-off and multi-pack offers apply at participating stores on the dates shown.', ['AST-007'], -45, -40),
  version('CV-013', 'CNT-009', 'V1', 'en-US', 'Hearth Tea Classic: zero added sugar. Just tea, the way you like it.', ['AST-005', 'AST-009'], -60, -47),
  version('CV-014', 'CNT-009', 'V1.1', 'en-US', 'Hearth Tea Classic: zero added sugar, as the label says. Just tea, the way you like it. Zero added sugar. Not a low-calorie food. See the nutrition panel for sugar content.', ['AST-009'], -35, -30, {
    approvalId: 'APR-012',
    provenance: {
      source: 'refinement', generator: GEN, derivedFromVersionId: 'CV-013',
      basis: 'Add the US nutrition clause LGL-004 verbatim and tie the claim to the label wording, per the CL-2026-013 condition.',
      preservedFragments: ['Just tea, the way you like it.'],
      feedback: 'Claims Counsel asked for the clause in full and for the claim to read exactly as approved for pack.',
    },
  }),
  version('CV-015', 'CNT-010', 'V1', 'en-US', 'Zero added sugar. Nothing else to say about it, except: it is on the label. Hearth Tea, this autumn.', ['AST-009'], -25, -4),
  version('CV-016', 'CNT-011', 'V1', 'en-US', 'You read labels; so do we. Hearth Tea Classic has zero added sugar, laboratory tested and printed on every box. Zero added sugar. Not a low-calorie food. See the nutrition panel for sugar content.', ['AST-009'], -18, -4),
  version('CV-017', 'CNT-012', 'V1', 'en-IN', 'The salon result, kept at home. Silk Hair Repair Shampoo and Conditioner, made to be used together.', ['AST-010', 'AST-011'], -125, -120),
  version('CV-018', 'CNT-012', 'V2', 'en-IN', 'Fresh from the salon? Keep it that way: Silk Hair Repair Shampoo, then Conditioner, three times a week. Real reviews from real salon-goers on our page.', ['AST-010'], -20, -14, { approvalId: 'APR-029' }),
  version('CV-019', 'CNT-013', 'V1', 'en-IN', 'Week two of your repair routine: what to expect, and why the conditioner matters as much as the shampoo. Silk Hair, 250 ml, at Bazaar Square.', ['AST-011'], -40, -21),
  version('CV-020', 'CNT-014', 'V1', 'en-US', 'Paid partnership. Buy Silk Hair Repair Shampoo 12 fl oz at Costwise Club and take home a gift, 5 to 31 October, while supplies last.', ['AST-010', 'AST-011'], -35, -26, { approvalId: 'APR-030' }),
  version('CV-021', 'CNT-015', 'V1', 'en-US', 'Silk Hair is partnering with salons in São Paulo: the routine your stylist uses, ready for home. Paid partnership, disclosed.', ['AST-019', 'AST-010'], -20, -12, { regionId: BR }),
  version('CV-022', 'CNT-015', 'V1.1', 'pt-BR', 'Parceria paga. A Silk Hair agora está nos salões parceiros de São Paulo: a rotina do seu cabeleireiro, pronta para casa. Reparação que você vê.', ['AST-019', 'AST-010'], -10, -1, {
    regionId: BR,
    provenance: { source: 'localization', generator: GEN, derivedFromVersionId: 'CV-021', basis: 'Localise into pt-BR for Brazil (POL-011), using the glossary term "reparação" and putting the partnership disclosure first (POL-008).', personaId: 'PER-008', channelId: 'CHN-002' },
  }),
  version('CV-023', 'CNT-016', 'V1', 'pt-BR', 'Convite: lançamento da Silk Hair nos salões parceiros de São Paulo. Venha conhecer a rotina de reparação com os nossos cabeleireiros parceiros.', ['AST-019', 'AST-011'], -16, -6, {
    regionId: BR, approvalId: 'APR-026',
    provenance: { source: 'localization', generator: GEN, basis: 'Write the salon partner launch invitation in pt-BR for Brazil (POL-011).', personaId: 'PER-008', channelId: 'CHN-001' },
  }),
  version('CV-024', 'CNT-017', 'V1', 'en-GB', 'The Sparkle Dish refill pouch is coming in early 2027, made to fit the bottle you already have. You asked to hear first; here is what we can tell you now.', ['AST-018'], -40, -26),
  version('CV-025', 'CNT-018', 'V1', 'pt-BR', 'Na compra do Glow Pure Creme Diário 50 g no Mercado Ipê, ganhe um brinde. De 1 a 30 de setembro, enquanto durarem os estoques.', ['AST-012', 'AST-013'], -65, -60, { regionId: BR }),
  version('CV-026', 'CNT-018', 'V1.1', 'pt-BR', 'Última semana: brinde na compra do Glow Pure Creme Diário 50 g, até 30 de setembro. Promoção válida nas lojas participantes enquanto durarem os estoques.', ['AST-012', 'AST-013'], -50, -45, { regionId: BR }),
  version('CV-027', 'CNT-019', 'V1', 'en-GB', 'Join the Sparkle Dish refill pilot this spring and help us get the pouch right before it reaches the shelf.', ['AST-018'], -215, -208),
  version('CV-028', 'CNT-020', 'V1', 'en-US', 'Winter is hard on hair. Silk Hair Repair, shampoo then conditioner, through to spring.', ['AST-011'], -360, -340),
  version('CV-029', 'CNT-021', 'V1', 'en-IN', 'Bigger pack, lower price per wash. Brightwash 1.5 L for the whole family\'s laundry.', ['AST-015', 'AST-008'], -58, -50),
  version('CV-030', 'CNT-022', 'V1', 'en-IN', 'Ask for Brightwash 1.5 L: the big pack for big families, at your nearest store. MRP inclusive of all taxes.', ['AST-015'], -20, -5, { approvalId: 'APR-033' }),
  version('CV-031', 'CNT-023', 'V1', 'en-GB', 'Stocking up for the holidays? Sparkle Dish 500 ml, 10% off at ValuePoint Discount from 5 to 25 October.', ['AST-014'], -30, -26),
  version('CV-032', 'CNT-023', 'V2', 'en-GB', 'One bottle for the whole household\'s washing up, all through the holidays. Sparkle Dish 500 ml, with plant-based surfactants.', ['AST-014'], -8, -5, {
    approvalId: 'APR-027',
    provenance: { source: 'variant', generator: GEN, derivedFromVersionId: 'CV-031', basis: 'Variant for the household purchaser persona after the price-off ended: value per bottle, no price claim.', personaId: 'PER-004', channelId: 'CHN-002' },
  }),
  version('CV-033', 'CNT-024', 'V1', 'en-GB', 'Sparkle Dish 500 ml: 10% off this December at participating stores, dates on the shelf edge.', ['AST-014'], -6, -1),
  version('CV-034', 'CNT-025', 'V1', 'en-IN', 'Help us shape a new Silk Hair shampoo for scalp care. Join a short concept test with our India team; it takes fifteen minutes.', [], -3, -2, {
    provenance: { source: 'ai-draft', generator: GEN, basis: 'Draft a concept test invitation for the scalp-care shampoo; do not use the scalp-safe claim (CL-2026-014 has no evidence yet).', personaId: 'PER-008', channelId: 'CHN-001' },
  }),
  version('CV-035', 'CNT-026', 'V1', 'en-US', 'Some customers have told us the label on Hearth Tea does not match what they find in the box. We take that seriously. We have paused the advertising that leads with the label claim while we review it, and we will share what we find.', ['AST-020'], -4, -4, { approvalId: 'APR-013' }),
  version('CV-036', 'CNT-027', 'V1', 'en-GB', 'A customer told us a Sparkle Dish pump closure leaked. We have checked the closures from that batch and are replacing any that were affected. Contact us and we will put it right.', ['AST-020'], -253, -239),
  version('CV-037', 'CNT-028', 'V1', 'en-GB', 'Sparkle Dish is made with plant-based surfactants, backed by a supplier certificate and analytical test valid to 30 June 2027. Sparkle Dish, Glow Pure, Hearth Tea, Brightwash and Silk Hair are trade marks of Meridian Consumer Group.', ['AST-014', 'AST-020'], -30, -24, { approvalId: 'APR-032' }),
  version('CV-038', 'CNT-029', 'V1', 'en-US', 'You may hear questions about the Hearth Tea label this week. Here is what we know, what we have paused, and who to send questions to. Please do not comment publicly.', ['AST-020'], -3, -2),
  version('CV-039', 'CNT-030', 'V1', 'pt-BR', 'Glow Pure Creme Diário 50 g: o passo diário da sua rotina. Uso externo. Os resultados podem variar.', ['AST-012', 'AST-013'], -160, -150, { regionId: BR }),
];
