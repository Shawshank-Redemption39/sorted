// Food pictures. Every dish and every ingredient Sorted knows has its own photo, all taken the same
// way: from straight above, on the same speckled orange stoneware, nothing beside it.
//  - img/plate/<dish id>.webp: the dish alone on a 26 cm plate (no roti or rice that isn't part of it),
//  - img/ing/<item id>.webp: the ingredient in an 18 cm dish, each at its true size against the others.
// A home's own dish, or a thing typed by hand, has no photo: it gets the empty plate, never a guess.
// Pictures are decoration only: the name is always written beside them.
import { DISH_PICS, ITEM_PICS } from "./pictures";

const BASE = (import.meta.env.BASE_URL ?? "/") + "img/";
// Phones keep a picture for a week: raise this when pictures are redrawn under the same names.
const V = "?v=2";
const PLATES = new Set(DISH_PICS.split(" "));
const INGS = new Set(ITEM_PICS.split(" "));
// Names people type that mean an item we have a picture of.
const ING_ALIASES: Record<string, string> = { chickpea: "kabuli_chana", chickpeas: "kabuli_chana", coriander: "coriander_leaves", dhaniya: "coriander_leaves", eggs: "egg", anda: "egg", aloo: "potato", pyaaz: "onion", pyaz: "onion", tamatar: "tomato", dahi: "curd", palak: "spinach", matar: "green_peas", peas: "green_peas", chawal: "rice", basmati_rice: "rice", toor: "toor_dal", arhar_dal: "toor_dal", mirchi: "green_chilli", adrak: "ginger", lehsun: "garlic", doodh: "milk", nimbu: "lemon", gajar: "carrot", shimla_mirch: "capsicum" };

export const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

/** A catalog dish id, or the dish's name made into one ("Dal tadka" is dal_tadka). */
const dishId = (name: string, id?: string | null) => (id && PLATES.has(id) ? id : slug(name));
export const platePhoto = (name: string, id?: string | null) => (PLATES.has(dishId(name, id)) ? `${BASE}plate/${dishId(name, id)}.webp${V}` : null);
/** The dishes most homes know: these come first where a long list has to start somewhere. */
const KNOWN = new Set(
  "aloo_gobi aloo_matar aloo_paratha chicken_biryani chicken_curry chole curd_rice dal_tadka egg_bhurji egg_curry kanda_poha khichdi lemon_rice masala_dosa masala_omelette mix_veg palak_paneer rajma upma veg_pulao".split(" "),
);
export const wellKnown = (id?: string | null) => Boolean(id && KNOWN.has(id));
/** The name of Sorted's own cut-out for a word, without its address: "onion". */
export function ingKey(idOrName: string): string | null {
  const s = slug(idOrName);
  return INGS.has(s) ? s : ING_ALIASES[s] ?? (INGS.has(s.replace(/s$/, "")) ? s.replace(/s$/, "") : null);
}
export function ingPhoto(idOrName: string): string | null {
  const k = ingKey(idOrName);
  return k ? `${BASE}ing/${k}.webp${V}` : null;
}

/** Marks a picture once it is there, so its shadow (cutout.css) never lies on the page without its plate.
 *  Drawn in the same moment (decoding sync): Safari otherwise shows a floating plate seconds late. */
const markIn = (el: HTMLImageElement) => void (el.dataset.in = "");
const whenIn = {
  ref: (el: HTMLImageElement | null) => {
    if (el?.complete && el.naturalWidth) markIn(el);
  },
  onLoad: (e: { currentTarget: HTMLImageElement }) => markIn(e.currentTarget),
};

/** The dish on its plate, from above. */
export function Plate({ name, id, size = 44 }: { name: string; id?: string | null; size?: number }) {
  const src = platePhoto(name, id) ?? `${BASE}plate/empty.webp${V}`;
  return <img {...whenIn} className="plate plate-img" src={src} width={size} height={size} alt="" aria-hidden="true" loading="lazy" decoding="sync" />;
}

/** How wide a dish's own plate is against a 26 cm dinner plate: roti and rice come on a quarter plate,
 *  raita and chutney in a katori. Beside a main dish they are drawn that much smaller, so nothing on the
 *  page is the wrong size next to its neighbour. */
const SIDE_CM: [RegExp, number][] = [
  [/raita|chutney|kheer/, 13],
  [/^roti$|^plain_rice$|^jeera_rice$|salad/, 18],
];
export const plateScale = (d: { name: string; dish_id?: string | null }) => (SIDE_CM.find(([r]) => r.test(d.dish_id ?? slug(d.name)))?.[1] ?? 26) / 26;

/** A plate beside the main one: never larger than a smaller bowl, so the main dish leads. */
export const sideScale = (d: { name: string; dish_id?: string | null }) => Math.min(plateScale(d), 18 / 26);

/** Up to three plates overlapping, for a meal's dishes; an empty plate when nothing is picked. */
type PlateDish = { name: string; dish_id?: string | null };
export function Plates({ names, dishes, size = 44 }: { names?: string[]; dishes?: PlateDish[]; size?: number }) {
  const list: PlateDish[] = dishes ?? (names ?? []).map((name) => ({ name }));
  if (!list.length) return <span className="plate-empty stone" style={{ width: size, height: size }} aria-hidden="true" />;
  return (
    <span className="plates" aria-hidden="true">
      {list.slice(0, 3).map((d, i) => (
        <Plate key={i} name={d.name} id={d.dish_id} size={i ? Math.round(size * plateScale(d)) : size} />
      ))}
    </span>
  );
}

/** One ingredient in its dish; an empty dish when we have no picture of it. */
export function Ing({ id, name, size = 40 }: { id?: string | null; name: string; size?: number }) {
  const src = (id && ingPhoto(id)) || ingPhoto(name) || `${BASE}plate/empty.webp${V}`;
  return <img {...whenIn} className="ing-img" src={src} width={size} height={size} alt="" aria-hidden="true" loading="lazy" decoding="sync" />;
}
