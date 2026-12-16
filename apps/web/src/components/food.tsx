// Food art drawn in code: a steel katori for every dish, a dabba jar for every stock level.
// No stock photos, no AI images: every dish gets a bowl coloured like the food in it,
// so a menu reads at a glance (yellow dal, green palak, red rajma) in any language.
import type { Level } from "../lib/engines";

type Kind = "bowl" | "bread" | "rice";
interface Look {
  kind: Kind;
  base: string; // main colour of the food
  deep: string; // darker edge of the food
  garnish: string; // dots on top
}

const L = {
  dal: { kind: "bowl", base: "#F2B53A", deep: "#D98E16", garnish: "#3F7D3A" },
  kadhi: { kind: "bowl", base: "#F4CC5E", deep: "#DDA531", garnish: "#9A3B1E" },
  green: { kind: "bowl", base: "#5C8A3A", deep: "#3E6A27", garnish: "#F3EBD7" },
  sabzi: { kind: "bowl", base: "#D9A441", deep: "#B07A22", garnish: "#4C8A3A" },
  red: { kind: "bowl", base: "#C1522F", deep: "#93361C", garnish: "#F3EBD7" },
  brown: { kind: "bowl", base: "#8A4B2A", deep: "#64321A", garnish: "#E9C46A" },
  orange: { kind: "bowl", base: "#E07A2E", deep: "#B85619", garnish: "#FFF3DF" },
  cream: { kind: "bowl", base: "#F1E4C8", deep: "#DCC9A2", garnish: "#C1522F" },
  white: { kind: "rice", base: "#FBF7EE", deep: "#E7DFCC", garnish: "#C9BFA8" },
  pulao: { kind: "rice", base: "#F6E7BF", deep: "#E2C987", garnish: "#5E9B3E" },
  biryani: { kind: "rice", base: "#F3D28A", deep: "#E0A548", garnish: "#B8461F" },
  lemon: { kind: "rice", base: "#F5D44E", deep: "#E1B51F", garnish: "#3F7D3A" },
  bread: { kind: "bread", base: "#E9C58A", deep: "#C99857", garnish: "#9A6431" },
  dosa: { kind: "bread", base: "#E6B467", deep: "#C88A35", garnish: "#9A5A22" },
  sweet: { kind: "bowl", base: "#F6E3B5", deep: "#E4C887", garnish: "#B5651D" },
} satisfies Record<string, Look>;

