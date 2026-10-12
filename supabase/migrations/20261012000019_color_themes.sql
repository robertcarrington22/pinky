-- Profile colors become themes with shades (Robert, Oct 12, 2026): 7 themes x 8 shades,
-- stored as theme * 8 + shade. Neutral (0..7) is the old paper-to-ink ramp, so stored colors
-- keep their meaning. Palette: app/src/theme/tokens.ts (colorThemes).
alter table profiles drop constraint if exists profiles_color_check;
alter table profiles add constraint profiles_color_check check (color between 0 and 55);
