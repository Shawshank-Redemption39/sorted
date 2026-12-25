// "It's finished" and "We have it": one tap that shows at once, is saved behind it, and goes back
// with a word when it couldn't be. Finished also puts the thing on the shopping list; We have it
// takes it off again.
import { useCallback, useRef, useState } from "react";
import { rpc, useRefreshFacts, useRefreshKitchen } from "./data";
import { friendlyError } from "./supabase";

export type Said = "out" | "have";

export function useKitchenSay(household: string, onError: (why: string) => void) {
  const refreshFacts = useRefreshFacts();
  const refreshKitchen = useRefreshKitchen();
  const [said, setSaid] = useState<Record<string, Said>>({});
  const taps = useRef<Record<string, number>>({});
  const turn = useRef(Promise.resolve());
  const say = useCallback(
    (x: { key: string; item_id: string | null; name: string }, what: Said) => {
      const tap = (taps.current[x.key] = (taps.current[x.key] ?? 0) + 1);
      const newest = () => taps.current[x.key] === tap;
      setSaid((s) => ({ ...s, [x.key]: what }));
      // In the order they were tapped; one tapped again meanwhile is left to the later tap.
      turn.current = turn.current.then(async () => {
        if (!newest()) return;
        try {
          await rpc("kitchen_say", { p_household: household, p_item: x.item_id, p_name: x.name, p_what: what });
          await Promise.all([refreshFacts(), refreshKitchen()]);
        } catch (e) {
          onError(friendlyError(e));
        }
        // From here the home's own facts say how it is, also when it failed.
        if (newest()) setSaid(({ [x.key]: _gone, ...rest }) => rest);
      });
    },
    [household, refreshFacts, refreshKitchen, onError],
  );
  return { said, say };
}
