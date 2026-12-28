import { seededRandom } from "./overlays";
import type { ScenePlan } from "./schemas";

function noiseBuffer(ctx: BaseAudioContext, seconds: number, smooth: number, rand: () => number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * seconds)), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    last = (last + smooth * (rand() * 2 - 1)) / (1 + smooth);
    data[i] = last * 3.2;
  }
  return buffer;
}

/** Ambience, a soft musical bed and effect sounds chosen from the shot plan. */
export function scheduleSoundBed(
  ctx: BaseAudioContext,
  output: AudioNode,
  plan: ScenePlan,
  durationSec: number,
  options: { hasVoice: boolean; hasSpeech: boolean; comedy: boolean; seed: string }
) {
  const rand = seededRandom(`${options.seed}sound`);
  const master = ctx.createGain();
  const level = options.hasVoice ? 0.13 : options.comedy ? 0.42 : 0.27;
  // Comedy is cut fast, so its music starts on the cut instead of swelling in and out of every shot
  const fade = options.comedy ? 0.03 : 0.3;
  master.gain.setValueAtTime(0.0001, 0);
  master.gain.linearRampToValueAtTime(level, fade);
  master.gain.setValueAtTime(level, Math.max(fade, durationSec - fade));
  master.gain.linearRampToValueAtTime(0.0001, durationSec);
  master.connect(output);

  const noise = (type: BiquadFilterType, freq: number, gain: number, start = 0, length = durationSec, smooth = 0.05) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, Math.min(4, Math.max(0.5, length)), smooth, rand);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(master);
    src.start(start);
    src.stop(Math.min(durationSec, start + length));
    return { filter, gain: g.gain };
  };
  const note = (freq: number, at: number, length: number, gain: number, type: OscillatorType = "triangle", slideTo?: number) => {
    if (at + 0.05 >= durationSec) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length * 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(g).connect(master);
    osc.start(at);
    osc.stop(at + length + 0.02);
  };

  /* Place */
  const { kind, time } = plan.setting;
  if (plan.particles === "rain") noise("bandpass", 1500, 1.1);
  else if (plan.particles === "snow" || kind === "mountain" || kind === "desert") noise("lowpass", 420, 0.75);
  else if (kind === "office" || kind === "school" || kind === "shop") noise("lowpass", 300, 0.5);
  else if (kind === "street") noise("lowpass", 520, 0.6);
  if (kind === "beach") {
    const waves = noise("lowpass", 700, 0.1);
    for (let t = 0; t < durationSec; t += 3.6) {
      waves.gain.setValueAtTime(0.12, t);
      waves.gain.linearRampToValueAtTime(0.95, t + 1.5);
      waves.gain.linearRampToValueAtTime(0.12, t + 3.5);
    }
  }
  const outdoors = ["forest", "village", "rooftop", "mountain"].includes(kind);
  if (outdoors && plan.particles !== "rain") {
    if (time === "night") {
      for (let t = 0.3; t < durationSec; t += 0.85 + rand() * 0.7) for (let k = 0; k < 3; k++) note(4300, t + k * 0.06, 0.04, 0.05, "sine");
    } else {
      for (let t = 0.5; t < durationSec; t += 1.4 + rand() * 2) for (let k = 0; k < 3; k++) note(2300 + rand() * 1400, t + k * 0.11, 0.09, 0.06, "sine");
    }
  }

  /* Music */
  if (options.comedy) {
    const reactions = plan.beats.filter((b, i, all) => b.emotion !== (all.slice(0, i).reverse().find((o) => o.actor === b.actor) ?? plan.actors.find((a) => a.name === b.actor))?.emotion);
    const isSilence = !options.hasSpeech && plan.actors.length > 0 && plan.beats.length === 0 && plan.actors.every((a) => a.action === "idle");
    if (isSilence) {
      // Nobody speaks or moves: crickets
      for (let t = 0.35; t < durationSec - 0.2; t += 0.62) for (let k = 0; k < 4; k++) note(4200, t + k * 0.055, 0.045, 0.4, "sine");
    } else {
      // 120 beats a minute, restarting on each cut: plucked bass, off-beat chords and a cheeky tune
      const beat = 0.5;
      const bars = [[146.83, 220], [196, 146.83], [174.61, 130.81], [220, 110]];
      const tunes = [[0, 4, 7, 9, 7, 4, 2, -1], [7, -1, 7, 9, 12, -1, 9, 7], [4, 2, 0, -1, 4, 7, 4, -1], [12, 9, 7, 4, -1, 2, 4, 0]];
      const tune = tunes[Math.floor(rand() * tunes.length)];
      for (let i = 0; i * beat < durationSec - 0.1; i++) {
        const t = i * beat;
        const [low, high] = bars[Math.floor(i / 2) % bars.length];
        note(i % 2 ? high : low, t, 0.24, 0.42);
        for (const f of [440, 554.37]) note(f, t + beat / 2, 0.09, 0.09, "square");
        for (let k = 0; k < 2; k++) {
          const step = tune[(i * 2 + k) % tune.length];
          if (step >= 0) note(587.33 * 2 ** (step / 12), t + (k * beat) / 2, 0.16, 0.12);
        }
      }
    }
    // One sound per change of face, so the joke lands on the reaction
    for (const { startSec: at, emotion } of reactions) {
      if (emotion === "surprised") {
        note(170, at, 0.34, 0.95, "sine", 640);
        note(640, at + 0.26, 0.3, 0.5, "sine", 420);
      } else if (emotion === "angry") {
        for (const [f, d] of [[116.54, 0], [92.5, 0.17]]) note(f, at + d, 0.42, 0.65, "sawtooth");
      } else if (emotion === "scared") {
        for (let k = 0; k < 7; k++) note(k % 2 ? 740 : 660, at + k * 0.06, 0.07, 0.28, "triangle");
      } else if (emotion === "smug" || emotion === "happy") {
        note(880, at, 0.12, 0.35);
        note(1318.5, at + 0.1, 0.26, 0.35);
      } else if (emotion === "sad") {
        [311.13, 293.66, 277.18].forEach((f, k) => note(f, at + k * 0.22, k === 2 ? 0.6 : 0.24, 0.5, "sawtooth", k === 2 ? f * 0.9 : undefined));
      }
    }
  } else {
    const chord = plan.particles === "embers" || plan.effect === "lightning" ? [110, 130.81, 164.81] : time === "night" || plan.particles === "rain" ? [130.81, 196, 246.94] : [146.83, 220, 293.66];
    for (const f of chord) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.17;
      osc.connect(g).connect(master);
      osc.start(0);
      osc.stop(durationSec);
    }
    const scale = chord.map((f) => f * 4).concat(chord.map((f) => f * 3));
    for (let t = 0.4; t < durationSec - 0.5; t += 0.9) note(scale[Math.floor(rand() * scale.length)], t, 1.1, 0.12);
  }

  /* Effects */
  const callAt = plan.actors.some((a) => a.action === "phone-call") ? 0 : plan.beats.find((b) => b.action === "phone-call")?.startSec;
  // The phone rings until it is picked up
  if (callAt !== undefined) for (let t = 0; t < Math.max(0.4, callAt - 0.05); t += 0.08) note(Math.round(t / 0.08) % 2 ? 1175 : 988, t, 0.09, 0.5, "square");
  if (plan.effect === "portal") {
    const whoosh = noise("bandpass", 300, 1.6, 0, 1.4, 0.4);
    whoosh.filter.frequency.linearRampToValueAtTime(2200, 0.8);
    note(82, 0.1, 1.6, 0.7, "sine");
  } else if (plan.effect === "lightning") {
    for (const at of [0.35, 2.3]) if (at < durationSec) {
      const thunder = noise("lowpass", 170, 0.01, at, 1.9, 0.12);
      thunder.gain.setValueAtTime(3.6, at);
      thunder.gain.exponentialRampToValueAtTime(0.02, at + 1.8);
    }
  } else if (plan.effect === "sparkle" || plan.effect === "confetti") {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => note(f, 0.15 + i * 0.09, 0.7, 0.3, "sine"));
  } else if (plan.effect === "speed-lines") {
    const whoosh = noise("bandpass", 700, 1.2, 0, 0.6, 0.5);
    whoosh.filter.frequency.linearRampToValueAtTime(2600, 0.4);
  }
}
