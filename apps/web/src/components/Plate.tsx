// Food pictures. Three kinds, all on the same orange stoneware:
//  - a top-down photo of the dish on its plate (img/plate), for the dishes that have one,
//  - an editorial photo of the dish on a table (img/photo), for the big picture on a dish's screen,
//  - an ingredient cut out on its own (img/ing), for the rows of what a dish uses.
// Anything without a photo gets the same stoneware plate, drawn, with the food's colour in the
// middle (chosen from the dish's name, so dal looks like dal and rice like rice). Pictures are
// decoration only: the dish's name is always written beside them.
import { useId } from "react";

const BASE = (import.meta.env.BASE_URL ?? "/") + "img/";
const PLATES = new Set(["aloo_paratha", "chicken_biryani", "chole", "curd_rice", "dal_tadka", "palak_paneer", "rajma"]);
const PHOTOS = new Set([
  "aloo_matar", "aloo_paratha", "chicken_biryani", "chicken_curry", "chole", "curd_rice", "dal_tadka", "egg_bhurji", "egg_curry", "kanda_poha",
  "khichdi", "lemon_rice", "masala_omelette", "mix_veg", "palak_paneer", "rajma", "upma", "veg_pulao", "veg_sandwich",
]);
const INGS = new Set([
  "atta", "butter", "capsicum", "carrot", "chicken", "coriander_leaves", "curd", "egg", "garlic", "ghee", "ginger", "green_chilli", "green_peas",
  "lemon", "milk", "onion", "paneer", "potato", "rajma", "rice", "spinach", "tomato", "toor_dal",
]);
// Names people type that mean an item we have a picture of.
const ING_ALIASES: Record<string, string> = { coriander: "coriander_leaves", dhaniya: "coriander_leaves", eggs: "egg", anda: "egg", aloo: "potato", pyaaz: "onion", pyaz: "onion", tamatar: "tomato", dahi: "curd", palak: "spinach", matar: "green_peas", peas: "green_peas", chawal: "rice", basmati_rice: "rice", toor: "toor_dal", arhar_dal: "toor_dal", mirchi: "green_chilli", adrak: "ginger", lehsun: "garlic", doodh: "milk", nimbu: "lemon", gajar: "carrot", shimla_mirch: "capsicum" };

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

/** A catalog dish id, or the dish's name made into one ("Dal tadka" is dal_tadka). */
const dishId = (name: string, id?: string | null) => (id && (PLATES.has(id) || PHOTOS.has(id)) ? id : slug(name));
export const platePhoto = (name: string, id?: string | null) => (PLATES.has(dishId(name, id)) ? `${BASE}plate/${dishId(name, id)}.webp` : null);
export const tablePhoto = (name: string, id?: string | null) => (PHOTOS.has(dishId(name, id)) ? `${BASE}photo/${dishId(name, id)}.webp` : null);
export function ingPhoto(idOrName: string): string | null {
  const s = slug(idOrName);
  const k = INGS.has(s) ? s : ING_ALIASES[s] ?? (INGS.has(s.replace(/s$/, "")) ? s.replace(/s$/, "") : null);
  return k ? `${BASE}ing/${k}.webp` : null;
}

type Look = { from: string; to: string; flecks: string; kind?: "roti" | "rice" };

const LOOKS: { match: RegExp; look: Look }[] = [
  { match: /roti|chapati|chapatti|phulka|paratha|parantha|naan|puri|poori|thepla|bhakri|kulcha|bhatura/, look: { from: "#EDCB8E", to: "#C99857", flecks: "#8F5A2B", kind: "roti" } },
  { match: /fried rice|pulao|pulav|biryani|khichdi|tehri/, look: { from: "#EBA04F", to: "#C8742C", flecks: "#FFF3DF" } },
  { match: /rice|chawal|bhaat|bhat|idli|upma|poha|curd|dahi|raita/, look: { from: "#FFFDF6", to: "#EDE5D2", flecks: "#C9BFA8", kind: "rice" } },
  { match: /kadhi|sambar|sambhar|rasam/, look: { from: "#F4CF5A", to: "#D9A12A", flecks: "#476343" } },
  { match: /rajma|chole|chana|chhole|makhani|masoor|lobia/, look: { from: "#A9432A", to: "#6E2414", flecks: "#F7E7CF" } },
  { match: /paneer|kofta|korma|malai|egg|anda/, look: { from: "#F6E9CB", to: "#E2CD9F", flecks: "#B5532F" } },
  { match: /palak|saag|methi|bhindi|beans|lauki|tori|turai|karela|salad|green|cabbage|patta/, look: { from: "#6F9A4A", to: "#3F6235", flecks: "#EAF1DA" } },
  { match: /dal|daal|toor|moong|arhar/, look: { from: "#F0BE4E", to: "#C98714", flecks: "#476343" } },
  { match: /aloo|gobi|potato|baingan|kaddu|sabzi|bhaji|poriyal|fry/, look: { from: "#E2AE48", to: "#B9812A", flecks: "#4E7A3A" } },
];
const OTHERS: Look[] = [
  { from: "#EBA04F", to: "#C8742C", flecks: "#FFF3DF" },
  { from: "#E2AE48", to: "#B9812A", flecks: "#4E7A3A" },
  { from: "#A9432A", to: "#6E2414", flecks: "#F7E7CF" },
];

