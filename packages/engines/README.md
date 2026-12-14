# Engines

The rules of Sorted, written as plain functions: facts in, decisions out.
Nothing in here touches the database, WhatsApp or the network, so:

- every rule can be tested in milliseconds with made-up stories,
- the same code runs in Node (tests), Deno (Supabase server functions) and the browser,
- an engine can move to its own server later without being rewritten.

Imports between files use explicit `.ts` extensions so Deno can load them as-is.

| Folder | Owns | Step |
| --- | --- | --- |
| `mapping/` | house codes, joining, cook-home links, "which home is this message about?" | 1 |
| `catalog/` | item names in every language, diet flags from ingredients, catalog checks | 1 |
| `ledger/` | stock levels, cooking a dish, daily use on read, freshness, undo | 1 (rules), 2 (screens) |
| `conversation/`, `voice/` | the WhatsApp bot and understanding the cook | 3 |
| `suggestions/` | what to cook | 4 |
| `shopping/`, `scheduler/` | shopping list, prices, timed nudges | 5 |
