/**
 * The three moves from Bluetooth to the cable, drawn as signs: they show the kind of plug, switch
 * and list to look for, not a particular keyboard. Colours come from the theme.
 */
const rows = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8],
  [0, 1, 2, 3, 4, 5, 6, 7],
] as const;

function Plug() {
  return (
    <>
      <g className="mv-plug">
        <path d="M66 46V30q0-14 14-14h62" className="art-cable" />
        <rect x="60" y="33" width="12" height="14" rx="2.5" className="art-accent" />
        <path d="M142 9h12v14h-12z" className="art-accent" />
        <path d="M154 12h9v8h-9z" className="art-metal" />
      </g>
      <rect x="10" y="46" width="112" height="44" rx="6" className="art-case" />
      {rows.map((keys, y) =>
        keys.map((x) => (
          <rect
            key={`${x}:${y}`}
            x={17 + x * 11 + y * 5}
            y={52 + y * 11}
            width="9"
            height="9"
            rx="1.8"
            className={x === 0 && y === 0 ? 'art-esc' : 'art-key'}
          />
        )),
      )}
      <rect x="17" y="74" width="20" height="9" rx="1.8" className="art-key" />
      <rect x="39" y="74" width="46" height="9" rx="1.8" className="art-key" />
      <rect x="87" y="74" width="28" height="9" rx="1.8" className="art-key" />
    </>
  );
}

function Switch() {
  return (
    <>
      <rect x="8" y="22" width="154" height="56" rx="8" className="art-case" />
      <rect x="28" y="48" width="114" height="18" rx="9" className="art-slot" />
      <g className="mv-knob">
        <rect x="112" y="45" width="28" height="24" rx="5" className="art-accent" />
        <path d="M120 52v10M126 52v10M132 52v10" className="art-grip" />
      </g>
      <path d="M44 57h54m-8-6 8 6-8 6" className="art-move" />
      <text x="40" y="40" className="art-text">
        BT
      </text>
      <text x="84" y="40" className="art-text">
        2.4G
      </text>
      <text x="126" y="40" className="art-text">
        USB
      </text>
    </>
  );
}

function List() {
  return (
    <>
      <g transform="translate(-10)">
        <rect x="20" y="8" width="130" height="84" rx="7" className="art-window" />
        <path d="M32 21h52" className="art-line strong" />
        <g className="mv-pick">
          <rect x="27" y="33" width="116" height="18" rx="3" className="art-pick" />
          <path d="M36 42l4 4 7-8" className="art-check" />
        </g>
        <path d="M54 42h48" className="art-line strong" />
        <path d="M54 61h62" className="art-line" />
        <rect x="104" y="73" width="36" height="12" rx="3" className="art-accent" />
        <path d="M112 79h20" className="art-line on-accent" />
      </g>
    </>
  );
}

const ART = { plug: Plug, switch: Switch, list: List } as const;

export function CableArt({ name }: { name: keyof typeof ART }) {
  const Drawing = ART[name];
  return (
    <svg viewBox="0 0 170 100" className="cable-art" aria-hidden="true">
      <Drawing />
    </svg>
  );
}
