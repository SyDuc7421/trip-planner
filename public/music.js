// Quiet background music, generated in the browser: slow chords with a few soft notes on top.
// Nothing is downloaded and nothing is a recording, so there is no licence to follow.

import { tr } from "./i18n.js";
import { drawIcon, el } from "./page.js";

const VOLUME = 0.5; // of an already soft mix; the peak stays around -20 dBFS
const BAR = 8; // seconds per chord
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// Cmaj9, Am9, Fadd9, G6: MIDI notes, bass first.
const CHORDS = [[48, 55, 59, 62, 64], [45, 52, 55, 59, 60], [41, 53, 57, 60, 67], [43, 50, 55, 59, 64]];
const MELODY = [72, 74, 76, 79, 81, 84]; // C major pentatonic fits every chord above

function tone(ctx, out, { at, note, type, peak, attack, length }) {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = hz(note);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.setTargetAtTime(0, at + attack, (length - attack) / 4);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + length);
}

/** Schedules one chord and its melody notes. */
export function playBar(ctx, out, at, index, random = Math.random) {
  CHORDS[index % CHORDS.length].forEach((note, i) => tone(ctx, out, { at: at + i * 0.12, note, type: "triangle", peak: 0.05, attack: 2.5, length: BAR + 4 }));
  for (let beat = 1; beat < 8; beat++) {
    if (random() < 0.45) tone(ctx, out, { at: at + beat, note: MELODY[Math.floor(random() * MELODY.length)], type: "sine", peak: 0.045, attack: 0.02, length: 3 });
  }
}

/** Soft filter and a faint echo. Returns {input, master}. */
export function mixer(ctx) {
  const input = ctx.createBiquadFilter(), echo = ctx.createDelay(1), back = ctx.createGain(), master = ctx.createGain();
  input.type = "lowpass";
  input.frequency.value = 1100;
  echo.delayTime.value = 0.5;
  back.gain.value = 0.3;
  master.gain.value = VOLUME;
  input.connect(master);
  input.connect(echo).connect(back).connect(echo);
  back.connect(master);
  master.connect(ctx.destination);
  return { input, master };
}

let ctx = null, mix, timer = null, next = 0, bar = 0, on = false;

function fill() {
  while (next < ctx.currentTime + 3) { playBar(ctx, mix.input, next, bar++); next += BAR; }
}
function fade(to, seconds) {
  const { gain } = mix.master;
  gain.cancelScheduledValues(ctx.currentTime);
  gain.setValueAtTime(gain.value, ctx.currentTime);
  gain.linearRampToValueAtTime(to, ctx.currentTime + seconds);
}

async function setPlaying(play) {
  on = play;
  if (!ctx) {
    if (!play) return;
    ctx = new AudioContext();
    mix = mixer(ctx);
    mix.master.gain.value = 0;
  }
  clearInterval(timer);
  if (play) {
    await ctx.resume();
    next = Math.max(next, ctx.currentTime + 0.1);
    fill();
    timer = setInterval(fill, 1000);
    fade(VOLUME, 2);
  } else {
    fade(0, 0.6);
    setTimeout(() => { if (!on) ctx.suspend(); }, 700);
  }
}

/** The music button. Off until pressed; pressed again it stops. The choice lasts for this tab, so music carries on on the other page. */
export function musicButton() {
  if (!("AudioContext" in globalThis)) return "";
  const label = tr("Nhạc nền"), b = el("button", { type: "button", className: "music", title: label, ariaLabel: label, ariaPressed: "false" }, drawIcon("music"));
  const remember = (v) => { try { sessionStorage.setItem("music", v); } catch { /* storage is off */ } };
  const set = (play) => { b.ariaPressed = String(play); setPlaying(play).catch(console.warn); };
  b.addEventListener("click", () => { const play = !on; remember(play ? "on" : "off"); set(play); });
  document.addEventListener("visibilitychange", () => { if (ctx && on) document.hidden ? ctx.suspend() : ctx.resume(); });
  let wanted = false;
  try { wanted = sessionStorage.getItem("music") === "on"; } catch { /* storage is off */ }
  // Browsers only allow sound after the visitor touches the page.
  if (wanted) addEventListener("pointerup", (e) => { if (!on && !b.contains(e.target)) set(true); }, { once: true });
  return b;
}
