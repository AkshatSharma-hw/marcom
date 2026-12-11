/** FR-7.4.03 and FR-7.4.04. One comment or message: assign, reply, escalate. */

import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { Field, PickList } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  ROUTED_TEAM, activeIncidentFor, buildEscalationDelivery, escalationWatchNotices, fmtMinutes,
  responseTimer,
} from "@/data/enterprise/listening";
import {
  COMMUNITY_MANAGER_ROLES, ESCALATION_QUEUE_TARGET_SECONDS, brandHolders, buildInboxEscalation,
  canEscalate, canRespond, channelOf, escalationLink, escalationOf, escalationPatch, escalationProblem, escalationStatusLine,
  inboxEscalationNotice, inboxEscalationOwnerFor, inboxState, inboxTimer, replyPatch, replyProblem, replyTemplatesFor, secondsToQueue,
  type InboxItem,
} from "@/data/enterprise/social";
import { routablePeople } from "@/data/enterprise/access";
import { getSeedDB } from "@/data/seed";
import { fmtStamp } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { nextId } from "@/store/DataStore";
import { InboxStateBadge, SentimentTag, TimerText } from "./shared";
import type { SocialEnv } from "./useSocialEnv";

const UNASSIGNED = "unassigned";
const NO_TEMPLATE = "none";

function EscalationStatus({ env, item }: { env: SocialEnv; item: InboxItem }) {
  const escalation = escalationOf(item, env.escalations.records);
  const seconds = secondsToQueue(item, env.escalations.records);
  return (
    <div className="space-y-1 rounded-md border p-3 text-sm" data-testid="escalation-status">
      {escalation ? (
        <>
          {/* WF-009: the escalator sees who has it and by when, on the record itself. */}
          <p className="font-medium" data-testid="escalation-status-line">{escalationStatusLine(escalation, env.personName(escalation.ownerStakeholderId))}</p>
          <p className="text-xs text-muted-foreground">
            {escalation.id} reached the communications queue {seconds} seconds after escalation, against a {ESCALATION_QUEUE_TARGET_SECONDS} second limit.
          </p>
          <p className="text-xs">{responseTimer(escalation).label}</p>
        </>
      ) : (
        <>
          <p className="font-medium">With {ROUTED_TEAM.toLowerCase()}</p>
          <p className="text-xs text-destructive">The queue record is missing.</p>
        </>
      )}
      <p className="text-xs">Note: {item.escalationNote}</p>
      {canReachPath(env.role, "/listening") ? (
        <Link to={escalationLink(item.escalationId)} className="text-xs text-info underline">Open {item.escalationId} in the communications queue</Link>
      ) : (
        <p className="text-xs text-muted-foreground">The communications queue sits in Social listening, which this role does not open.</p>
      )}
    </div>
  );
}

