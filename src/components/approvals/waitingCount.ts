/** APPR-005. Where each "n waiting" chip on the Approvals page reports its count. */

import { createContext } from "react";

export type WaitingReport = (key: string, count: number) => void;

export const WaitingCountContext = createContext<WaitingReport | null>(null);
