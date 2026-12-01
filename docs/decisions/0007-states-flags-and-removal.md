# 0007. States, flags and removal

1 December 2026. Decided by the maintainer.

- An author sees Draft, Awaiting review, Declined and Released.
- A reviewer may return an entry to draft with a message. This replaces "changes requested". Old rows with that state are read as draft and never written again.
- Taking an entry back from review makes it a draft. Reviewers are told.
- A released entry is never just taken away. It is **flagged** (retracted, concern or other): the page and answers stay, with a notice, a reason, a date and who raised it. Or it is **removed**: the answers leave public view, and the publication details, the address and the notice stay for good, with who removed it and why. An admin can restore it. Nothing is deleted.
- Admins and curators of the journal may flag. Only admins may remove.
- The stored field `withdrawn` is used for removal, so no data had to change. Old audit events keep their names.
- Purge stays for legal erasure only, and keeps the publication details where the law allows.