// First match wins, so specific words come before general ones.
const RULES: [RegExp, Look][] = [
  [/kheer|halwa/, L.sweet],
  [/biryani/, L.biryani],
  [/lemon rice|tomato rice|masale bhaat|bisi bele/, L.lemon],
  [/pulao|fried rice|khichdi|pongal/, L.pulao],
  [/curd rice|steamed rice|jeera rice|varan bhaat|rice$/, L.white],
  [/dosa|uttapam|chilla|cheela|thalipeeth|handvo|omelette/, L.dosa],
  [/roti|paratha|thepla|bhakri|bhature|luchi|pav|sandwich|toast/, L.bread],
  [/palak|saag|methi|sarson|bhindi|bhinda|karela|lauki|turai|tindora|beans|poriyal|salad|sprouts|avial|matki|moong dal chilla/, L.green],
  [/butter chicken|chettinad|kolambi|malaikari|tikka|makhani|shahi/, L.orange],
  [/rajma|tameta|tomato|rasam|sambar|pav bhaji|misal|curry|jhol|roast|masala$|kosha|mangsho|pasta|usal/, L.red],
  [/chole|mutton|baingan|bharta|vangi|begun|mushroom|soya|posto|bhurji/, L.brown],
  [/paneer|raita|idli|coconut|malai|shukto|upma|vermicelli|oats|noodles|sabudana|chivda|pithla|zunka/, L.cream],
  [/kadhi|dhokla|khaman|besan/, L.kadhi],
  [/dal|amti|varan|dhokli|musur|cholar/, L.dal],
  [/aloo|bataka|batata|gobi|kobi|cabbage|mix veg|labra|undhiyu|gajar|ringan|bhaji|urulai|poha/, L.sabzi],
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function dishLook(name: string): Look {
  const n = name.toLowerCase();
  return RULES.find(([re]) => re.test(n))?.[1] ?? L.sabzi;
}

/** The colour a dish is known by, for small accents next to it. */
export function dishColour(name: string): string {
  return dishLook(name).base;
}

/** A steel katori (or a plate for breads) seen from above, filled like the dish. */
export function Katori({ name, size = 48 }: { name: string; size?: number }) {
  const look = dishLook(name);
  const h = hash(name);
  const id = `k${h.toString(36)}`;
  // Garnish dots placed by the dish name, so the same dish always looks the same.
  const dots = Array.from({ length: look.kind === "rice" ? 9 : 5 }, (_, i) => {
    const a = ((h >> (i * 3)) % 360) * (Math.PI / 180) + i * 1.7;
    const r = 4 + ((h >> (i * 2 + 1)) % 9);
    return { x: 24 + Math.cos(a) * r, y: 24 + Math.sin(a) * r, s: look.kind === "rice" ? 0.9 : 1.1 + ((h >> i) % 3) * 0.35 };
  });
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="katori">
      <defs>
        <radialGradient id={`${id}f`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor={look.base} />
          <stop offset="1" stopColor={look.deep} />
        </radialGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.45" stopColor="#D9D6CF" />
          <stop offset="1" stopColor="#A9A59C" />
        </linearGradient>
      </defs>
      {look.kind === "bread" ? (
        <>
          <circle cx="24" cy="24" r="22" fill={`url(#${id}s)`} />
          <circle cx="24" cy="24" r="19.5" fill="#F4F2EC" />
          <circle cx="24" cy="24" r="16" fill={`url(#${id}f)`} />
          {dots.map((d, i) => (
            <ellipse key={i} cx={d.x} cy={d.y} rx={d.s * 1.6} ry={d.s} fill={look.garnish} opacity="0.55" transform={`rotate(${(h >> i) % 180} ${d.x} ${d.y})`} />
          ))}
        </>
      ) : (
        <>
          <circle cx="24" cy="24" r="22" fill={`url(#${id}s)`} />
          <circle cx="24" cy="24" r="18.5" fill="#B8B4AB" />
          <circle cx="24" cy="24.6" r="17" fill={`url(#${id}f)`} />
          {dots.map((d, i) =>
            look.kind === "rice" ? (
              <ellipse key={i} cx={d.x} cy={d.y} rx="1.7" ry="0.7" fill={i % 3 === 0 ? look.garnish : "#FFFFFF"} opacity="0.9" transform={`rotate(${(h >> i) % 180} ${d.x} ${d.y})`} />
            ) : (
              <circle key={i} cx={d.x} cy={d.y} r={d.s} fill={look.garnish} opacity="0.85" />
            ),
          )}
          <ellipse cx="17" cy="15" rx="6" ry="2.4" fill="#FFFFFF" opacity="0.22" transform="rotate(-30 17 15)" />
        </>
      )}
    </svg>
  );
}

/** Up to four katoris overlapping, like a thali. */
export function Thali({ names, size = 44 }: { names: string[]; size?: number }) {
  if (!names.length) return <EmptyKatori size={size} />;
  return (
    <span className="thali" style={{ width: size + (Math.min(names.length, 4) - 1) * size * 0.55, height: size }}>
      {names.slice(0, 4).map((n, i) => (
        <span key={n + i} style={{ left: i * size * 0.55, zIndex: 10 - i }}>
          <Katori name={n} size={size} />
        </span>
      ))}
    </span>
  );
}

export function EmptyKatori({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="katori empty">
      <circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3.5" />
    </svg>
  );
}

const FILL: Record<Level, number> = { plenty: 0.86, some: 0.58, running_out: 0.26, out: 0 };

/** A small dabba jar filled to the stock level: readable without words. */
export function Jar({ level, size = 30 }: { level: Level | null; size?: number }) {
  const f = level ? FILL[level] : 0;
  const top = 9;
  const bottom = 37;
  const y = bottom - (bottom - top) * f;
  return (
    <svg width={size * 0.8} height={size} viewBox="0 0 32 40" aria-hidden="true" className={`jar ${level ?? "none"}`}>
      <rect x="7" y="1.5" width="18" height="5" rx="2" className="jar-lid" />
      <path d="M6 8h20v27a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V8Z" className="jar-glass" />
      {f > 0 && <path d={`M7 ${y}h18v${35 - y + 2}a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V${y}Z`} className="jar-fill" />}
    </svg>
  );
}
