/** The status word each connector state borrows its colour from. The pills, the filter cards and the timeline all read these. */

import type { BatchStatus, CodeState, ResultStatus, RetailSourceStatus, SetupStatus } from "@/data/enterprise/connectors";

export const SETUP_TONE: Record<SetupStatus, string> = { Draft: "Draft", Live: "Live", Paused: "Paused" };

export const CODE_TONE: Record<CodeState, string> = { Scheduled: "Scheduled", Live: "Live", Ended: "Archived", Paused: "Paused" };

/* Rejections wait on a person to correct them, so they are amber. A refused file is red. */
export const BATCH_TONE: Record<BatchStatus, string> = { Imported: "Completed", "Imported with rejections": "At risk", Rejected: "Rejected" };

export const RESULT_TONE: Record<ResultStatus, string> = { Accepted: "Completed", Rejected: "Rejected" };

/* An export waits on a person to upload it, so it is amber. */
export const SOURCE_TONE: Record<RetailSourceStatus, string> = { Connected: "On track", Failed: "Failed", "Awaiting export": "At risk" };
