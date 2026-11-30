---
name: ui-review
description: Review DOME Registry pages by looking at them, for design, reading flow and accessibility. Use for "review the UI", "does this look right", and after any change to a page.
---

# UI review

1. `cd registry-ui && npx ng serve -c mock`, or use the local stack.
2. Take screenshots at 320, 768 and 1440 wide. Open them and look.
3. Compare with the DOME Observatory and the Ecosystem page of dome-ml.org. They should feel like one site.
4. Check against `docs/design/DESIGN.md`, above all the Avoid list. Ask: is each icon needed, does each box earn its border, can a sentence go, do labels and fields line up, what does the empty page look like, what does a very long title do.
5. Read every sentence aloud. Use `docs/writing/STYLE.md`.
6. Keyboard only: reach everything, see the focus, leave every dialog. Zoom to 400%. Turn on reduced motion.
7. `npx playwright test` runs axe. It finds about a third of problems, so the steps above still count.
8. Report what you saw, with the page and width.
