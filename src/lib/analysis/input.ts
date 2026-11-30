/** Validation of the (user-edited) suggestion forms; pure, shared with tests. */
import { z } from "zod";
import { SHOW_AS } from "@/lib/analysis/prompt";
import { escapeHtml } from "@/lib/mail/sandbox";

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const addresses = z
  .string()
  .transform((v) =>
    v
      .split(/[,;\s]+/)
      .map((a) => a.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.email()));

/** What the suggestion form posts; the user may have edited every field. */
export const executeInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.enum(["reply", "replyAll"]),
    text: z.string().trim().min(1),
    mode: z.enum(["send", "draft"]),
  }),
  z.object({
    kind: z.literal("forward"),
    text: z.string(),
    to: addresses.pipe(z.array(z.email()).min(1)),
    mode: z.enum(["send", "draft"]),
  }),
  z.object({
    kind: z.literal("createEvent"),
    subject: z.string().trim().min(1),
    start: z.string().regex(LOCAL_DATE_TIME),
    end: z.string().regex(LOCAL_DATE_TIME),
    showAs: z.enum(SHOW_AS),
    attendees: addresses,
    body: z.string(),
  }),
  z.object({ kind: z.literal("deleteEvent"), eventId: z.string().min(1) }),
]);
export type ExecuteInput = z.infer<typeof executeInput>;

/** Plain text → HTML for Graph's `comment` (escaped, line breaks kept). */
export function textToHtml(text: string): string {
  return escapeHtml(text).replaceAll(/\r?\n/g, "<br>");
}