function lookFor(name: string): Look {
  const n = name.toLowerCase();
  const hit = LOOKS.find((l) => l.match.test(n));
  if (hit) return hit.look;
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHERS[h % OTHERS.length]!;
}

// Speckles in the glaze, fixed so the same plate always looks the same.
const SPECKS = [[9, 14], [14, 7], [22, 4.6], [31, 6], [38, 11], [42.5, 19], [43, 29], [39, 37], [31, 42.6], [21, 43.4], [12, 39], [6, 31], [5.4, 22], [17, 10.5], [36, 15.5], [40, 33.5], [26, 43], [8.6, 26]];

/** The orange stoneware plate with food on it: the dish's own photo if there is one, else drawn. */
export function Plate({ name, id, size = 44, ings }: { name: string; id?: string | null; size?: number; ings?: (string | null | undefined)[] }) {
  const src = platePhoto(name, id);
  if (src) return <img className="plate plate-img" src={src} width={size} height={size} alt="" aria-hidden="true" loading="lazy" decoding="async" />;
  // Next best: the stoneware plate with the dish's ingredient cut-outs on it (below). A table photo
  // set into the rim is the last resort: it shows bowls on a table, which never looks like one plate.
  const tops = [...new Set((ings ?? []).map((i) => (i ? ingPhoto(i) : null)).filter((x): x is string => !!x))].slice(0, 3);
  if (tops.length) return <ThaliPlate size={size} tops={tops} />;
  const photo = tablePhoto(name, id);
  if (photo)
    return (
      <span className="plate plate-photo" style={{ width: size, height: size }} aria-hidden="true">
        <img src={photo} alt="" loading="lazy" decoding="async" />
      </span>
    );
  // With no photos at all, the plate is drawn.
  return <DrawnPlate name={name} size={size} />;
}

// Where the cut-outs sit on a thali plate: centre x and y, and width, as % of the plate.
const THALI: Record<number, [number, number, number][]> = {
  1: [[50, 50, 58]],
  2: [[35, 40, 44], [64, 60, 44]],
  3: [[32, 36, 40], [68, 38, 38], [50, 70, 42]],
};

