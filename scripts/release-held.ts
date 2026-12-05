/** Releases every payment still held at the devnet organizer (leftovers from interrupted runs). */
import { releaseHeld } from "./proofs/lib.js";

releaseHeld().then((n) => console.log(`released ${n} held payment(s)`));
