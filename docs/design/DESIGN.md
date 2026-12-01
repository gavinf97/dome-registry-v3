# Design standard

The Registry belongs to the DOME family. Someone moving between dome-ml.org, the Observatory and the Registry should feel they are on one site.

## Tokens

Defined once in `registry-ui/src/styles/_tokens.scss`. Components use the token and never the value.

| Token | Value | Use |
|---|---|---|
| `--dome-navy` | `#103344` | Header, headings, primary buttons |
| `--dome-navy-deep` | `#0b2735` | Page titles, hover |
| `--dome-orange` | `#f66729` | Rules, large headings, outlined buttons |
| `--dome-orange-dark` | `#b8410f` | Orange text at body size |
| `--dome-pale` | `#cfe3ec` | Logo lines, text on navy |
| `--dome-ink` | `#1f2933` | Body text |
| `--dome-muted` | `#52606d` | Secondary text |
| `--dome-page` | `#e9f0f4` | The page itself, behind white cards |
| `--dome-surface-alt` | `#f5f7f9` | Table heads and quiet boxes |
| `--dome-border` | `#d3dce3` | Card and table borders |
| `--dome-positive` | `#1b7a4d` | Confirmed state, always with a word |
| `--dome-caution` | `#8a5508` | Needs attention, always with a word |
| `--dome-danger` | `#b3261e` | Errors and destructive actions |

`#f66729` on white has a contrast of about 3 to 1, and less on the tinted page. Use it for bars and for text on navy. On white use it for text only at 24px, or 19px bold, and larger. Use `--dome-orange-dark` below that.

- Font: Lato 400 and 700, hosted with the site. Base size 17px, line height 1.6, measure up to 70 characters.
- Spacing: steps of 4px. Radius: 8px for cards, 4px for buttons and fields.
- Icons: EBI icon font subset, and the DOME marks in `src/assets/brand`. A card or section heading has its icon on the left, in line with the words (`.titled`). An icon never floats above a title. One icon for each heading, and none on plain text.
- Colour: navy heads, pale tints, orange edges and active parts. Use `.tint-card`, `.banner-card`, `.dome-head`, `app-stat-tile` and `.band` to break up a page. No new colours.
- Logo: the Registry mark from the DOME set in `src/assets/brand`.

## Layout

- Header: 90px, navy, 3px orange rule below. Logo left, links centre, account right.
- The page is tinted and what belongs together stands in a white card. Never text straight on a white page.
- Page head: a navy band with the title and one sentence. A section heading has an orange bar.
- Home: the search, three figures that are links, and one drawing of what a transparency report is. Explanations live on the About pages.
- Search buttons have an orange edge and turn orange under the pointer with navy words (`.button-search`). A button on navy never turns navy.
- Charts: local SVG or HTML in `shared/charts`. Navy for AI assisted, orange for people, always with words. Each chart has a summary for screen readers.
- Entries: a navy head for each of D, O, M and E, one card for each field with its code, and a navigation beside them that follows the reader.
- Say less. What only some people need goes behind an info mark (`app-info-tip`) or a part that opens (`is-fold`, `app-fold`). Nothing that a person needs to decide is hidden.
- Answers are Markdown. `app-answer-text` shows them and never as HTML.
- Cards: white, 1px border, no shadow at rest. A card that is a link shows an underline on its title and a border change on hover.
- News & Events: a link of its own in the header. A navy bar with the two tabs, then cards in two columns with a navy date strip, a link and grey topic labels, as on dome-ml.org, OSAI and the Observatory. The open tab and a strip under the pointer are orange with navy words, because white on orange is too faint.
- Footer: navy, four columns, DOME family links, the copyright line, then the licences on one line.
- Forms: one column, label above, help text under the label, error under the field.

## Scores

Show the number and what it counts: "17 of 21 fields reported". Use one navy bar. Do not use red, amber and green, because a low score is not a fault in the science.

## States

Every state has a word and an icon. Colour supports the word. Draft (pencil-alt, muted), Awaiting review (clock, caution), Released (check-circle, positive), Declined (times-circle, danger). A removed entry says Removed (trash, danger). A flag is a notice on a released entry and has its own word: Retracted, Concern or Note.

## AI disclosure

Every entry page says how it was written with `app-entry-disclosure`, and every AI assisted entry carries the mark in lists. A check is never claimed unless a person's acceptance is stored. An import without a record counts as written by people when its journal is GigaScience or GigaByte, and as AI assisted otherwise. The entry page and Help say that this is inferred. Approved by the maintainer on 1 December 2026. `isAiGenerated` in exports stays null.

## Accessibility

WCAG 2.2 AA. Skip link. One `h1`. Focus ring `--dome-focus` on every control. Targets at least 24px. Works at 320px wide and 400% zoom. `prefers-reduced-motion` respected. Status messages use a live region. Dialogs trap and return focus.

## Avoid

- Gradients, glows, glass effects and purple
- Robot, sparkle, wand and lightning icons
- Small capitals with wide spacing above headings
- Rows of identical cards with a vague sentence
- Every card lifting on hover
- Pill badges for things that are not states
- Fake terminals, typing effects, counters that animate up
- Large empty hero areas. The search box is the hero
