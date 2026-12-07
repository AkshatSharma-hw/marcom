/** FR-4.1.01. The brands as an SVG map. Every node is a keyboard stop that opens its card. */

import type { KeyboardEvent } from "react";

import {
  NODE_HEIGHT, NODE_WIDTH, linkSentence,
  type ArchitectureMapView, type CorporateNode, type LinkKind, type MapNode,
} from "@/data/enterprise/architecture";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

const MAX_NAME = 24;
const ENDORSEMENT_OFFSET = 26;
const ARC_DEPTH = 34;
const BADGE_WIDTH = 56;

const clip = (text: string): string => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1)}…` : text);

/* Two lines can join the same pair, so an endorsement runs beside the sub-brand line. */
type Box = Pick<MapNode, "x" | "y">;

function linkPath(from: Box, to: Box, kind: LinkKind): string {
  const shift = kind === "endorsement" ? ENDORSEMENT_OFFSET : 0;
  const startX = from.x + NODE_WIDTH / 2 + shift;
  const endX = to.x + NODE_WIDTH / 2 + shift;
  if (from.y === to.y) {
    const y = from.y + NODE_HEIGHT;
    return `M ${startX} ${y} Q ${(startX + endX) / 2} ${y + ARC_DEPTH} ${endX} ${y}`;
  }
  const down = from.y < to.y;
  const startY = down ? from.y + NODE_HEIGHT : from.y;
  const endY = down ? to.y : to.y + NODE_HEIGHT;
  const middle = (startY + endY) / 2;
  return `M ${startX} ${startY} C ${startX} ${middle} ${endX} ${middle} ${endX} ${endY}`;
}

function Node({ node, onOpen }: { node: MapNode; onOpen: (brandId: string) => void }) {
  const open = () => onOpen(node.brandId);
  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    open();
  };
  const facts = [node.roleLabel, node.businessModel, node.status, node.orphan && `Orphan: ${node.orphan}`];
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Open the brand card for ${node.name}. ${facts.filter(Boolean).join(", ")}.`}
      data-testid="arch-node"
      data-brand-id={node.brandId}
      data-orphan={node.orphan ?? undefined}
      className="group cursor-pointer outline-none"
      onClick={open}
      onKeyDown={onKeyDown}
    >
      <title>{node.name}</title>
      <rect
        x={node.x}
        y={node.y}
        width={NODE_WIDTH}
        height={NODE_HEIGHT}
        rx={8}
        strokeWidth={1.5}
        className={cn(
          "fill-card transition-colors group-hover:stroke-primary group-focus-visible:stroke-ring group-focus-visible:[stroke-width:3]",
          node.orphan ? "stroke-warning" : "stroke-border",
          node.status === "Retired" && "[stroke-dasharray:4_4]",
        )}
      />
      <text x={node.x + 12} y={node.y + 26} className="fill-foreground text-[13px] font-medium">{clip(node.name)}</text>
      <text x={node.x + 12} y={node.y + 46} className="fill-muted-foreground text-[11px]">{node.roleLabel}</text>
      <text x={node.x + 12} y={node.y + 64} className="fill-muted-foreground text-[11px]">{node.businessModel} · {node.status}</text>
      {node.orphan && (
        <g data-testid="orphan-badge">
          <rect x={node.x + NODE_WIDTH - BADGE_WIDTH - 8} y={node.y - 10} width={BADGE_WIDTH} height={20} rx={10} className="fill-card" />
          <rect x={node.x + NODE_WIDTH - BADGE_WIDTH - 8} y={node.y - 10} width={BADGE_WIDTH} height={20} rx={10} className="fill-warning/10 stroke-warning/40" />
          <text x={node.x + NODE_WIDTH - BADGE_WIDTH / 2 - 8} y={node.y + 4} textAnchor="middle" className="fill-warning text-[11px] font-medium">Orphan</text>
        </g>
      )}
    </g>
  );
}

/** ARCH-002. The corporate brand: it endorses, and has no card to open. */
function Corporate({ node }: { node: CorporateNode }) {
  return (
    <g data-testid="arch-corporate" aria-label={`${node.name}, corporate brand. Endorses ${plural(node.endorses, "brand")}.`} role="img">
      <title>{node.name}</title>
      <rect x={node.x} y={node.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx={8} strokeWidth={1.5} className="fill-muted stroke-border" />
      <text x={node.x + 12} y={node.y + 26} className="fill-foreground text-[13px] font-medium">{clip(node.name)}</text>
      <text x={node.x + 12} y={node.y + 46} className="fill-muted-foreground text-[11px]">Corporate brand</text>
      <text x={node.x + 12} y={node.y + 64} className="fill-muted-foreground text-[11px]">Endorses {plural(node.endorses, "brand")}</text>
    </g>
  );
}

export function ArchitectureMap(props: {
  view: ArchitectureMapView;
  onOpen: (brandId: string) => void;
  name: (id: string) => string;
}) {
  const { view, onOpen, name } = props;
  const nodeOf = new Map<string, Box>(view.nodes.map((n) => [n.brandId, n]));
  if (view.corporate) nodeOf.set(view.corporate.id, view.corporate);
  return (
    <div className="overflow-x-auto rounded-md border bg-background p-2">
      <svg
        role="group"
        aria-label="Brand architecture map"
        viewBox={`0 0 ${view.width} ${view.height}`}
        style={{ width: view.width, maxWidth: "100%", minWidth: Math.min(view.width, 640) }}
        className="mx-auto block h-auto"
      >
        <defs>
          <marker id="arch-arrow" viewBox="0 0 8 8" refX={7} refY={4} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
            <path d="M 0 0 L 8 4 L 0 8 z" className="fill-primary" />
          </marker>
        </defs>
        {view.links.map((link) => {
          const [from, to] = [nodeOf.get(link.from), nodeOf.get(link.to)];
          if (!from || !to) return null;
          const endorsed = link.kind === "endorsement";
          return (
            <path
              key={link.id}
              data-testid="arch-link"
              data-kind={link.kind}
              d={linkPath(from, to, link.kind)}
              fill="none"
              strokeWidth={1.5}
              markerEnd={endorsed ? "url(#arch-arrow)" : undefined}
              className={endorsed ? "stroke-primary [stroke-dasharray:6_4]" : "stroke-muted-foreground"}
            >
              <title>{linkSentence(link, name)}</title>
            </path>
          );
        })}
        {view.corporate && <Corporate node={view.corporate} />}
        {view.nodes.map((node) => <Node key={node.brandId} node={node} onOpen={onOpen} />)}
      </svg>
    </div>
  );
}

/** The key to the two line styles, drawn with the same strokes as the map. */
export function MapLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <svg width="28" height="6" aria-hidden="true"><line x1="0" y1="3" x2="28" y2="3" strokeWidth={1.5} className="stroke-muted-foreground" /></svg>
        Sub-brand link, from the brand's parent
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="28" height="6" aria-hidden="true"><line x1="0" y1="3" x2="28" y2="3" strokeWidth={1.5} className="stroke-primary [stroke-dasharray:6_4]" /></svg>
        Endorsement link, from the card's endorsement rule
      </span>
    </div>
  );
}
