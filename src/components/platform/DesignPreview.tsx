/**
 * How a piece of content would look in the place it is going: a social post, an
 * email, a web page, a phone screen, a printed piece, a video or a document.
 *
 * The app stores no files, so nothing here is a rendering of an upload. It is a
 * layout mock-up drawn from the record's own words (its headline, body and call
 * to action) inside the frame of its channel, with generated artwork standing
 * in for the picture. That is enough to answer what a reviewer actually asks of
 * a preview: does the headline fit, does the copy read, is the call to action
 * where the eye lands.
 *
 * The artwork is picked from the record's id, so the same record wears the same
 * artwork on every page it appears on and a list of assets does not reshuffle
 * between renders.
 */

import type { ReactNode } from "react";
import {
  FileText, Film, Globe, Heart, Image as ImageIcon, Mail, MessageCircle, Play, Printer,
  Send, Smartphone, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DESIGN_FORMAT_LABELS, type DesignFormat } from "./designFormats";

export type { DesignFormat };

const FORMAT_ICON: Record<DesignFormat, LucideIcon> = {
  social: ImageIcon,
  email: Mail,
  web: Globe,
  mobile: Smartphone,
  print: Printer,
  video: Film,
  document: FileText,
};

/* Whole class strings, so Tailwind can see each one. None uses a theme token:
   the lettering on the artwork is white, and a token that flips in dark mode
   would flip the artwork out from under it. */
const ARTWORK = [
  "from-slate-900 to-slate-600",
  "from-sky-700 to-emerald-500",
  "from-violet-700 to-sky-600",
  "from-amber-600 to-rose-600",
  "from-teal-700 to-sky-600",
  "from-emerald-700 to-teal-500",
  "from-rose-700 to-violet-600",
  "from-slate-800 to-sky-700",
] as const;

function hashOf(seed: string): number {
  let hash = 5381;
  for (let i = 0; i < seed.length; i += 1) hash = ((hash << 5) + hash + seed.charCodeAt(i)) >>> 0;
  return hash;
}

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("") || "•";

/** The generated picture: a two-colour wash with a few soft shapes over it. */
function Artwork({ seed, className, children }: { seed: string; className?: string; children?: ReactNode }) {
  const hash = hashOf(seed);
  const flipped = (hash >>> 4) % 2 === 1;
  return (
    <div
      className={cn(
        "relative overflow-hidden text-white",
        flipped ? "bg-gradient-to-tr" : "bg-gradient-to-br",
        ARTWORK[hash % ARTWORK.length],
        className,
      )}
      data-design-artwork={hash % ARTWORK.length}
    >
      <span
        className={cn("absolute h-[70%] w-[55%] rounded-full bg-white/10", flipped ? "-left-[15%] -top-[25%]" : "-right-[15%] -top-[25%]")}
        aria-hidden="true"
      />
      <span
        className={cn("absolute h-[60%] w-[45%] rounded-full bg-white/10", flipped ? "-bottom-[30%] -right-[10%]" : "-bottom-[30%] -left-[10%]")}
        aria-hidden="true"
      />
      <span
        className={cn("absolute h-[22%] w-[16%] rounded-full border border-white/30", flipped ? "left-[12%] bottom-[14%]" : "right-[12%] bottom-[14%]")}
        aria-hidden="true"
      />
      {children && <div className="relative h-full">{children}</div>}
    </div>
  );
}

function CtaPill({ children, inverted = false }: { children: ReactNode; inverted?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center truncate rounded-full px-2.5 py-1 text-[11px] font-medium",
        inverted ? "bg-white text-slate-900" : "bg-primary text-primary-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** Grey bars standing in for running text that the record does not hold. */
function TextLines({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-1.5" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={cn("block h-1.5 rounded-full bg-muted", i === count - 1 ? "w-3/5" : "w-full")} />
      ))}
    </div>
  );
}

export interface DesignPreviewProps {
  format: DesignFormat;
  /** The record's id. Picks the artwork, so one record always looks the same. */
  seed: string;
  brand?: string;
  headline?: string;
  body?: string;
  /** Call to action, e.g. "Pre-order now". */
  cta?: string;
  /** Second line of the frame's byline: a handle, a sender, a URL, a duration. */
  meta?: string;
  /** Under the frame: what the piece is ("1080 x 1080 · PNG · v3"). */
  caption?: ReactNode;
  className?: string;
}

