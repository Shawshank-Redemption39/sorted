# Engines

The rules of Sorted, written as plain functions: facts in, decisions out.
Nothing in here touches the database, WhatsApp or the network, so:

- every rule can be tested in milliseconds with made-up stories,
- the same code runs in Node (tests), Deno (Supabase server functions) and the browser,
- an engine can move to its own server later without being rewritten.

Imports between files use explicit `.ts` extensions so Deno can load them as-is.

| Folder | Owns |
| --- | --- |
| `days/` | India time, the cook's working days, the next cooking day, the check deadline |
| `meals/` | meal states, what the family sees on Home, which meals a missing item is for |
| `conversation/` | everything the bot says to the cook, and what it does with her answers |
| `voice/` | reading short notes like "paneer nahi hai, rajma thoda hai" without AI |
| `mapping/` | house codes, usernames, "which home is this message about?" |
| `catalog/` | item names in every language, diet flags, catalog checks |
