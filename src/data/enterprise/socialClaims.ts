/**
 * SOC-004. The composer's "Claim check": post copy is matched to the claim library, not
 * only to the prohibited-wording rules.
 *
 *   - Copy that repeats a library claim passes only when that claim is approved, in date,
 *     the post's brand's own (or corporate) and valid in the post's market. A claim under
 *     review for an incident reads as paused: "'Zero added sugar' is paused (CRI-002)."
 *   - Copy that makes a claim of a kind that always needs proof (clinical, "number one",
 *     medical, data security) passes only when an approved claim of the brand covers the
 *     same words.
 *
 * The approver reads the same check on the post panel, so nothing passes on trust.
 */

import { TODAY } from '@/data/selectors/campaignSelectors';
import { isSelectableClaim, type Claim } from './brandMarket';

type LibraryClaim = Pick<Claim, 'id' | 'wording' | 'brandId' | 'status' | 'expiresOn' | 'markets'> & Partial<Pick<Claim, 'reviewIncidentId'>>;

/** Claims a consumer brand may only make with proof on file. The label is what the copy says. */
const PROOF_NEEDED: readonly { pattern: RegExp; kind: string }[] = [
  { pattern: /\bclinically[\s-]+(?:proven|tested|shown)\b/i, kind: 'a clinical claim' },
  { pattern: /\b(?:number[\s-]+one|no\.?\s?1|#1)\b/i, kind: 'a "number one" claim' },
  { pattern: /\b(?:cures?|cured|heals?)\b/i, kind: 'a medical claim' },
  { pattern: /\bencrypt(?:s|ed|ion)?\b/i, kind: 'a data-security claim' },
];

const normalise = (text: string): string => text.toLowerCase().replace(/[\s-]+/g, ' ').replace(/[^\p{L}\p{N} %]/gu, '').trim();

/** Whether the copy repeats this claim's words. */
const repeats = (copy: string, claim: Pick<Claim, 'wording'>): boolean => {
  const words = normalise(claim.wording);
  return words.length > 0 && ` ${normalise(copy)} `.includes(` ${words} `);
};

function libraryProblem(claim: LibraryClaim, brandId: string, regionId: string, today: string): string | null {
  const said = `'${claim.wording}'`;
  if (claim.status === 'Under review' && claim.reviewIncidentId) {
    return `${said} is paused (${claim.reviewIncidentId}). Remove it or attach an approved claim.`;
  }
  if (!isSelectableClaim(claim, today)) {
    const state = claim.status === 'Approved' ? 'expired' : claim.status.toLowerCase();
    return `${said} is ${state} in the claim library (${claim.id}). Remove it or attach an approved claim.`;
  }
  if (claim.brandId && claim.brandId !== brandId) return `${said} is another brand's claim (${claim.id}). Remove it.`;
  if (regionId && !claim.markets.includes(regionId)) return `${said} (${claim.id}) is not approved for this market. Remove it.`;
  return null;
}

/**
 * R51. The library claims the copy repeats that it may not make here: pending, under review,
 * withdrawn or expired, another brand's, or not valid in the market. The DXP publish check
 * and the composer both read this, so a page cannot say what a post may not.
 */
export function libraryClaimProblems(
  copy: string,
  brandId: string,
  regionId: string,
  claims: readonly LibraryClaim[],
  today: string = TODAY,
): { claimId: string; wording: string; problem: string }[] {
  if (!copy.trim()) return [];
  return claims.filter((c) => repeats(copy, c)).flatMap((claim) => {
    const problem = libraryProblem(claim, brandId, regionId, today);
    return problem ? [{ claimId: claim.id, wording: claim.wording, problem }] : [];
  });
}

/**
 * Every claim problem in the copy, each with its reason. Empty means the check is clear.
 * `claims` is the whole library: a claim of another brand still has to be caught.
 */
export function claimProblems(
  copy: string,
  brandId: string,
  regionId: string,
  claims: readonly LibraryClaim[],
  today: string = TODAY,
): string[] {
  if (!copy.trim()) return [];
  const problems: string[] = libraryClaimProblems(copy, brandId, regionId, claims, today).map((p) => p.problem);
  /* What an approved claim of this brand, valid here, says in so many words. */
  const covering = claims.filter((c) =>
    isSelectableClaim(c, today) && (c.brandId === '' || c.brandId === brandId) && (!regionId || c.markets.includes(regionId)));
  const approvedOwn = covering.filter((c) => c.brandId === brandId);
  const offer = approvedOwn.length > 0 ? ` or attach approved claim ${approvedOwn[0].id} '${approvedOwn[0].wording}'` : '';
  for (const { pattern, kind } of PROOF_NEEDED) {
    const match = copy.match(pattern);
    if (!match) continue;
    if (covering.some((c) => pattern.test(c.wording) && repeats(copy, c))) continue;
    problems.push(`'${match[0]}' is ${kind} with no approved claim behind it. Remove it${offer}.`);
  }
  return problems;
}
