import { useCallback, useState } from "react";

import { useSavedViews } from "@/hooks/useSavedViews";

export interface ListView {
  search: string;
  status: string;
  /** Learned-from filter. Only the reviews list has one. */
  source: string;
  /** Tag refs. Only the reviews list has them. */
  tags: string[];
  sortKey: string;
  descending: boolean;
  hidden: string[];
}

const BLANK_VIEW: ListView = { search: "", status: "", source: "", tags: [], sortKey: "", descending: false, hidden: [] };

/** One list's filters, sort and columns, with its saved views. */
export function useListView(id: string, hidden: string[] = []) {
  const [view, setView] = useState<ListView>({ ...BLANK_VIEW, hidden });
  const change = useCallback((patch: Partial<ListView>) => setView((v) => ({ ...v, ...patch })), []);
  const apply = useCallback((saved: ListView) => setView({ ...BLANK_VIEW, ...saved }), []);
  const saved = useSavedViews<ListView>(`learning.${id}`, apply);
  return { id, view, change, ...saved };
}

export type ListState = ReturnType<typeof useListView>;
