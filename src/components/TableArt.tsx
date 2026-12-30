import React from 'react';

// Angka acak tetap, supaya gambar selalu sama di setiap render.
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** Bentuk organik halus di sekitar titik (0,0). */
function blob(radius: number, wobble: number, points: number, seed: number) {
  const random = seeded(seed);
  const ring = Array.from({ length: points }, (_, i) => {
    const angle = (i / points) * Math.PI * 2;
    const r = radius + (random() - 0.5) * 2 * wobble;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  });
  const middle = (a: number[], b: number[]) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  return `M${middle(ring[points - 1], ring[0])}${ring
    .map((p, i) => `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${middle(p, ring[(i + 1) % points])}`)
    .join('')}Z`;
}

const RICE = blob(152, 13, 18, 41);
const EGG = blob(74, 13, 9, 12);

const random = seeded(77);
const GRAINS = Array.from({ length: 230 }, () => {
  const angle = random() * Math.PI * 2;
  const distance = Math.sqrt(random()) * 140;
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    turn: random() * 180,
    fill: ['#FFD089', '#F6A63C', '#C9680F', '#FFE2B3'][Math.floor(random() * 4)],
  };
});
const TOPPINGS = Array.from({ length: 26 }, (_, i) => {
  const angle = random() * Math.PI * 2;
  const distance = 45 + random() * 88;
  return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, turn: random() * 180, chili: i % 3 === 0 };
});

const SHADOW = 'rgb(24 24 27 / 0.22)';

function Leaf({ x, y, turn, size = 1 }: { x: number; y: number; turn: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`}>
      <path d="M0 0C10 -26 42 -30 66 0C42 30 10 26 0 0Z" fill="#2F9E5B" />
      <path d="M-8 0H56M18 0L30 -12M18 0L30 12M34 0L45 -9M34 0L45 9" stroke="#1F7A43" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </g>
  );
}

function Cucumber({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="33" fill="#2F9E5B" />
      <circle r="28" fill="#DDF3C4" />
      <circle r="17" fill="#C4E8A1" />
      {[0, 60, 120, 180, 240, 300].map(turn => (
        <ellipse key={turn} cx="0" cy="-11" rx="2.2" ry="4.6" fill="#F7FCEB" transform={`rotate(${turn})`} />
      ))}
    </g>
  );
}

/** Ilustrasi hidangan dari atas dengan warna logo Ngolab, untuk bidang berlatar hitam. */
export default function TableArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="150 235 640 520"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
      className={className}
    >

      {/* Es teh lemon */}
      <g className="art-in" style={{ animationDelay: '160ms' }}>
        <g transform="translate(236 316)">
          <circle cx="9" cy="13" r="72" fill={SHADOW} />
          <circle r="72" fill="#F4F4F5" />
          <circle r="62" fill="#8F3B06" />
          <circle r="62" fill="none" stroke="#C4611A" strokeWidth="7" />
          {[[-24, -20, 14], [16, -28, 48], [-20, 24, 62]].map(([x, y, turn]) => (
            <rect key={turn} x={-16} y={-16} width="32" height="32" rx="7" fill="#FFE9D2" opacity="0.62" transform={`translate(${x} ${y}) rotate(${turn})`} />
          ))}
          <g transform="translate(24 20)">
            <circle r="28" fill="#FFC21A" />
            <circle r="23" fill="#FFF1B8" />
            {[0, 60, 120, 180, 240, 300].map(turn => <path key={turn} d="M0 -3L-8 -18Q0 -23 8 -18Z" fill="#FFD54A" transform={`rotate(${turn})`} />)}
          </g>
          <rect x="-7" y="-104" width="13" height="104" rx="6.5" fill="#F4F4F5" transform="rotate(-38)" />
        </g>
      </g>

      {/* Nasi goreng */}
      <g className="art-in">
        <g transform="translate(428 530)">
          <circle cx="13" cy="19" r="226" fill={SHADOW} />
          <circle r="226" fill="#FF6D00" />
          <circle r="208" fill="none" stroke="#FFAB66" strokeWidth="3" />
          <path d={RICE} fill="#E8871E" />
          {GRAINS.map((grain, i) => (
            <rect key={i} x="-7" y="-2.6" width="14" height="5.2" rx="2.6" fill={grain.fill} transform={`translate(${grain.x.toFixed(1)} ${grain.y.toFixed(1)}) rotate(${grain.turn.toFixed(0)})`} />
          ))}
          {TOPPINGS.map((topping, i) => (
            <g key={i} transform={`translate(${topping.x.toFixed(1)} ${topping.y.toFixed(1)}) rotate(${topping.turn.toFixed(0)})`}>
              {topping.chili
                ? <circle r="6.5" fill="none" stroke="#D92D20" strokeWidth="5" />
                : <rect x="-8" y="-3.5" width="16" height="7" rx="2" fill="#2F9E5B" />}
            </g>
          ))}
          <Cucumber x={112} y={92} />
          <Cucumber x={74} y={124} />
          <Cucumber x={138} y={48} />
          <g transform="translate(-34 -30)">
            <path d={EGG} fill="#C9680F" transform="translate(4 7)" />
            <path d={EGG} fill="#FFFDF8" />
            <circle cx="5" cy="3" r="31" fill="#FFB300" />
            <ellipse cx="-5" cy="-8" rx="10" ry="6" fill="#FFE08A" transform="rotate(-30 -5 -8)" />
          </g>
          <Leaf x={-128} y={86} turn={-32} size={0.95} />
          <Leaf x={-120} y={92} turn={18} size={0.8} />
        </g>
      </g>

      {/* Kopi dengan lambang logo di permukaannya */}
      <g className="art-in" style={{ animationDelay: '240ms' }}>
        <g transform="translate(676 330)">
          <circle cx="9" cy="14" r="102" fill={SHADOW} />
          <circle r="102" fill="#0053B8" />
          <circle r="80" fill="none" stroke="#8DB4E8" strokeWidth="3" />
          <rect x="52" y="-13" width="50" height="26" rx="12" fill="#FFFDF8" transform="rotate(38)" />
          <circle r="67" fill="#FFFDF8" />
          <circle r="56" fill="#4A2412" />
          <g className="mark-turn" fill="#F3D3AE">
            <circle r="33" fill="none" stroke="#F3D3AE" strokeWidth="7" />
            <g transform="rotate(45)">
              <rect x="-20" y="-7" width="40" height="14" />
              <rect x="-7" y="-20" width="14" height="40" />
            </g>
          </g>
        </g>
      </g>

      {/* Pesanan masuk di HP */}

      <Leaf x={520} y={262} turn={-28} />
      {[[398, 262], [424, 246], [600, 470]].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="8" fill="none" stroke="#D92D20" strokeWidth="6" />
      ))}
    </svg>
  );
}