function SocialFrame({ seed, brand = "Brand", headline, body, cta, meta }: DesignPreviewProps) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center gap-2 p-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground" aria-hidden="true">
          {initialsOf(brand)}
        </span>
        <div className="min-w-0">
          <div className="truncate text-xs font-medium">{brand}</div>
          <div className="truncate text-[11px] text-muted-foreground">{meta ?? "Sponsored"}</div>
        </div>
      </div>
      {body && <p className="line-clamp-3 px-2.5 pb-2 text-xs" dir="auto">{body}</p>}
      <Artwork seed={seed} className="aspect-square">
        <div className="flex h-full flex-col justify-end gap-2 p-3">
          {headline && <div className="line-clamp-3 text-base font-medium leading-snug" dir="auto">{headline}</div>}
          {cta && <div><CtaPill inverted>{cta}</CtaPill></div>}
        </div>
      </Artwork>
      <div className="flex items-center gap-4 px-2.5 py-2 text-muted-foreground" aria-hidden="true">
        <Heart className="h-4 w-4" />
        <MessageCircle className="h-4 w-4" />
        <Send className="h-4 w-4" />
      </div>
    </div>
  );
}

function EmailFrame({ seed, brand = "Brand", headline, body, cta, meta }: DesignPreviewProps) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="border-b bg-muted/50 px-3 py-2">
        <div className="truncate text-[11px] text-muted-foreground">From {brand}{meta ? ` · ${meta}` : ""}</div>
        <div className="truncate text-xs font-medium" dir="auto">{headline ?? "Subject line"}</div>
      </div>
      <Artwork seed={seed} className="aspect-[16/6]">
        <div className="flex h-full items-center justify-center p-3">
          <span className="truncate text-sm font-medium uppercase tracking-[0.2em]">{brand}</span>
        </div>
      </Artwork>
      <div className="space-y-2 p-3">
        {headline && <div className="line-clamp-2 text-sm font-medium" dir="auto">{headline}</div>}
        {body ? <p className="line-clamp-4 text-xs text-muted-foreground" dir="auto">{body}</p> : <TextLines />}
        {cta && <CtaPill>{cta}</CtaPill>}
      </div>
    </div>
  );
}

function WebFrame({ seed, brand = "Brand", headline, body, cta, meta }: DesignPreviewProps) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center gap-1.5 border-b bg-muted/50 px-2.5 py-1.5">
        <span className="h-2 w-2 rounded-full bg-border" aria-hidden="true" />
        <span className="h-2 w-2 rounded-full bg-border" aria-hidden="true" />
        <span className="h-2 w-2 rounded-full bg-border" aria-hidden="true" />
        <span className="ml-1 min-w-0 flex-1 truncate rounded-full bg-card px-2 py-0.5 text-[10px] text-muted-foreground">
          {meta ?? brand}
        </span>
      </div>
      <Artwork seed={seed} className="aspect-[16/8]">
        <div className="flex h-full flex-col justify-center gap-2 p-4">
          <span className="truncate text-[10px] font-medium uppercase tracking-[0.2em] text-white/80">{brand}</span>
          {headline && <div className="line-clamp-2 text-lg font-medium leading-snug" dir="auto">{headline}</div>}
          {cta && <div><CtaPill inverted>{cta}</CtaPill></div>}
        </div>
      </Artwork>
      <div className="space-y-2 p-3">
        {body ? <p className="line-clamp-3 text-xs text-muted-foreground" dir="auto">{body}</p> : <TextLines />}
        <div className="grid grid-cols-3 gap-2" aria-hidden="true">
          <span className="h-8 rounded bg-muted" />
          <span className="h-8 rounded bg-muted" />
          <span className="h-8 rounded bg-muted" />
        </div>
      </div>
    </div>
  );
}

function MobileFrame({ seed, brand = "Brand", headline, body, cta, meta }: DesignPreviewProps) {
  return (
    <div className="mx-auto w-48 overflow-hidden rounded-[1.75rem] border-4 border-foreground/80 bg-card">
      <div className="mx-auto mt-1.5 h-1 w-10 rounded-full bg-foreground/20" aria-hidden="true" />
      <Artwork seed={seed} className="m-1.5 aspect-[9/15] rounded-[1.1rem]">
        <div className="flex h-full flex-col justify-between p-3">
          <div className="flex items-center gap-1.5">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20 text-[9px] font-medium" aria-hidden="true">
              {initialsOf(brand)}
            </span>
            <span className="truncate text-[11px] font-medium">{brand}</span>
            {meta && <span className="truncate text-[10px] text-white/70">{meta}</span>}
          </div>
          <div className="space-y-1.5">
            {headline && <div className="line-clamp-3 text-sm font-medium leading-snug" dir="auto">{headline}</div>}
            {body && <p className="line-clamp-3 text-[11px] text-white/85" dir="auto">{body}</p>}
            {cta && <CtaPill inverted>{cta}</CtaPill>}
          </div>
        </div>
      </Artwork>
    </div>
  );
}

