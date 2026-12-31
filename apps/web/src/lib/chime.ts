/** Short two-note tone, generated in the browser so no audio file is needed. */
export function playChime(): void {
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.gain.value = 0.08;
  gain.connect(ctx.destination);
  [660, 880].forEach((frequency, i) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = frequency;
    osc.connect(gain);
    osc.start(ctx.currentTime + i * 0.12);
    osc.stop(ctx.currentTime + i * 0.12 + 0.1);
  });
  setTimeout(() => void ctx.close(), 500);
}
