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

## The stub: stamp and barcode (drawn by code)

The right 180 px of every ticket is ours, not the AI's; the prompt tells the model to keep it empty.

- **Stamp:** "FAIRLOCK", the ticket number (`No. 042`) and the drop's short id, in red ink on a paper
  disc so it reads on any art.
- **Barcode:** a real Code 128 barcode of the ticket id, e.g. `FL-a1b2c3d4-042`, on a white strip.
  [src/studio/barcode.ts](../src/studio/barcode.ts); tests check the pattern table, the checksum and
  that the widths decode back to the same id.
- **What they are not:** proof. A picture can be copied, so the gate never trusts the art; it checks
  a fresh QR signed by the ticket owner's key against the owner on chain.

45 tests cover the checker, the filling, the stub and the barcode ([TESTS.md](TESTS.md)).

## Live run, 2026-12-06 [M7]

`npm run studio:try`: five real briefs to DeepSeek (`deepseek-chat`), each checked, filled and stamped.
This is the second run of the day, after the prompt was changed to keep the stub clear.

| Brief | Valid | Attempts | Bytes | Time |
|---|---|---|---|---|
| Afrobeats beach party, gold and black | yes | 1 | 3,087 | 4.5 s |
| Owambe, purple and gold, adire pattern | yes | 1 | 2,761 | 3.5 s |
| Underground techno rave, neon green | yes | 1 | 2,748 | 3.3 s |
| Jazz evening, cream and navy, art deco | yes | 1 | 2,225 | 2.8 s |
| Tech conference, white and electric blue | yes | 2 | 1,811 | 5.8 s |

The first run (before the stub rule) was also 5 of 5 valid, 2,955–4,441 bytes, all on the first try.
Its record was replaced by this one.

Rendered (headless Chrome, 800×320), with the event text and the stub drawn by code:

![Afrobeats](studio/previews/afrobeats.png)
![Owambe](studio/previews/owambe.png)
![Rave](studio/previews/rave.png)
![Jazz](studio/previews/jazz.png)
![Conference](studio/previews/conference.png)

Templates and filled tickets: [studio/samples/](studio/samples/). Full record, including the prompt:
[runs/2026-12-06-studio-design.json](runs/2026-12-06-studio-design.json).

## What the run showed that the checker can't

- **Overlap.** In the first run, the rave ticket's tagline sat on top of the event name. The SVG was
  valid; the layout was wrong. It did not recur in the second run, but nothing prevents it.
- **Long names.** "Blue Notes on the Island" (24 characters) nearly fills the space; a 40-character
  name would run off the edge.

Both are layout, not safety. The fix goes in the create screen's live preview: measure each filled
text box in the browser and shrink the font until it fits its area, and let the organizer regenerate.
Until that is built, these two are open.
