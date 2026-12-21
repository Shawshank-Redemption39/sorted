-- One-off, asked for on 21 Dec: take Aryan out of house "3397". The live database has two
-- members called Aryan there ("Aryan", admin, and "Aryan Mithiborwala", member), so this does
-- nothing and waits for the person to say which one; a later migration removes that one.
-- (This file never ran on the live database: its earlier versions stopped the deploy.)
select 1;
