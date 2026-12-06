/** Sample event text for each kind, used by the render script, the AI run and tests. */
import type { EventKind } from "./themes.js";
import type { TicketText } from "./ticket.js";

export const SAMPLE_TEXT: Record<EventKind, TicketText> = {
  party: { EVENT: "Detty Beach Night", DATE: "Sat 27 Dec 2026, 9pm", VENUE: "Landmark Beach, Lagos", PRICE: "$25" },
  owambe: { EVENT: "Owambe Royale", DATE: "Fri 19 Dec 2026, 4pm", VENUE: "Eko Hotel, Victoria Island", PRICE: "₦20,000" },
  rave: { EVENT: "Low Frequency 004", DATE: "Sun 28 Dec 2026, 11pm", VENUE: "The Warehouse, Yaba", PRICE: "$15" },
  concert: { EVENT: "Burna Nights: Live in Lagos Arena 2026", DATE: "Wed 31 Dec 2026, 8pm", VENUE: "Eko Convention Centre, Victoria Island", PRICE: "$60" },
  jazz: { EVENT: "Blue Notes on the Island", DATE: "Thu 18 Dec 2026, 7pm", VENUE: "Terra Kulture, Lagos", PRICE: "$30" },
  conference: { EVENT: "Build on CKB Lagos", DATE: "Sat 13 Dec 2026, 10am", VENUE: "Co-Creation Hub, Yaba", PRICE: "Free entry" },
};
