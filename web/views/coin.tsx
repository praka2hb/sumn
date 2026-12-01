/** A portrait redrawn client-side as Greek-letter ASCII inside a coin. The face is made only of letters; there is no photo layer. */
export function Coin(props: { src: string | null; cols?: number; label?: string; class?: string }) {
  if (!props.src) return <span class={`coin coin-empty ${props.class ?? ""}`} aria-hidden="true">{(props.label ?? "?").slice(0, 1)}</span>;
  return (
    <span class={`coin ${props.class ?? ""}`} aria-hidden="true">
      <canvas data-ascii={props.src} data-cols={String(props.cols ?? 40)} />
    </span>
  );
}

/** Ten voting pebbles as text: ● right, ○ not right, · not graded yet. */
export const pebbles = (rate: number | null) =>
  rate === null ? "··········" : "●".repeat(Math.round(rate / 10)) + "○".repeat(10 - Math.round(rate / 10));

