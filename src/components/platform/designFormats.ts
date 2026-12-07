/** The channel frames a design preview can be drawn in. */
export type DesignFormat = "social" | "email" | "web" | "mobile" | "print" | "video" | "document";

export const DESIGN_FORMATS: readonly DesignFormat[] = [
  "social", "email", "web", "mobile", "print", "video", "document",
];

export const DESIGN_FORMAT_LABELS: Record<DesignFormat, string> = {
  social: "Social post",
  email: "Email",
  web: "Web page",
  mobile: "Mobile",
  print: "Print",
  video: "Video",
  document: "Document",
};
