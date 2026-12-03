# 0009. Duplicates and claims

3 December 2026. Asked for by the maintainer.

A paper may get a second entry when someone does not know about the first, or when they cannot edit it. The Registry never refuses a second entry. It warns the person, tells the reviewers, and points to a better way: edit your own entry, claim one that is yours, or ask an admin to give it to you.

## Duplicates

- Two entries are for the same paper when they share a normalised DOI, PMID or PMCID. The indexes are not unique.
- Before sending, a person sees the other entries for the paper that they may see: released ones and their own. Other people's drafts are never shown to them.
- When the paper already has an entry, the send area shows a caution with links to it, a tick box "I am an author of this paper", and a note that a second entry may be declined unless an author sends it. Sending is still allowed.
- On sending, the submitted revision stores `possibleDuplicateOf`, the ids of released entries and other entries waiting for review for the same paper, whoever sent them, and `submitterIsAuthor`. The list is for reviewers and is never shown to the sender.
- The queue and the review page show the stored mark, the answer to the tick box and links to the other entries that the reviewer may see. The duplicate filter of the queue matches the stored mark or a shared identifier.
- A reviewer who declines a second entry writes the reason in the decline message, as for any other decline. The review page offers a ready sentence.

## Claims

- Each duplicate shown to a person carries what they can do with it: edit it when it is theirs, claim it when the rule below allows, or ask to take it over.
- `Publication.authorOrcids` holds the author ORCID iDs that Europe PMC or Crossref give, in the bare form. They are filled when a paper is looked up and when the identifiers of an unreleased entry change. Older entries get them when their paper is looked up again.
- A person may claim an entry at once only when it has no owner, is not locked or purged, and their verified ORCID iD equals the iD the first Registry recorded for it or is one of its `authorOrcids`. A verified iD comes from a direct ORCID login, with a valid signature. An iD from LS Login does not count. The claim is written to the trail as `entry.claimed`.
- Every other claim is a request for an admin to decide. A signed-in person may have one open request for each entry. The request holds a short message.
- The new action `claim.review` is for admins only. The admin page "Claim requests" shows, for each request, the person's name, their verified ORCID iD or that they have none, the paper's authors, whether the person's surname appears in them, whether their iD is one of the paper's iDs or the one the first Registry recorded, and the current owner. The matches are hints for a person and decide nothing.
- Approving uses the admin transfer, so the trail records `transferred` with the request in its reason. Declining records a short reason. The person sees the state of each request on their account page.
- A person's requests are in their data export. When they delete their account, their open requests go, and answered ones stay with the account id, which names nobody.
- No email is sent about claim requests yet. Admins see the open count on the page.
