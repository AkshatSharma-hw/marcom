/**
 * The two lookups the briefs page's pictures share with its badges and tables. They
 * live outside the component files so a test's timeline bar and its status pill read
 * one tone, and a concept's thumbnail and its full preview read one frame.
 */

import type { DesignFormat } from "@/components/platform/designFormats";
import type { CreativeTestStatus } from "@/data/enterprise/creative";

export const TEST_TONE: Record<CreativeTestStatus, string> = { Running: "Running", "Results in": "Completed" };

const VIDEO_FILE = /\.(mp4|mov|webm|avi|m4v)$/i;
const DOCUMENT_FILE = /\.(pdf|docx?|pptx?|txt|md)$/i;

/** The frame a concept's file belongs in. An image is drawn as the post it would become. */
export function conceptFormat(fileName: string): DesignFormat {
  if (VIDEO_FILE.test(fileName)) return "video";
  if (DOCUMENT_FILE.test(fileName)) return "document";
  return "social";
}
