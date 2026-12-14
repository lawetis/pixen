/** Pixel sprites composed on a 100 × 66 landscape grid. */
function Pine({
  x,
  y,
  s = 1,
  color,
}: {
  x: number;
  y: number;
  s?: number;
  color: string;
}) {
  return (
    <path
      fill={color}
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 0h1v3h1v3h1v2h1v2H2v2h2v2h1v2H3v1h1v2h2v2H1v3H0v-3h-5v-2h2v-2h1v-1h-2v-2h1v-2h2v-2h-2V8h1V6h1V3h1Z"
    />
  );
}
function Landscape() {
  return (
    <svg viewBox="0 0 100 66" shapeRendering="crispEdges">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#89d2e1" />
          <stop offset=".54" stopColor="#e0f4d5" />
          <stop offset="1" stopColor="#fff4cc" />
        </linearGradient>
        <linearGradient id="lake" x2="0" y2="1">
          <stop stopColor="#c1ece6" />
          <stop offset="1" stopColor="#54b3ab" />
        </linearGradient>
      </defs>
      <rect width="100" height="66" fill="url(#sky)" />
      <path
        fill="#fffbc9"
        d="M66 8h5v1h2v2h1v2h1v5h-1v2h-1v2h-2v1h-5v-1h-2v-2h-1v-2h-1v-5h1v-2h1V9h2Z"
      />
      <path
        fill="#ffffec"
        d="M0 11h8v-1h3V8h4V5h7v1h2v3h5v2h8v1h5v1H0ZM75 20h7v-2h4v-3h5v-3h7v2h2v8H75ZM38 17h7v-1h5v2H38Z"
      />
      <path
        fill="#81c1b2"
        d="M0 28h12v-3h4v-4h5v-3h4v3h4v3h4v3h5v3h6v-3h6v-3h3v-2h4v2h4v4h5v3h4v-3h5v-2h3v-2h4v3h4v2h3v3h11v19H0Z"
      />
      <path
        fill="#62a798"
        d="M0 32h13v-1h9v-3h5v-4h4v-3h3v-3h4v-3h3v3h3v2h3v3h3v3h3v4h5v3h4v2h10v-3h4v-2h6v-4h5v-2h5v-3h8v29H0Z"
      />
      <path
        fill="#f3fada"
        d="M22 32h3v-4h3v-4h3v-3h3v-3h4v-3h3v3h3v2h3v3h3v4h-3v-2h-3v-2h-3v-2h-2v4h-3v3h-2v-3h-2v3h-3v2h-3v2Z"
      />
      <path
        fill="#9ad4af"
        d="M18 38h4v-4h5v-2h6v-2h4v-3h2v-4h2v6h-2v4h3v3h4v2h7v4H18Z"
      />
      <path
        fill="#408f7f"
        d="M0 23h7v3h6v3h5v2h6v3h5v3h8v2h6v2h9v-1h7v-2h6v-3h7v-1h6v-2h6v-2h8v-4h8v24H0Z"
      />
      <rect y="46" width="100" height="20" fill="url(#lake)" />
      {Array.from({ length: 50 }, (_, i) => (
        <rect
          key={i}
          x={(i * 23) % 97}
          y={47 + ((i * 17) % 19)}
          width={2 + (i % 10)}
          height="1"
          fill={i % 3 ? "#e2ffda" : "#4baba1"}
          opacity={i % 3 ? 0.65 : 0.55}
        />
      ))}
      <path
        fill="#257561"
        d="M0 32h10v4h8v2h6v2h4v1h5v2h5v2h8v2h-7v1h-8v2h-9v1H0ZM100 32H87v4h-6v4h-8v2h-6v2h-5v2h-5v1h10v1h6v2h27Z"
      />
      {Array.from({ length: 42 }, (_, i) => {
        const j = i % 21,
          x = i < 21 ? j * 2 : 100 - j * 2,
          s = 0.17 + (21 - j) * 0.019 + ((i * 7) % 5) * 0.07;
        return (
          <Pine
            key={i}
            x={x}
            y={46 - 24 * s}
            s={s}
            color={i % 2 ? "#267361" : "#1e6d5e"}
          />
        );
      })}
      <path
        fill="#104f47"
        d="M0 43h7v6h8v2h6v2h9v2H20v2H9v3H0ZM100 42H89v6h-6v3h-5v2h-7v1h8v2h13v3h8Z"
      />
      {[
        [1, 12, 1.8],
        [6, 27, 1],
        [12, 19, 1.4],
        [19, 33, 0.85],
        [24, 40, 0.6],
        [98, 10, 1.9],
        [91, 23, 1.3],
        [86, 33, 0.8],
        [81, 30, 0.94],
        [75, 39, 0.55],
      ].map(([x, y, s]) => (
        <Pine key={x} x={x} y={y} s={s} color="#104f47" />
      ))}
      <path
        fill="#103e36"
        d="M0 51h6v4h4v2h4v3h5v1h5v2h3v1h9v2H0ZM100 49H89v8h-6v3h-4v2h-6v2h-6v2h33Z"
      />
      <path
        fill="#b1dc66"
        d="M4 58h5v1h4v2h5v1h4v1h4v1H16v-2H9v-2H4ZM75 63h5v-2h4v-2h7v1h-5v2h-4v2h-7Z"
      />
      <path
        fill="#307970"
        d="M49 10h2v1h2v-1h2V9h1v2h-2v1h-3v-1h-2ZM56 6h2v1h1V6h2v1h-1v1h-3V7h-1Z"
      />
    </svg>
  );
}

export function Artwork() {
  return (
    <div className="artwork" aria-hidden>
      <svg className="sparkles" viewBox="0 0 300 180" fill="none">
        <g stroke="#34a96c" strokeWidth="2.6">
          <path d="M28 95h12m-6-6v12M243 26h12m-6-6v12" />
        </g>
        <path fill="#93d9b4" d="M53 37h6v6h-6zM268 89h5v5h-5zM61 137h5v5h-5z" />
        <path fill="#32ad68" d="M33 66h4v4h-4zM74 17h4v4h-4zM229 153h5v5h-5z" />
      </svg>
      <div className="photo back"></div>
      <div className="photo front">
        <Landscape />
      </div>
      <svg className="pointer" viewBox="0 0 42 46">
        <path
          stroke="#fff"
          strokeLinejoin="round"
          strokeWidth="2.6"
          fill="#172c26"
          d="M3 3l34 19-14 3 9 14-7 4-9-15-10 10Z"
        />
      </svg>
    </div>
  );
}

export function ScanArt() {
  return (
    <svg width="96" height="84" viewBox="0 0 96 84" fill="none" aria-hidden>
      <rect
        x="25"
        y="14"
        width="43"
        height="55"
        rx="6"
        fill="#f4f6f5"
        stroke="#ced6d1"
        transform="rotate(-9 46 42)"
      />
      <rect
        x="28"
        y="14"
        width="43"
        height="55"
        rx="6"
        fill="white"
        stroke="#c6d0cb"
        strokeWidth="1.5"
      />
      <path
        d="M37 26H52M37 32H62M37 51H62M37 57H55"
        stroke="#d2dad6"
        strokeWidth="2.7"
        strokeLinecap="round"
      />
      <path
        d="M15 30v-8q0-4 4-4h5m50 0h5q4 0 4 4v8m0 24v8q0 4-4 4h-5m-50 0h-5q-4 0-4-4v-8"
        stroke="#afbeb6"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path d="M22 37h54v10H22z" fill="#d6f5e1" />
      <path
        d="M15 42h68"
        stroke="#45b478"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
