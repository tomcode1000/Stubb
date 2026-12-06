# Studio: ticket designs

Every ticket has the same fixed layout, drawn by our code. What changes per event is the theme
(colours, fonts, background art), and, if the organizer wants, an AI-painted background.

## Who controls what

| Part of the ticket | Drawn by | Can the AI change it? |
|---|---|---|
| Layout: where the name, date, venue and price go | Our code ([src/studio/ticket.ts](../src/studio/ticket.ts)) | No |
| The event's text | The organizer's exact words, escaped; long names shrink to fit | No |
| Stub (right panel): long vertical Code 128 barcode in a white slot, ticket number under it | Our code ([src/studio/barcode.ts](../src/studio/barcode.ts)) | No |
| Stamp on the main panel's corner ("FAIRLOCK · FAIR DROP · ON CKB") | Our code | No |
| Colours and fonts | The event kind's theme ([src/studio/themes.ts](../src/studio/themes.ts)) | No |
| Background art of the main panel | The theme's own art, **or** AI art from the organizer's one-line brief | Only this |

The barcode encodes the ticket id, e.g. `FL-a1b2c3d4-001`. Barcode and stamp are labels, not proof: a
picture can be copied, so the gate checks a fresh QR signed by the ticket owner's key against the
owner on chain.

## The six themes (no AI)

Party, owambe, rave, concert, jazz, conference. The concert sample uses a 38-character name to show
the shrink-to-fit. `npm run studio:render` draws these.

![Party](studio/previews/static/party.png)
![Owambe](studio/previews/static/owambe.png)
![Rave](studio/previews/static/rave.png)
![Concert](studio/previews/static/concert.png)
![Jazz](studio/previews/static/jazz.png)
![Conference](studio/previews/static/conference.png)

## AI background art

The organizer types a style ("owambe, aso-ebi fabric folds, adire pattern"). DeepSeek paints the main
panel's background in the theme's colours. Its output is checked before use
([src/studio/svg.ts](../src/studio/svg.ts)):

- Allow-list of SVG shapes, gradients, patterns and simple filters. **No text at all**, no scripts,
  links, images, CSS, entities or comments; `url()` only inside the file; our `fl-` ids are reserved.
- At most 6,000 bytes, so cheap to store on chain (1 CKB per byte).
- On failure the errors go back to the model, up to 3 attempts.
- A soft shaded layer goes behind the text so it reads on any art.

### Live run, 2026-12-06 [M7]

`npm run studio:try`: one brief per theme, sent to DeepSeek (`deepseek-chat`).

| Theme | Brief | Valid | Attempts | Bytes | Time |
|---|---|---|---|---|---|
| Party | Afrobeats beach party at night, palm silhouettes, warm gold glow | yes | 1 | 2,153 | 4.0 s |
| Owambe | Owambe celebration, aso-ebi fabric folds, geometric adire pattern | yes | 1 | 2,374 | 3.3 s |
| Rave | Underground techno rave, glitchy grid, sound waves | yes | 1 | 3,080 | 3.5 s |
| Concert | Big arena concert, stage lights and smoke | yes | 1 | 2,467 | 3.3 s |
| Jazz | Quiet jazz evening, art deco lines, a saxophone curve | yes | 1 | 2,091 | 3.2 s |
| Conference | Developer conference, blockchain cells linked together, clean | yes | 1 | 1,590 | 2.4 s |

![Party, AI art](studio/previews/ai/party.png)
![Owambe, AI art](studio/previews/ai/owambe.png)
![Rave, AI art](studio/previews/ai/rave.png)
![Concert, AI art](studio/previews/ai/concert.png)
![Jazz, AI art](studio/previews/ai/jazz.png)
![Conference, AI art](studio/previews/ai/conference.png)

Art and tickets: [studio/ai/](studio/ai/). Full record, including the prompt:
[runs/2026-12-06-studio-design.json](runs/2026-12-06-studio-design.json).

## History

Earlier the same day the AI wrote the whole ticket, text slots included. It worked (5 of 5 valid) but
the layout changed every time, the rave ticket's tagline overlapped the event name, and long names ran
off the edge. Moving the layout into our code fixed all three; the AI now paints only the background.

## Tests

[test/ticket.test.ts](../test/ticket.test.ts) (layout, text, stub, stamp, shrink-to-fit),
[test/studio.test.ts](../test/studio.test.ts) (the art checker's refusals, the retry loop) and
[test/barcode.test.ts](../test/barcode.test.ts) (pattern table, checksum, decode round-trip).
