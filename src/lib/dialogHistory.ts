/**
 * SHELL-008. Browser Back with a dialog open closes the dialog and keeps the reader on the page.
 *
 * Each open dialog takes one history entry for the same URL (keeping the router's own state,
 * so the router sees no navigation). Back leaves that entry, and only the topmost open dialog
 * answers, so a nested dialog closes before its parent.
 *
 * A dialog closed any other way does not step the history back itself: a step back is
 * asynchronous, and a dialog opened right after (a confirm after an action) would take that
 * late step for its own Back and close. Instead its entry is marked spent. The next dialog
 * reuses a spent entry rather than adding one, and Back steps over a spent entry on its own.
 *
 * A dialog that holds typed input does not close at once: it asks first (`onBackDirty`), and
 * takes its entry back so a second Back asks again rather than leaving the page.
 */

import { useEffect, useRef } from "react";

const KEY = "marcommDialog";
/** The token of a spent entry: a dialog that closed by its own controls. */
const SPENT = 0;

/** Open dialogs, oldest first; the last one answers Back. */
const stack: number[] = [];
let nextToken = 1;
let listening = false;
/** Each open dialog's answer to Back: true when it closed, false when it asked first. */
const handlers = new Map<number, () => boolean>();

function stateOf(): Record<string, unknown> {
  return (window.history.state as Record<string, unknown> | null) ?? {};
}

function currentToken(): number | undefined {
  if (typeof window === "undefined") return undefined;
  const token = stateOf()[KEY];
  return typeof token === "number" ? token : undefined;
}

/** The entry this module last saw as current, to tell which entry a Back left. */
let lastSeen: number | undefined;

/** Spent, or the entry of a dialog that is no longer open. */
const isDead = (token: number | undefined): boolean => token !== undefined && (token === SPENT || !stack.includes(token));

function takeEntry(token: number) {
  const state = { ...stateOf(), [KEY]: token };
  /* A spent entry is reused, so opening and closing dialogs does not pile up entries. */
  if (currentToken() === SPENT) window.history.replaceState(state, "");
  else window.history.pushState(state, "");
  lastSeen = token;
}

function onPopState() {
  const left = lastSeen;
  const landed = currentToken();
  lastSeen = landed;
  const top = stack[stack.length - 1];
  /* Back left the top dialog's entry: that dialog answers. */
  if (top !== undefined && landed !== top) {
    if (handlers.get(top)?.() === false) return;
    if (!isDead(landed)) return;
  }
  /* One press is one visible step: Back that landed on a spent entry, or only left one to land
     on the top dialog's own entry, steps again. */
  if (isDead(landed) || (isDead(left) && top !== undefined && landed === top)) window.history.back();
}

function listen() {
  if (listening || typeof window === "undefined") return;
  window.addEventListener("popstate", onPopState);
  listening = true;
}

export interface BackCloses {
  /** True while the dialog is open. */
  open: boolean;
  /** Close the dialog (Back with nothing typed, or "Discard"). */
  close: () => void;
  /** Back with typed input: ask before closing. When absent, Back closes at once. */
  isDirty?: () => boolean;
  onBackDirty?: () => void;
}

/** Wire one dialog to the browser's Back button. */
export function useBackCloses({ open, close, isDirty, onBackDirty }: BackCloses): void {
  const latest = useRef({ close, isDirty, onBackDirty });
  latest.current = { close, isDirty, onBackDirty };

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    listen();
    const token = nextToken++;
    stack.push(token);
    takeEntry(token);
    let closedByBack = false;
    handlers.set(token, () => {
      const { close: doClose, isDirty: dirty, onBackDirty: ask } = latest.current;
      if (dirty?.() && ask) {
        /* Stay: take the entry back so the next Back asks again instead of leaving the page. */
        takeEntry(token);
        ask();
        return false;
      }
      closedByBack = true;
      doClose();
      return true;
    });
    return () => {
      handlers.delete(token);
      const at = stack.lastIndexOf(token);
      if (at >= 0) stack.splice(at, 1);
      /* Closed by its own controls: its entry, if still the current one, is spent. */
      if (!closedByBack && currentToken() === token) {
        window.history.replaceState({ ...stateOf(), [KEY]: SPENT }, "");
        lastSeen = SPENT;
      }
    };
  }, [open]);
}

/** For tests: how many dialogs currently answer Back. */
export function openDialogDepth(): number {
  return stack.length;
}
