const HEIGHTS = [0.35, 0.6, 0.9, 0.5, 0.75, 1, 0.55, 0.8, 0.4, 0.95, 0.65, 0.45, 0.85, 0.5, 0.7, 0.3];

/** Push to talk is recording, or always listening has the mic open. */
export type WaveState = 'listening' | 'live';

/** Bar waveform, shown only while a mic is open. Animation is pure CSS (transform only) and keyed off `data-state`. */
export function Waveform({ state, bars = 16 }: { state: WaveState; bars?: number }) {
  return (
    <span className="wave" data-state={state} aria-hidden="true">
      {HEIGHTS.slice(0, bars).map((h, i) => (
        <i key={i} style={{ ['--h' as string]: h, ['--i' as string]: i }} />
      ))}
    </span>
  );
}
