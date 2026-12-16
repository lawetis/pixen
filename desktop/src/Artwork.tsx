// A continuous pixel-art landscape. Keep the middle of the sky clear for controls.
function Pine({
  x,
  y,
  h,
  color,
}: {
  x: number;
  y: number;
  h: number;
  color: string;
}) {
  return (
    <path
      fill={color}
      transform={`translate(${x} ${y}) scale(${h / 24})`}
      d="M0 0v-3h-5v-2h1v-2h2v-1h-2v-2h1v-2h1v-1h-1v-2h1v-2h1v-3h1v-4h1v4h1v3h1v2h1v2H3v1h1v2h1v2H3v1h2v2h1v2H1v3Z"
    />
  );
}

function Shore({ right = false }: { right?: boolean }) {
  return (
    <g transform={right ? "translate(360 0) scale(-1 1)" : undefined}>
      <path
        fill="#7bc5b3"
        d="M0 81h48v5h15v4h11v2h9v3h10v2h19v2h10v2h9v2h12v2H0Z"
      />
      {Array.from({ length: 56 }, (_, i) => {
        const x = i * 2,
          y = 89 + Math.floor(x * 0.13);
        return (
          <Pine key={i} x={x} y={y} h={4 + ((i * 13) % 7)} color="#7bc5b3" />
        );
      })}
      <path
        fill="#3d9d8a"
        d="M0 74h12v3h8v4h13v4h11v4h9v3h9v2h8v3h10v2h9v3h10v2h12v2h-9v1H0Z"
      />
      {Array.from({ length: 35 }, (_, i) => {
        const x = i * 2.6,
          y = 80 + Math.floor(x * 0.28);
        return (
          <Pine
            key={i}
            x={x}
            y={y}
            h={6 + ((i * 17 + (right ? 3 : 1)) % 9)}
            color={i % 3 ? "#3d9d8a" : "#379582"}
          />
        );
      })}
      <path
        fill="#197969"
        d="M0 90h22v3h14v2h11v3h12v3h14v3h6v2h11v2H73v1H0Z"
      />
      {Array.from({ length: 14 }, (_, i) => (
        <Pine
          key={i}
          x={5 * i}
          y={97 + Math.floor(i * 0.7)}
          h={Math.floor((right ? 1.3 : 1) * (9 + ((i * 19) % 11)))}
          color="#197969"
        />
      ))}
      <path fill="#105653" d="M0 91h21v9h12v3h7v2h9v3h8v2h12v1h-6v1H41v2H0Z" />
      {(right
        ? [
            [0, 105, 64],
            [11, 107, 44],
            [20, 107, 34],
            [29, 107, 42],
            [44, 110, 20],
          ]
        : [
            [0, 106, 56],
            [11, 106, 66],
            [22, 107, 50],
            [34, 107, 32],
            [41, 108, 25],
            [51, 110, 16],
          ]
      ).map(([x, y, h]) => (
        <Pine key={x} x={x} y={y} h={h} color="#105653" />
      ))}
      <path fill="#093f43" d="M0 95h8v7h14v4h7v3h7v2h10v2h10v2H37v2H0Z" />
      <path fill="#54b28c" d="M0 105h12v2h6v2h10v2h6v2H22v-2H11v-2H0Z" />
      <path fill="#9ad468" d="M0 108h8v2h10v2h6v2h-9v-2H5v-1H0Z" />
    </g>
  );
}

