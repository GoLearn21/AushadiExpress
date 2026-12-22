/** The one control: a tennis ball on clay. Its seam is the voice. */
export type Mood = "idle" | "listening" | "thinking" | "speaking";

const STEPS = 48;
/** One side of a tennis ball's seam, as x for a given height in -1..1. */
const seam = (y: number) => 0.94 - 0.66 * (1 - y * y);

export function ball(button: HTMLElement) {
  button.innerHTML = `
    <svg viewBox="-130 -130 260 260" aria-hidden="true">
      <defs>
        <radialGradient id="felt" cx="36%" cy="30%" r="78%">
          <stop offset="0" stop-color="var(--ballLight)"/><stop offset=".55" stop-color="var(--ball)"/><stop offset="1" stop-color="var(--ballShade)"/>
        </radialGradient>
        <clipPath id="round"><circle r="100"/></clipPath>
      </defs>
      <ellipse class="shadow" cx="26" cy="34" rx="104" ry="98"/>
      <g class="body">
        <circle r="100" fill="url(#felt)"/>
        <g clip-path="url(#round)" class="seam"><path/><path/></g>
      </g>
    </svg>`;
  const body = button.querySelector<SVGGElement>(".body")!;
  const paths = [...button.querySelectorAll<SVGPathElement>(".seam path")];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let mood: Mood = "idle", level = 0, shown = 0, turn = -24, last = 0;

  const draw = (t: number) => {
    // Loud speech is about 0.1 to 0.2; the curve keeps quiet talkers visible.
    const target = mood === "listening" ? Math.min(1, Math.sqrt(level) * 2.6)
      : mood === "speaking" ? 0.35 + 0.3 * Math.abs(Math.sin(t / 170) * Math.sin(t / 410)) : 0;
    shown += (target - shown) * 0.25;
    const wave = still.matches ? 0 : shown * 0.17;
    paths.forEach((p, side) => {
      let d = "";
      for (let i = 0; i <= STEPS; i++) {
        const y = (i / STEPS) * 2 - 1;
        const x = seam(y) + wave * Math.sin(y * 13 + t / 120 + side * 2) * (1 - y * y);
        d += `${i ? "L" : "M"}${((side ? -x : x) * 100).toFixed(1)} ${(y * 100).toFixed(1)}`;
      }
      p.setAttribute("d", d);
    });
    if (!still.matches) {
      if (mood === "thinking") turn += (t - last) * 0.3;
      const size = mood === "idle" ? 1 + 0.012 * Math.sin(t / 900) : 1 + shown * 0.09;
      body.setAttribute("transform", `rotate(${turn.toFixed(1)}) scale(${size.toFixed(3)})`);
    } else body.setAttribute("transform", "rotate(-24)");
    last = t;
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);

  return {
    mood(m: Mood) { mood = m; level = 0; button.dataset.mood = m; },
    level(x: number) { level = x; },
  };
}
