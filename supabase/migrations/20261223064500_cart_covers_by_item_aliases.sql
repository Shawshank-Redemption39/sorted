-- A bought item should leave the shopping list even when Zepto sold it under a
-- different name. Okra is "Lady Finger" on Zepto; a family searched that, added
-- it, paid, and the "Okra" row stayed on the list with the Groceries "1" badge,
-- because the cart line was named "Lady Finger" and carried no catalog item id,
-- so nothing tied it back to the "Okra" row.
--
-- This widens private.cart_line_covers: when the list row is a catalog item, a
-- cart line also covers it if any of that item's names (its main name or any of
-- its other-language / synonym names, e.g. okra / bhindi / lady finger) shows up
-- as a whole word in the line's wanted text or Zepto product name. The matcher
-- now reads public.items, so it is stable rather than immutable.
--
-- One place fixes everything that uses it: the Groceries list box and tab badge
-- (home_facts_core's in_cart / ordered) and the mark-bought step on payment
-- (zepto_srv_order_status). Whole-word matching and the length >= 3 guard are
-- kept, so short or partial names can't cover the wrong thing.

create or replace function private.cart_line_covers(l public.zepto_cart_lines, s public.shopping_items)
returns boolean language sql stable set search_path = ''
as $$
  select l.list_row = s.id
      or (l.list_row is null and s.bought_at is null and (
            (l.item_id is not null and l.item_id = s.item_id)
            or lower(trim(coalesce(l.wanted, ''))) = lower(trim(s.name))
            -- A pack picked by hand is named by Zepto ("Fresh Okra (Bhindi) 250 g"): the row's name as a whole word.
            or (length(trim(s.name)) >= 3
                and coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(s.name), '([^[:alnum:] ])', '\\\1', 'g') || '\M'))
            -- Or any of the catalog item's names (okra / bhindi / lady finger …) as a whole word.
            or (s.item_id is not null and exists (
                  select 1
                  from public.items i,
                       unnest(array[i.name] || i.names) as nm(n)
                  where i.id = s.item_id
                    and length(trim(nm.n)) >= 3
                    and coalesce(l.wanted, l.product_name) ~* ('\m' || regexp_replace(trim(nm.n), '([^[:alnum:] ])', '\\\1', 'g') || '\M')
               ))));
$$;

revoke execute on function private.cart_line_covers(public.zepto_cart_lines, public.shopping_items) from public, anon, authenticated;
