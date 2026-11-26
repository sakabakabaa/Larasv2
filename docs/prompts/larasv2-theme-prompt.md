# Theme prompt for Alder (Larasv2): Laras colours via tokens

Run after the PREAMBLE from larasv2-port-prompts.md. Upload the logo files first (laras-lockup.png, laras-lockup-dark-bg.png, laras-mark.png, laras-leaf-mark.webp, favicon files from /home/t3/laras-demo/brand/) so the model can reference them; the colour values are written out below so nothing needs to be looked up.

## Task D: one token layer, Laras brand colour

```
Task D: replace the indigo brand colour with the Laras red through a single token layer. No layout or content changes.

1. Define design tokens as CSS variables in src/index.css (inside @layer base) and expose them to Tailwind v4 with @theme so utilities like bg-brand, text-brand, border-line, bg-success-tint exist. Light values on :root, dark values on [data-theme="dark"] and on @media (prefers-color-scheme: dark) when no explicit theme is set.

Light tokens:
--brand-900 #7F1D16; --brand-700 #9B2118; --brand-600 #B3261E (default action); --brand-500 #C9342B; --brand-tint #FBE9E7; --brand-tint-soft #FFF5F4; --on-brand #FFFFFF; --brand-text #9B2118
--canvas #F8F9FA; --surface #FFFFFF; --surface-2 #F0F2F5; --surface-3 #E9ECF1; --line #E3E6EB; --line-strong #CFD5DE
--ink #14181F; --ink-2 #4B5565; --ink-3 #626C7A
--success #067647; --success-tint #ECFDF3; --warning #B54708; --warning-tint #FFF6E5; --danger #B42318; --danger-tint #FEF3F2; --info #175CD3; --info-tint #EFF6FF
--focus-ring: 0 0 0 3px rgba(179,38,30,.30)

Dark tokens:
--brand-text #F07168; --action #A53830 (buttons); --action-hover #BA453B; --brand-tint rgba(201,52,43,.18); --brand-tint-soft rgba(201,52,43,.10)
--canvas #0F1216; --surface #171B22; --surface-2 #20252E; --surface-3 #272E38; --line #2A313B; --line-strong #3A4351
--ink #EEF2F7; --ink-2 #C3CCD8; --ink-3 #98A4B3
--success #3DD68C; --success-tint rgba(6,118,71,.20); --warning #F5A524; --warning-tint rgba(181,71,8,.22); --danger #FDA29B; --danger-tint rgba(180,35,24,.22); --info #84ADFF; --info-tint rgba(23,92,211,.22)
--focus-ring: 0 0 0 3px rgba(240,113,104,.34)

2. Map every existing colour utility to a token, with no raw colour left in components:
- indigo-* (main colour, about 430 uses): 50/100 -> brand-tint, 500/600 -> brand (buttons, active nav, links, focus), 700/800 -> brand-700, 900 -> brand-900; text on brand -> on-brand.
- emerald-* -> success / success-tint; amber-* -> warning / warning-tint; rose-* and red-* -> danger / danger-tint; blue/sky -> info / info-tint.
- gray-* -> ink, ink-2, ink-3, line, line-strong, surface, surface-2, canvas by role (text, secondary text, muted text, borders, cards, subtle fills, page).
3. Do it by role, not by search and replace: read each component and choose the token that matches what the element means. Where one gray or indigo shade was used for two different roles, split them.
4. Colour rules:
- Brand red is for one primary action per screen, the active menu item, links, selection and focus rings. Do not use it for decoration, large fills or charts.
- Brand red and error red are close, so errors must never rely on colour alone: every error shows an icon, a short plain sentence and sits on --danger-tint with --danger text. Never show a brand-red filled button inside an error block; use a neutral outline button there.
- Success, warning and info are only for their meanings (done or released, needs attention or draft, neutral information).
- Charts: use ink-3 and line-strong for neutral series, brand for the single highlighted series, and success, warning and info only when the series means that.
5. Logos: use laras-lockup.png on light backgrounds and laras-lockup-dark-bg.png (or the white leaf mark laras-leaf-mark.webp with the word LARAS beside it) on dark backgrounds, laras-mark.png as the compact mark in the collapsed sidebar and mobile header, and the favicons in index.html. Replace any other logo or placeholder.
6. Add a small hidden page at /dev/theme (development only) that shows every token as a swatch with its name and value in light and dark, plus buttons, inputs, badges, alerts, tabs and a table using them.
7. Accessibility: every text and background pairing you create must meet WCAG AA (4.5:1 for body text, 3:1 for large text and icons). List any pairing that fails and fix it by choosing a darker or lighter token, not by adding a new colour.
8. Add a theme switch (system, light, dark) in the user menu that stores the choice per device.

Acceptance: a repo-wide search finds no indigo-, emerald-, amber-, rose-, red- or gray- colour utilities and no hex colours outside the token block; /dev/theme matches the values above; screenshots of the dashboard, a course page, the live class and an error state in light and dark at 390 and 1280 px.
```
