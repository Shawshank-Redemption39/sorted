// The little steel plate beside every dish, drawn the way the approved mockups draw it: a steel
// rim, the food's colour in the middle and a few flecks. The colours come from the dish's name,
// so dal looks like dal and rice like rice. It is decoration only; the dish name is always beside it.
import { useId } from "react";

type Look = { from: string; to: string; flecks: string; kind?: "roti" | "rice" };

const LOOKS: { match: RegExp; look: Look }[] = [
  { match: /roti|chapati|chapatti|phulka|paratha|parantha|naan|puri|poori|thepla|bhakri|kulcha|bhatura/, look: { from: "#E9C58A", to: "#C99857", flecks: "#9A6431", kind: "roti" } },
  { match: /fried rice|pulao|pulav|biryani|khichdi|tehri/, look: { from: "#E07A2E", to: "#B85619", flecks: "#FFF3DF" } },
  { match: /rice|chawal|bhaat|bhat|idli|upma|poha|curd|dahi|raita/, look: { from: "#FBF7EE", to: "#E7DFCC", flecks: "#C9BFA8", kind: "rice" } },
  { match: /kadhi|sambar|sambhar|rasam/, look: { from: "#F2C94C", to: "#D69E1E", flecks: "#3F7D3A" } },
  { match: /rajma|chole|chana|chhole|makhani|masoor|lobia/, look: { from: "#D0582E", to: "#9E3A1A", flecks: "#FFF3DF" } },
  { match: /paneer|kofta|korma|malai|egg|anda/, look: { from: "#F1E4C8", to: "#DCC9A2", flecks: "#C1522F" } },
  { match: /palak|saag|methi|bhindi|beans|lauki|tori|turai|karela|salad|green|cabbage|patta/, look: { from: "#6FA048", to: "#3F7D3A", flecks: "#E8F0D8" } },
  { match: /dal|daal|toor|moong|arhar/, look: { from: "#E8B54A", to: "#B87400", flecks: "#3F7D3A" } },
  { match: /aloo|gobi|potato|baingan|kaddu|sabzi|bhaji|poriyal|fry/, look: { from: "#D9A441", to: "#B07A22", flecks: "#4C8A3A" } },
];
const OTHERS: Look[] = [
  { from: "#E07A2E", to: "#B85619", flecks: "#FFF3DF" },
  { from: "#D9A441", to: "#B07A22", flecks: "#4C8A3A" },
  { from: "#D0582E", to: "#9E3A1A", flecks: "#FFF3DF" },
];

function lookFor(name: string): Look {
  const n = name.toLowerCase();
  const hit = LOOKS.find((l) => l.match.test(n));
  if (hit) return hit.look;
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHERS[h % OTHERS.length]!;
}

export function Plate({ name, size = 44 }: { name: string; size?: number }) {
  const id = useId().replace(/:/g, "");
  const look = lookFor(name);
  return (
    <svg className="plate" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <radialGradient id={`f${id}`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor={look.from} />
          <stop offset="1" stopColor={look.to} />
        </radialGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".45" stopColor="#D9D6CF" />
          <stop offset="1" stopColor="#A9A59C" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill={`url(#s${id})`} />
      {look.kind === "roti" ? (
        <>
          <circle cx="24" cy="24" r="19.5" fill="#F4F2EC" />
          <circle cx="24" cy="24" r="16" fill={`url(#f${id})`} />
          {[[26.8, 17.6], [26.9, 26.7], [30.4, 19.2], [19, 24.6], [29.6, 33.5]].map(([x, y], i) => (
            <ellipse key={i} cx={x} cy={y} rx="2" ry="1.2" fill={look.flecks} opacity=".5" />
          ))}
        </>
      ) : (
        <>
          <circle cx="24" cy="24" r="18.5" fill="#B8B4AB" />
          <circle cx="24" cy="24.6" r="17" fill={`url(#f${id})`} />
          {look.kind === "rice"
            ? [[26.7, 13.3, 104], [36, 23.5, 142], [23.8, 30, 161], [27.5, 28.9, 80], [17.7, 30.4, 130], [24.9, 35, 77], [31.8, 22.4, 128], [15, 21, 40]].map(([x, y, r], i) => (
                <ellipse key={i} cx={x} cy={y} rx="1.7" ry="0.7" fill={i % 3 ? "#fff" : look.flecks} transform={`rotate(${r} ${x} ${y})`} />
              ))
            : [[23.7, 29, 1.1], [26, 18.3, 1.45], [20.3, 28.7, 1.8], [29.8, 25.4, 1.8], [16.5, 21, 1.1]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={look.flecks} opacity=".85" />)}
          <ellipse cx="17" cy="15" rx="6" ry="2.4" fill="#fff" opacity=".22" transform="rotate(-30 17 15)" />
        </>
      )}
    </svg>
  );
}

/** Up to three plates overlapping, for a meal's dishes; an empty dashed circle when nothing is picked. */
export function Plates({ names, size = 44 }: { names: string[]; size?: number }) {
  if (!names.length) return <span className="plate-empty" style={{ width: size, height: size }} aria-hidden="true" />;
  return (
    <span className="plates" aria-hidden="true">
      {names.slice(0, 3).map((n, i) => (
        <Plate key={i} name={n} size={size} />
      ))}
    </span>
  );
}
