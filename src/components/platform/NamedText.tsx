/**
 * XC-012. Running text with names first: a record id in it ("(CS-2026-0412)", "(CH-001,
 * Retail media)") is drawn as small secondary text, and a bare id the reader holds a record
 * for is replaced by that record's name with the id after it. Use it for narratives and
 * descriptions written in the seed (incident summaries, idea descriptions).
 */

import { Fragment } from "react";

import { namesFirst, ID_TOKEN } from "@/lib/labels";
import type { LabelSource } from "@/lib/labels";

export function NamedText({ text, db }: { text: string; db?: LabelSource }) {
  const said = namesFirst(text, db);
  const parts = said.split(ID_TOKEN);
  return (
    <>
      {parts.map((part, i) =>
        /* split with a capture group: odd entries are the ids. */
        i % 2 === 1 ? (
          <span key={i} className="font-mono text-[10px] text-muted-foreground" data-secondary-id>
            {part}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
