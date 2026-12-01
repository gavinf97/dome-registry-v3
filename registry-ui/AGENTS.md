# registry-ui

Read the root `AGENTS.md`, `docs/design/DESIGN.md` and `docs/writing/STYLE.md` first.

- Angular 22, standalone components, signals, strict TypeScript. No component library. Bootstrap grid and reboot only.
- Tokens come from `src/styles/_tokens.scss`. No hex value anywhere else.
- Fonts, icons and logos are local files. Nothing loads from another site. The content security policy blocks it.
- All API calls go through `src/app/core/api`. No token or session value is kept in browser storage. A model key stays in a component field and is cleared when the page closes.
- Public answers are kept in memory by `PublicCache`. Never put an answer there that differs from person to person.
- The server says what a person can do, in `can`. The page shows or hides controls from that and never decides by role.
- Show the API message for an error. Keep the person's text after a failed save.
- Each page sets its title, has one `h1`, and has loading, empty and error states.
- Test at 320, 768 and 1440 wide, by keyboard, and with axe.
- `npx ng serve -c mock` shows every page with example data and a switch for who is looking. The mock code lives in `src/environments` and is swapped in at build time. `npx playwright test` uses the same build.
- Two spans or links on separate lines lose the space between them. Write `&ngsp;` when the space matters.
