/**
 * The summon circle: two rings with a band of ticks, a triangle inscribed in the inner ring and the
 * triangle's own incircle around a clay heart. `Mark` is the small logo; `Sigil` is the large one drawn
 * behind a summoned coin, with a Greek inscription ("I call you out of time · the market is witness").
 */
export function Mark(props: { class?: string }) {
  return (
    <svg class={`mark ${props.class ?? ""}`} viewBox="0 0 40 40" aria-hidden="true">
      <g class="mk-ring">
        <circle cx="20" cy="20" r="18.5" />
        <circle cx="20" cy="20" r="15" />
        <circle class="mk-ticks" cx="20" cy="20" r="16.75" />
      </g>
      <g class="mk-tri">
        <polygon points="20,5 32.99,27.5 7.01,27.5" />
        <circle cx="20" cy="20" r="7.5" />
      </g>
      <circle class="mk-heart" cx="20" cy="20" r="2" />
    </svg>
  );
}

const INSCRIPTION = "ΚΑΛΩ ΣΕ ΕΚ ΤΟΥ ΧΡΟΝΟΥ · ΜΑΡΤΥΣ Η ΑΓΟΡΑ · ΚΑΛΩ ΣΕ ΕΚ ΤΟΥ ΧΡΟΝΟΥ · ΜΑΡΤΥΣ Η ΑΓΟΡΑ ·";

export function Sigil(props: { class?: string; id: string }) {
  return (
    <svg class={`sigil ${props.class ?? ""}`} viewBox="0 0 400 400" aria-hidden="true">
      <defs>
        <path id={`${props.id}-path`} d="M200,9 a191,191 0 1,1 -0.01,0" />
      </defs>
      <g class="sg-outer">
        <circle class="draw" pathLength="1" cx="200" cy="200" r="198" />
        <circle class="draw" pathLength="1" cx="200" cy="200" r="184" />
        <text class="sg-text"><textPath href={`#${props.id}-path`} textLength="1192" lengthAdjust="spacing">{INSCRIPTION}</textPath></text>
      </g>
      <g class="sg-mid">
        <circle class="sg-ticks" cx="200" cy="200" r="174" />
        <circle class="draw" pathLength="1" cx="200" cy="200" r="164" />
      </g>
      <g class="sg-tri">
        <polygon class="draw" pathLength="1" points="200,36 342.03,282 57.97,282" />
        <circle class="draw" pathLength="1" cx="200" cy="200" r="82" />
        <circle class="sg-node" cx="200" cy="36" r="7" />
        <circle class="sg-node" cx="342.03" cy="282" r="7" />
        <circle class="sg-node" cx="57.97" cy="282" r="7" />
      </g>
    </svg>
  );
}