export function Artwork() {
  return (
    <svg
      className="landscape"
      aria-hidden="true"
      viewBox="0 0 360 116"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#c2eaf5" />
          <stop offset=".47" stopColor="#e4f6f4" />
          <stop offset=".82" stopColor="#fff9da" />
        </linearGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stopColor="#b9ebd9" />
          <stop offset="1" stopColor="#65c7bf" />
        </linearGradient>
        <path
          id="cloud"
          d="M0 0h7v-2h5v-3h4v-1h4v-4h3v-2h10v2h4v3h2v2h6v2h8v2h5v1H0Z"
        />
        <path id="bird" d="M0 0h2v1h2v1h1V1h2V0h2v1H7v1H6v1H3V2H2V1H0Z" />
      </defs>
      <path fill="url(#sky)" d="M0 0h360v116H0Z" />
      <g fill="#fff" opacity=".83">
        <use href="#cloud" x="-9" y="23" />
        <use href="#cloud" transform="translate(55 33) scale(.6)" />
        <use href="#cloud" x="281" y="39" />
        <use href="#cloud" x="330" y="21" />
        <path d="M12 27h22v1H12Zm78-8h14v1H90Zm165 6h22v1h-22Zm31 17h17v1h-17Z" />
      </g>
      <path
        fill="#ffdc86"
        d="M60 41h8v1h2v2h2v2h1v7h-1v2h-2v2h-2v1h-8v-1h-2v-2h-2v-2h-1v-7h1v-2h2v-2h2Z"
      />
      <path fill="#fffdf2" d="M44 53h19v1H44Zm21-3h14v1H65Z" />
      <g fill="#458088">
        <use href="#bird" x="86" y="39" />
        <use href="#bird" transform="translate(99 33) scale(.65)" />
        <use href="#bird" transform="translate(102 44) scale(.5)" />
        <use href="#bird" transform="translate(275 51) scale(.65)" />
      </g>
      <path
        fill="#b9e1d5"
        d="M0 71h73v-4h7v-4h6v-3h5v4h5v3h4v4h7v4h7v4h5v3h8v3h9v3h8v4h16v3h12v3h14v-1h14v-2h9v-3h8v-3h8v-2h10v-4h12v-3h8v-5h7v-3h7v-4h9v-3h8v6h74v34H0Z"
      />
      <path
        fill="#91d0c9"
        d="M0 66h14v-4h8v-5h5v-4h5v-6h5v-3h5v4h3v4h4v4h3v3h4v4h5v4h6v5h8v-3h5v-4h4v-3h4v3h4v3h4v5h6v4h6v5h6v4h7v3h9v4h16v3h9v2h14v2h24v-2h13v-2h10v-3h11v-3h9v-5h9v-4h8v-3h8v-3h6v-4h6v-4h6v-3h5v-5h3v-4h5v-3h4v4h4v3h4v4h5v-4h5v-5h5v-5h5v-4h5v4h4v4h4v2h5v5h20v44H0Z"
      />
      <path
        fill="#68b8b1"
        d="M40 49v11h-4v7h-6v7h-3v6h-7v10h55v-7h11v-6H71v-5h-7v-4h-6v-5h-7v-5h-6v-6h-2v-3Zm43 25v7h-4v7H58v6h44v-9H98v-5h-5v-3h-4v-5h-3v2Zm208-17v6h-5v8h-7v6h-8v6h-9v4h30v-4h8V70h6V60h-6v-4h-5v-2h-4Zm31-7v7h-6v9h-7v7h-8v9h-9v10h43V70h9v-9h-8v-5h-6v-4Z"
      />
      <path
        fill="#f6fff5"
        d="M21 63v-3h3v-3h3v-4h5v-6h5v-3h5v4h3v4h4v4h3v3h-5v-2h-4v-3h-4v4h-3v-2h-3v3h-5v2h-4v2Zm257 5v-4h5v-5h3v-4h5v-3h4v4h4v3h4v4h-5v-3h-4v-2h-3v4h-5v2h-4v4Zm31-9v-4h4v-5h5v-5h5v-4h5v4h4v4h4v4h-6v-2h-4v-3h-2v5h-4v3h-4v-2h-2v5Z"
      />
      <path fill="url(#water)" d="M0 101h360v15H0Z" />
      {Array.from({ length: 94 }, (_, i) => (
        <rect
          key={i}
          x={25 + ((i * 89) % 309)}
          y={102 + ((i * 41) % 14)}
          width={2 + ((i * 13) % 10)}
          height={i % 2 ? 1 : 0.6}
          fill={i % 4 ? "#eaffea" : "#379f9d"}
          opacity={i % 3 ? 0.65 : 0.36}
        />
      ))}
      <Shore />
      <Shore right />
    </svg>
  );
}

export function Folder() {
  return (
    <svg
      className="folder"
      viewBox="0 0 80 54"
      fill="none"
      aria-hidden="true"
      shapeRendering="crispEdges"
    >
      <path fill="#278364" d="M14 11h3V8h19v3h3v3h23v3h3v29h-3v3H17v-3h-3Z" />
      <path fill="#6ed397" d="M16 12h2v-2h17v3h3v3h23v2h2v24H16Z" />
      <path
        fill="#fff"
        stroke="#427e72"
        strokeWidth="1.5"
        d="M25 23V7h22v4h4v4h4v10Z"
      />
      <path fill="#bdddd0" d="M29 12h12v2H29Zm0 5h19v2H29Z" />
      <path
        fill="#167458"
        d="M11 24h3v-3h52v3h3v8h-1v7h-2v7h-3v3H17v-3h-3v-7h-2v-7h-1Z"
      />
      <path
        fill="#43c884"
        d="M13 25h2v-2h50v2h2v6h-1v7h-2v7h-2v2H18v-2h-2v-7h-2v-7h-1Z"
      />
      <path fill="#9aefb2" d="M15 23h50v2H15Z" />
      <path fill="#26ae76" d="M16 40h48v5h-2v2H18v-2h-2Z" />
      <path
        fill="white"
        d="M38 28h4v3h3v3h3v3h-5v-2h-1v8h-4v-8h-1v2h-5v-3h3v-3h3Z"
      />
      <path fill="#27ae7d" d="M6 6h2v4h4v2H8v4H6v-4H2v-2h4Zm64 5h3v3h-3Z" />
      <path fill="#ffb84a" d="M73 32h2v3h3v2h-3v3h-2v-3h-3v-2h3ZM5 40h3v3H5Z" />
    </svg>
  );
}
