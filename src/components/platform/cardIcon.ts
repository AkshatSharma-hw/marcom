/**
 * Which icon a card wears, decided in one place from what the card is about.
 *
 * Every CRM card opens with a mark. MarCom has several hundred cards, and an
 * icon picked card by card would drift: "Budget" a wallet here and a coin
 * there. So the header reads the card's own title and takes the icon for its
 * subject from this list, and the same subject wears the same icon on every
 * page. A card can still pass its own icon where the title does not say enough.
 *
 * Order matters: the first rule that matches wins, so the narrower subjects
 * come before the broad ones ("approval route" is a route, not an approval).
 */

import type { ReactNode } from "react";
import {
  Activity,
  BarChart3,
  BookMarked,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  FileText,
  Filter,
  FlaskConical,
  Gauge,
  GitBranch,
  Globe,
  History,
  Image,
  Info,
  Languages,
  Layers,
  Link2,
  List,
  ListChecks,
  Megaphone,
  MessageSquare,
  PieChart,
  Plug,
  Route,
  Scale,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Target,
  TrendingUp,
  TriangleAlert,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const RULES: readonly (readonly [RegExp, LucideIcon])[] = [
  // The shape of the chart or list, where the title names it
  [/\b(trend|over time|weekly|monthly|daily|by week|by month|history of|forecast|trajectory|velocity)\b/i, TrendingUp],
  [/\b(mix|share|split|distribution|breakdown|composition|allocation)\b/i, PieChart],
  [/\b(funnel|pipeline|stages?|drop-?off)\b/i, Filter],
  [/\b(route|workflow|steps?|flow|journey|path|lifecycle|handoff)\b/i, Route],
  [/\b(timeline|schedule|calendar|upcoming|window|dates?|deadline|renewals?)\b/i, CalendarDays],
  // What needs attention
  [/\b(risk|blocked|blockers?|breach(ed|es)?|incidents?|alerts?|overdue|anomal(y|ies)|exceptions?|failures?|failed|errors?|warnings?|conflicts?|gaps?|expir(y|ing|ed))\b/i, TriangleAlert],
  [/\b(approvals?|sign-?off|decisions?|review queue|awaiting|pending)\b/i, CheckSquare],
  [/\b(tasks?|checklist|to do|actions?|work in hand|queue|requests?)\b/i, ListChecks],
  // Money
  [/\b(budget|spend|cost|invoice|money|revenue|value|price|pricing|margin|roi|reserve|finance|commercial)\b/i, Wallet],
  // Measurement
  [/\b(target|goal|objective|okr|attainment)\b/i, Target],
  [/\b(kpis?|metrics?|scores?|scorecard|performance|results?|health|quality|rating|benchmark)\b/i, Gauge],
  [/\b(test|experiment|variant|hypothes[ie]s|sample|lift)\b/i, FlaskConical],
  [/\b(comparison|compare|versus|vs\.?|ranking|ranked|top \d+|by )\b/i, BarChart3],
  // The subjects the module is made of
  [/\b(campaigns?|launch(es)?|promotions?)\b/i, Megaphone],
  [/\b(audiences?|segments?|personas?|customers?|profiles?|people|team|members?|roster|owners?|contacts?|stakeholders?|roles?|accounts?)\b/i, Users],
  [/\b(assets?|creatives?|designs?|images?|artwork|previews?)\b/i, Image],
  [/\b(content|briefs?|copy|articles?|pages?|documents?|entries|templates?)\b/i, FileText],
  [/\b(channels?|social|posts?|reach|impressions?)\b/i, Share2],
  [/\b(messages?|communications?|comments?|notes?|mentions?|conversation|feedback|statement)\b/i, MessageSquare],
  [/\b(sources?|connectors?|integrations?|feeds?|sync|delivery|destinations?|endpoints?)\b/i, Plug],
  [/\b(rules?|polic(y|ies)|guard-?rails?|consent|compliance|privacy|access|permissions?|rights|claims?)\b/i, ShieldCheck],
  [/\b(governance|legal|terms|contract)\b/i, Scale],
  [/\b(brands?|rulebook|glossary|dictionary|definitions?|library)\b/i, BookMarked],
  [/\b(versions?|changes?|diff|branches?|variants)\b/i, GitBranch],
  [/\b(audit|log|activity|events?|feed|recent|latest)\b/i, History],
  [/\b(languages?|locales?|translations?|localis|localiz)/i, Languages],
  [/\b(regions?|markets?|countries|geograph|location)/i, Globe],
  [/\b(orders?|products?|commerce|basket|catalog(ue)?)\b/i, ShoppingCart],
  [/\b(links?|related|relationships?|lineage|dependenc|graph)/i, Link2],
  [/\b(plan|planning|capacity|resources?|workload|load)\b/i, ClipboardList],
  [/\b(layers?|structure|hierarchy|levels?|tiers?|portfolio|architecture)\b/i, Layers],
  [/\b(settings?|configuration|setup|preferences?|defaults?)\b/i, Settings],
  [/\b(signals?|monitor(ing)?|status|live|running|usage)\b/i, Activity],
  [/\b(summary|overview|details?|about|facts?|context|basis)\b/i, Info],
];

/** A list or table card with nothing more specific to say about itself. */
const FALLBACK: LucideIcon = List;

/** The icon for a card titled `title`. A title that is not plain text takes the fallback. */
export function cardIconFor(title: ReactNode): LucideIcon {
  if (typeof title !== "string") return FALLBACK;
  for (const [pattern, icon] of RULES) {
    if (pattern.test(title)) return icon;
  }
  return FALLBACK;
}

/** The fallback for a chart card, whose contents are a chart whatever the title says. */
export const CHART_FALLBACK_ICON: LucideIcon = BarChart3;
