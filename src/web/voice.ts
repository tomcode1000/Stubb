/**
 * Voice typing: the browser turns speech into text (Chrome, Edge, Safari), and the text lands in the box
 * for the person to check before sending. No audio reaches Stubb; where the browser offers no speech
 * service (Firefox), the mic button is not shown.
 */
import { icon, toast } from "./ui.js";

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void;
};
const Speech = (): (new () => Recognition) | undefined =>
  (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

export const canSpeak = () => !!Speech();

/** The mic button's HTML, or nothing when this browser can't do voice typing. */
export const micButton = (cls = "") => (canSpeak() ? `<button type="button" class="mic ${cls}" data-mic aria-label="Speak instead of typing" title="Speak instead of typing (your browser turns it into text)">${icon("mic", 18)}</button>` : "");

/** Wires a mic button to a text box: tap to talk, tap again (or pause) to stop. Text is added, never sent. */
export function bindMic(btn: HTMLElement | null, box: HTMLTextAreaElement | HTMLInputElement | null) {
  const S = Speech();
  if (!btn || !box || !S) return;
  let rec: Recognition | undefined;
  btn.onclick = () => {
    if (rec) return rec.stop();
    const start = box.value.trim() ? `${box.value.trim()} ` : "";
    rec = new S();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i]![0]!.transcript;
      box.value = (start + said).slice(0, box.maxLength > 0 ? box.maxLength : 600);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") toast("Allow the microphone to speak, or type instead", "err");
      else if (e.error !== "no-speech" && e.error !== "aborted") toast("Voice typing stopped. Try again, or type instead", "err");
    };
    rec.onend = () => { rec = undefined; btn.classList.remove("on"); btn.setAttribute("aria-label", "Speak instead of typing"); box.focus(); };
    btn.classList.add("on");
    btn.setAttribute("aria-label", "Stop listening");
    rec.start();
  };
}
