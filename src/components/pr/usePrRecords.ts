/**
 * PR-001. The media records both PR pages read and write: contacts, coverage, press
 * releases and the interaction log, through the same collection ids, so a contact's page
 * shows what the list just logged.
 */

import { toast } from "sonner";

import {
  PR_COLLECTIONS, canKeepPrRecords, contactFromDraft,
  type ContactDraft, type CoverageDraft, type InteractionDraft, type MediaInteraction, type ReleaseDraft,
} from "@/data/enterprise/prRecords";
import { getSeedDB } from "@/data/seed";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import type { Content, CoverageItem, MediaContact } from "@/data/types";
import { useHeldCollection } from "@/data/useLiveDB";
import { useRole } from "@/lib/rbac";
import { useCollection } from "@/store/DataStore";

export function usePrRecords() {
  const { role, userId, currentUser } = useRole();
  const mediaContacts = useHeldCollection<MediaContact>("mediaContacts", getSeedDB().mediaContacts);
  const coverageItems = useHeldCollection<CoverageItem>("coverageItems", getSeedDB().coverageItems);
  const contents = useHeldCollection<Content>("contents", getSeedDB().contents);
  /* Not held: an interaction carries only its contact, which the contact list already scopes. */
  const interactions = useCollection<MediaInteraction>(PR_COLLECTIONS.interactions, []);
  const canKeep = canKeepPrRecords(role);

  const addContact = (draft: ContactDraft) => {
    const id = mediaContacts.createIn(contactFromDraft(draft, DEMO_NOW_ISO), "MCT-");
    if (id) toast.success(`${id} added: ${draft.name.trim()}, ${draft.outlet.trim()}`);
  };

  const logInteraction = (draft: InteractionDraft) => {
    const contact = mediaContacts.records.find((c) => c.id === draft.mediaContactId);
    const at = `${draft.date}T12:00:00Z`;
    interactions.createIn(
      {
        mediaContactId: draft.mediaContactId,
        date: draft.date,
        note: draft.note.trim(),
        loggedByStakeholderId: userId,
        loggedByName: currentUser.name,
        createdAt: DEMO_NOW_ISO,
        updatedAt: DEMO_NOW_ISO,
      },
      "MIN-",
    );
    /* The contact's "last interaction" moves only forward. */
    if (contact && at > contact.lastInteractionAt) mediaContacts.updateIn(contact.id, { lastInteractionAt: at, updatedAt: DEMO_NOW_ISO });
    toast.success(`Interaction logged with ${contact?.name ?? draft.mediaContactId}`);
  };

  const logCoverage = (draft: CoverageDraft) => {
    const at = `${draft.publishedOn}T06:00:00Z`;
    const id = coverageItems.createIn(
      {
        headline: draft.headline.trim(),
        outlet: draft.outlet.trim(),
        ...(draft.mediaContactId ? { mediaContactId: draft.mediaContactId } : {}),
        ...(draft.campaignId ? { campaignId: draft.campaignId } : {}),
        publishedAt: at,
        sentiment: draft.sentiment || "Neutral",
        reach: Number(draft.reach),
        createdAt: DEMO_NOW_ISO,
        updatedAt: DEMO_NOW_ISO,
      },
      "COV-",
    );
    if (id) toast.success(`${id} logged: ${draft.headline.trim()}`);
  };

  const newRelease = (draft: ReleaseDraft) => {
    const id = contents.createIn(
      {
        title: draft.title.trim(),
        contentType: "PR",
        status: "Draft",
        classification: "Internal",
        brandId: draft.brandId,
        ...(draft.campaignId ? { campaignId: draft.campaignId } : {}),
        ownerStakeholderId: userId,
        workflowId: "WF-003",
        createdAt: DEMO_NOW_ISO,
        updatedAt: DEMO_NOW_ISO,
      },
      "CNT-",
    );
    if (id) toast.success(`${id} created as a Draft: ${draft.title.trim()}`);
  };

  return { canKeep, mediaContacts, coverageItems, contents, interactions, addContact, logInteraction, logCoverage, newRelease };
}