export function InboxItemDialog({ env, item, onClose }: { env: SocialEnv; item: InboxItem; onClose: () => void }) {
  const [reply, setReply] = useState("");
  const [replyError, setReplyError] = useState("");
  const [templateId, setTemplateId] = useState(NO_TEMPLATE);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");

  const channel = channelOf(item.channelId);
  const mayRespond = canRespond(env.actor, item.brandId, item.accountId);
  const mayEscalate = canEscalate(env.actor, item.brandId);
  const managers = brandHolders(env.db.stakeholders, item.brandId, COMMUNITY_MANAGER_ROLES);
  const timer = inboxTimer(item);
  /* SOC-011: the brand's own reply templates, for everyone who may reply on it. */
  const templates = mayRespond ? replyTemplatesFor(item.brandId) : [];

  const sendReply = () => {
    const problem = replyProblem(reply, item.brandId, env.rules.records);
    setReplyError(problem ?? "");
    if (problem) return;
    env.inbox.updateIn(item.id, replyPatch(item, reply, env.actor.id));
    setReply("");
    setTemplateId(NO_TEMPLATE);
    toast.success("Reply recorded");
  };

  /* Written to M3.4's collections, exactly as a flagged listening post is. */
  const escalate = () => {
    const problem = escalationProblem(item, note);
    setNoteError(problem ?? "");
    if (problem) return;
    const record = buildInboxEscalation({
      id: nextId(env.escalations.records, "LES-"),
      item,
      note,
      raisedBy: env.me?.name ?? env.role,
      raisedById: env.actor.id,
      brandName: env.brandName(item.brandId),
      /* WF-009 step 5: the PR Lead of the item's market, else the Corporate Communications Lead.
         Routed over everyone and every region, not the part of the directory this person sees. */
      ownerStakeholderId: inboxEscalationOwnerFor(routablePeople(), item.brandId, item.regionId, getSeedDB().regions),
      crisisIncidentId: activeIncidentFor(env.db.crisisIncidents, item.brandId)?.id,
    });
    /* The queue takes the next id over every record, seen or not, so the item keeps the id it
       was given: the one picked over the visible rows may belong to a record this person cannot see. */
    const id = env.escalations.createIn(record);
    if (!id) return;
    const queued = { ...record, id };
    env.deliveries.createIn(buildEscalationDelivery(nextId(env.deliveries.records, "LAD-"), queued));
    env.notifications.createIn(inboxEscalationNotice(queued, item, env.me?.name ?? env.role, env.brandName(item.brandId)));
    /* LIST-003: under an active incident the crisis watcher is told as well. */
    escalationWatchNotices(queued, routablePeople(), env.actor.id).forEach((n) => env.notifications.createIn(n));
    env.inbox.updateIn(item.id, escalationPatch(queued, note));
    setNote("");
    toast.success(`Escalated to ${ROUTED_TEAM.toLowerCase()}`);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{item.handle}</DialogTitle>
          <DialogDescription>
            {item.kind === "comment" ? "Comment" : "Message"} on {channel.label.toLowerCase()}, {env.brandName(item.brandId)}, {fmtStamp(item.receivedAt)} UTC
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <p className="rounded-md bg-muted/40 p-2.5" dir="auto">{item.text}</p>
          <div className="flex flex-wrap items-center gap-2">
            <SentimentTag sentiment={item.sentiment} />
            <InboxStateBadge state={inboxState(item)} />
            <TimerText timer={timer} className="text-sm" />
            <span className="text-xs text-muted-foreground">Target {fmtMinutes(item.targetMinutes)}</span>
            {item.clockOffsetMinutes > 0 && <span className="text-xs text-muted-foreground">Timer moved on {fmtMinutes(item.clockOffsetMinutes)}</span>}
          </div>

          {mayRespond ? (
            <PickList
              id="inbox-assignee"
              label="Assigned to"
              value={item.assignedTo || UNASSIGNED}
              onChange={(value) => env.inbox.updateIn(item.id, { assignedTo: value === UNASSIGNED ? "" : value })}
              options={[
                { value: UNASSIGNED, label: "Nobody yet" },
                ...managers.map((m) => ({ value: m.id, label: m.name })),
              ]}
              hint="An assigned item leaves everyone else's default view."
            />
          ) : (
            <p className="text-xs">Assigned to: {item.assignedTo ? env.personName(item.assignedTo) : "Nobody yet"}</p>
          )}

          {item.repliedAt ? (
            <div className="rounded-md border p-3" data-testid="inbox-reply">
              <p className="text-xs text-muted-foreground">
                Replied {fmtStamp(item.repliedAt)} UTC{item.repliedBy ? ` by ${env.personName(item.repliedBy)}` : ""}. Simulated.
              </p>
              <p className="mt-1">{item.replyText}</p>
            </div>
          ) : mayRespond ? (
            <div className="space-y-2">
              {templates.length > 0 && (
                <PickList
                  id="inbox-reply-template"
                  label="Reply template"
                  value={templateId}
                  onChange={(value) => {
                    setTemplateId(value);
                    const template = templates.find((t) => t.id === value);
                    if (template) { setReply(template.text); setReplyError(""); }
                  }}
                  options={[
                    { value: NO_TEMPLATE, label: "None" },
                    ...templates.map((t) => ({ value: t.id, label: t.label })),
                  ]}
                  hint={`${env.brandName(item.brandId)} templates. Edit the text before you send it.`}
                />
              )}
              <Field id="inbox-reply" label="Reply" error={replyError} hint="Simulated: the reply is recorded here and sent nowhere.">
                <Textarea id="inbox-reply" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
              </Field>
              <Button size="sm" onClick={sendReply}>Send reply</Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">The Brand Manager or PR Manager on this brand replies here.</p>
          )}

          {item.escalationId ? (
            <EscalationStatus env={env} item={item} />
          ) : mayEscalate ? (
            <div className="space-y-2 border-t pt-3">
              <Field id="inbox-note" label="Note for corporate communications" error={noteError}>
                <Textarea id="inbox-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <Button size="sm" variant="outline" onClick={escalate}>Escalate to corporate communications</Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
