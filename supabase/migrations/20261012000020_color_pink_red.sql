-- Profile colors gain Red and Pink (Robert, Oct 12, 2026: pink is fine for profiles):
-- 9 colors x 8 shades, appended after the first 7 so stored colors keep their meaning.
alter table profiles drop constraint if exists profiles_color_check;
alter table profiles add constraint profiles_color_check check (color between 0 and 71);