function PrintFrame({ seed, brand = "Brand", headline, body, cta, meta }: DesignPreviewProps) {
  return (
    <div className="mx-auto w-full max-w-[14rem] shadow-md">
      <Artwork seed={seed} className="aspect-[3/4]">
        <div className="flex h-full flex-col justify-between p-4">
          <span className="truncate text-[10px] font-medium uppercase tracking-[0.25em]">{brand}</span>
          <div className="space-y-1.5">
            {headline && <div className="line-clamp-4 text-xl font-medium leading-tight" dir="auto">{headline}</div>}
            {body && <p className="line-clamp-3 text-[11px] text-white/85" dir="auto">{body}</p>}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-white/30 pt-2 text-[10px]">
            <span className="truncate">{cta ?? ""}</span>
            <span className="shrink-0 text-white/70">{meta ?? ""}</span>
          </div>
        </div>
      </Artwork>
    </div>
  );
}

function VideoFrame({ seed, brand = "Brand", headline, meta }: DesignPreviewProps) {
  return (
    <Artwork seed={seed} className="aspect-video rounded-lg">
      <div className="flex h-full flex-col justify-between p-3">
        <div className="min-w-0">
          <div className="truncate text-[10px] font-medium uppercase tracking-[0.2em] text-white/80">{brand}</div>
          {headline && <div className="line-clamp-2 text-sm font-medium" dir="auto">{headline}</div>}
        </div>
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-slate-900" aria-hidden="true">
          <Play className="h-4 w-4 translate-x-px" />
        </span>
        <div className="flex items-center gap-2 text-[10px] tabular-nums">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/30" aria-hidden="true">
            <span className="block h-full w-1/3 rounded-full bg-white" />
          </span>
          <span>{meta ?? "0:30"}</span>
        </div>
      </div>
    </Artwork>
  );
}

function DocumentFrame({ brand = "Brand", headline, body, meta }: DesignPreviewProps) {
  return (
    <div className="mx-auto flex aspect-[3/4] w-full max-w-[15rem] flex-col gap-2.5 rounded-sm border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b pb-2">
        <span className="truncate text-[10px] font-medium uppercase tracking-[0.2em]">{brand}</span>
        {meta && <span className="shrink-0 text-[10px] text-muted-foreground">{meta}</span>}
      </div>
      {headline && <div className="line-clamp-3 text-sm font-medium leading-snug" dir="auto">{headline}</div>}
      {body ? (
        <p className="line-clamp-[9] text-[10px] leading-relaxed text-muted-foreground" dir="auto">{body}</p>
      ) : (
        <TextLines count={6} />
      )}
      <div className="mt-auto">
        <TextLines count={2} />
      </div>
    </div>
  );
}

const FRAMES: Record<DesignFormat, (props: DesignPreviewProps) => ReactNode> = {
  social: SocialFrame,
  email: EmailFrame,
  web: WebFrame,
  mobile: MobileFrame,
  print: PrintFrame,
  video: VideoFrame,
  document: DocumentFrame,
};

/** A full-size mock-up of the piece in its channel's frame. */
export function DesignPreview(props: DesignPreviewProps) {
  const { format, caption, className } = props;
  const Frame = FRAMES[format];
  return (
    <figure
      className={cn("mx-auto w-full max-w-sm space-y-2", className)}
      data-testid="design-preview"
      data-format={format}
      aria-label={`${DESIGN_FORMAT_LABELS[format]} preview${props.headline ? `: ${props.headline}` : ""}`}
    >
      <Frame {...props} />
      <figcaption className="text-center text-[11px] text-muted-foreground">
        {caption ?? `${DESIGN_FORMAT_LABELS[format]} layout mock-up`}
      </figcaption>
    </figure>
  );
}

/**
 * The same artwork at thumbnail size, for a grid tile or a table row.
 *
 * It carries the format's icon rather than any copy, because at this size copy
 * is unreadable and a thumbnail's job is recognition: the artwork matches the
 * full preview, so a person finds in the grid the piece they just looked at.
 */
export function DesignThumb({
  format,
  seed,
  label,
  decorative = false,
  formatLabel,
  className,
}: {
  format: DesignFormat;
  seed: string;
  /** Read out in place of the picture, e.g. the asset's name. */
  label?: string;
  /** Names the thumbnail where the format's name would mislead ("Packshot" for an image, not "Social post"). */
  formatLabel?: string;
  /**
   * Set where the record's name is printed right beside the thumbnail. The
   * thumbnail then says nothing to a screen reader, which would otherwise hear
   * the name twice on every row of a grid.
   */
  decorative?: boolean;
  className?: string;
}) {
  const Icon = FORMAT_ICON[format];
  return (
    <Artwork seed={seed} className={cn("aspect-video rounded-md", className)}>
      <div
        className="flex h-full items-center justify-center"
        data-testid="design-thumb"
        data-format={format}
        aria-hidden={decorative || undefined}
      >
        <Icon className="h-5 w-5 text-white/90" aria-hidden="true" />
        {!decorative && (
          <span className="sr-only">{label ? `${label}, ` : ""}{formatLabel ?? DESIGN_FORMAT_LABELS[format]} thumbnail</span>
        )}
      </div>
    </Artwork>
  );
}
