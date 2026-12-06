# Studio: AI designs the ticket, as code

The organizer types one line of style ("owambe, purple and gold, adire pattern"). A chat model writes
the ticket as an SVG template; our code checks it and fills in the event's details. The result is
stored once on chain as the drop's ticket art.

## How it stays safe and correct

| Risk | What we do | Where |
|---|---|---|
| The AI writes something harmful (script, tracking link, remote image, CSS) | Allow-list of SVG tags and attributes; everything else is refused. `url()` may only point inside the file. No entities, comments or XML declarations | [src/studio/svg.ts](../src/studio/svg.ts) |
| The AI misspells the event name or invents a date | The AI never writes the details. It leaves `{{EVENT}}`, `{{DATE}}`, `{{VENUE}}`, `{{PRICE}}`; code fills them with the organizer's exact text, XML-escaped | `fillTicket()` |
| The organizer's own text injects markup | Escaped before it goes in; length-capped per field | `fillTicket()`, tests |
| The AI breaks a rule | The errors go back to the model and it tries again, up to 3 times | [src/studio/design.ts](../src/studio/design.ts) |
| Art too big to store cheaply | Templates over 8,000 bytes are refused (at most ~8,000 CKB locked, 1 CKB per byte) | `MAX_TEMPLATE_BYTES` |

32 tests cover these, most of them attacks the checker must refuse ([TESTS.md](TESTS.md)).

## Live run, 2026-12-06 [M7]

`npm run studio:try`: five real briefs to DeepSeek (`deepseek-chat`), each checked and filled.

| Brief | Valid | Attempts | Bytes | Time |
|---|---|---|---|---|
| Afrobeats beach party, gold and black | yes | 1 | 3,466 | 5.9 s |
| Owambe, purple and gold, adire pattern | yes | 1 | 2,955 | 3.4 s |
| Underground techno rave, neon green | yes | 1 | 4,441 | 4.9 s |
| Jazz evening, cream and navy, art deco | yes | 1 | 2,985 | 3.6 s |
| Tech conference, white and electric blue | yes | 1 | 3,178 | 3.6 s |

Rendered (headless Chrome, 800×320), with the event text filled in by code:

![Afrobeats](studio/previews/afrobeats.png)
![Owambe](studio/previews/owambe.png)
![Rave](studio/previews/rave.png)
![Jazz](studio/previews/jazz.png)
![Conference](studio/previews/conference.png)

Templates and filled tickets: [studio/samples/](studio/samples/). Full record, including the prompt:
[runs/2026-12-06-studio-design.json](runs/2026-12-06-studio-design.json).

## What the run showed that the checker can't

- **Overlap.** In the rave ticket the model's small tagline sits on top of the event name. The SVG is
  valid; the layout is wrong.
- **Long names.** "Blue Notes on the Island" (24 characters) nearly fills the space; a 40-character
  name would run off the edge.

Both are layout, not safety. The fix goes in the create screen's live preview: measure each filled
text box in the browser and shrink the font until it fits its area, and let the organizer regenerate.
Until that is built, these two are open.