function ThaliPlate({ size, tops }: { size: number; tops: string[] }) {
  return (
    <span className="plate thali" style={{ width: size, height: size }} aria-hidden="true">
      {tops.map((src, i) => {
        const [x, y, w] = THALI[tops.length]![i]!;
        return <img key={src} src={src} alt="" loading="lazy" decoding="async" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%` }} />;
      })}
    </span>
  );
}

function DrawnPlate({ name, size }: { name: string; size: number }) {
  const uid = useId().replace(/:/g, "");
  const look = lookFor(name);
  return (
    <svg className="plate" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <radialGradient id={`g${uid}`} cx="45%" cy="40%" r="62%">
          <stop offset="0" stopColor="#C8693F" />
          <stop offset=".72" stopColor="#B5532F" />
          <stop offset=".86" stopColor="#CB7149" />
          <stop offset="1" stopColor="#93401F" />
        </radialGradient>
        <radialGradient id={`w${uid}`} cx="50%" cy="46%" r="55%">
          <stop offset="0" stopColor="#BE5C36" />
          <stop offset=".85" stopColor="#A94A27" />
          <stop offset="1" stopColor="#8A3A1C" />
        </radialGradient>
        <radialGradient id={`f${uid}`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor={look.from} />
          <stop offset="1" stopColor={look.to} />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="23" fill={`url(#g${uid})`} />
      {SPECKS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 3 ? 0.42 : 0.6} fill="#5A2410" opacity=".35" />
      ))}
      <circle cx="24" cy="24" r="16.8" fill={`url(#w${uid})`} />
      {look.kind === "roti" ? (
        <>
          <circle cx="24" cy="24.4" r="14.2" fill={`url(#f${uid})`} />
          {[[26.8, 18.6], [27.9, 27.7], [30.4, 21.2], [19.4, 24.6], [23, 31.5], [20.5, 18.5]].map(([x, y], i) => (
            <ellipse key={i} cx={x} cy={y} rx="1.9" ry="1.1" fill={look.flecks} opacity=".45" />
          ))}
        </>
      ) : (
        <>
          <circle cx="24" cy="24.6" r="14.6" fill={`url(#f${uid})`} />
          {look.kind === "rice"
            ? [[26.7, 15.3, 104], [34, 23.5, 142], [23.8, 30, 161], [27.5, 26.9, 80], [17.7, 28.4, 130], [24.9, 34, 77], [31.8, 29.4, 128], [16, 21, 40], [21, 18, 15]].map(([x, y, r], i) => (
                <ellipse key={i} cx={x} cy={y} rx="1.6" ry="0.65" fill={i % 3 ? "#fff" : look.flecks} transform={`rotate(${r} ${x} ${y})`} />
              ))
            : [[23.7, 29, 1.1], [26, 19.3, 1.4], [20.3, 27.7, 1.7], [29.8, 25.4, 1.7], [17.5, 21, 1.1], [30, 31, 0.9]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill={look.flecks} opacity=".85" />)}
        </>
      )}
      <ellipse cx="15.5" cy="12.5" rx="7" ry="2.2" fill="#fff" opacity=".16" transform="rotate(-38 15.5 12.5)" />
    </svg>
  );
}

/** Up to three plates overlapping, for a meal's dishes; an empty dashed circle when nothing is picked. */
type PlateDish = { name: string; dish_id?: string | null; ingredients?: { item_id: string | null; name: string }[] };
export function Plates({ names, dishes, size = 44 }: { names?: string[]; dishes?: PlateDish[]; size?: number }) {
  const list: PlateDish[] = dishes ?? (names ?? []).map((name) => ({ name }));
  if (!list.length) return <span className="plate-empty stone" style={{ width: size, height: size }} aria-hidden="true" />;
  return (
    <span className="plates" aria-hidden="true">
      {list.slice(0, 3).map((d, i) => (
        <Plate key={i} name={d.name} id={d.dish_id} ings={(d.ingredients ?? []).map((x) => x.item_id ?? x.name)} size={size} />
      ))}
    </span>
  );
}

/** The big picture at the top of a dish: the table photo if there is one, else the plate floating
 *  over the page with what goes into it scattered round. */
export function DishHero({ name, id, items }: { name: string; id?: string | null; items: string[] }) {
  const photo = tablePhoto(name, id);
  if (photo) {
    return (
      <div className="dish-hero photo">
        <img src={photo} alt="" aria-hidden="true" decoding="async" />
      </div>
    );
  }
  const around = items.map((i) => ingPhoto(i)).filter((x): x is string => !!x).slice(0, 4);
  const spots = [
    [12, 22, 21, -8],
    [84, 18, 19, 12],
    [86, 78, 22, -14],
    [14, 80, 18, 9],
  ];
  return (
    <div className="dish-hero drawn" aria-hidden="true">
      <div className="float">
        <Plate name={name} id={id} size={220} />
      </div>
      {around.map((src, i) => (
        <img key={src} className="bit" src={src} alt="" style={{ left: `${spots[i]![0]}%`, top: `${spots[i]![1]}%`, width: `${spots[i]![2]}%`, rotate: `${spots[i]![3]}deg`, animationDelay: `${-i * 1.3}s` }} />
      ))}
    </div>
  );
}

/** One ingredient: its cut-out photo, else a small empty stoneware dish. No letter: the name beside
 *  it may be in another language than the one the letter would come from (Gobi is not "C"). */
// Loose produce was photographed on its own; it sits in a drawn stoneware dish like everything else.
const LOOSE = new Set(["capsicum", "carrot", "garlic", "ginger", "lemon", "spinach", "tomato"]);

export function Ing({ id, name, size = 40 }: { id?: string | null; name: string; size?: number }) {
  const src = (id && ingPhoto(id)) || ingPhoto(name);
  if (src && LOOSE.has(src.split("/").pop()!.replace(".webp", "")))
    return (
      <span className="ing-dish loose" style={{ width: size, height: size }} aria-hidden="true">
        <img src={src} alt="" loading="lazy" decoding="async" />
      </span>
    );
  if (src) return <img className="ing-img" src={src} width={size} height={size} alt="" aria-hidden="true" loading="lazy" decoding="async" />;
  return <span className="ing-dish" style={{ width: size, height: size }} aria-hidden="true" />;
}
