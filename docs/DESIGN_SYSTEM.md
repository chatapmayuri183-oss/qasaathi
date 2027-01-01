# The QASaathi design system

It keeps the colours the app already had (soft lavender by day, deep navy by night, indigo as the brand colour) and turns them into one set of rules. The ring from the logo appears large and faint on the dashboard only, so the working pages stay calm. The login and password reset pages use one soft gradient across the whole page (`login-bg`), with no panels and no illustration.

**See it live:** log in and open `/design-system`. That page uses the same components as the app, in light and dark.

## Where things are

| What | File |
|---|---|
| Colours, shadows, corner sizes | `frontend/src/styles/tokens.css` |
| Fonts | `frontend/src/styles/fonts.css` |
| Default look of headings, inputs, focus, print | `frontend/src/styles/base.css` |
| Buttons, cards, tables, tags, tabs | `frontend/src/styles/components.css` |
| AI answers (Markdown) | `frontend/src/styles/markdown.css` |
| React components | `frontend/src/components/ui.jsx`, `BannerArt.jsx` |
| Logo | `frontend/src/components/Logo.jsx`, files in `frontend/public` |
| Module icons and colours | `frontend/src/lib/nav.js` |
| Chart colours | `frontend/src/lib/theme.js` |
| Automatic checks | `e2e/design-system.spec.js` |

To change a colour for the whole app, change it once in `tokens.css`: the first block is the light theme, `.dark` is the dark theme.

## Logo

Saathi is Hindi for companion: QASaathi stays with a tester from plan to release. The logo is the Lifecycle Ring. Three white dots are Plan, Test and Track, the green dot is Release, and the ring connects them into one cycle. The tick rises through the opening: checked. Green is the colour of a pass across the app.

- In the written name, only the S has a colour: sea green (`--sea`, #18A581), in the Pacifico font. The tick and the Release dot of the logo have exactly the same colour, in both themes and at every size. It is the deeper shade of the green on the login page, so it stays readable on white. "QA" and "aathi" are Sora, dark in the light theme and white in the dark theme.
- Always use `<Logo />` or `<LogoMark size={...} />`. Do not draw the logo by hand in a page.
- `logo.svg` has the full detail. Below 48 px the component switches to `favicon.svg`, a bolder drawing that stays clear.
- Do not recolour, stretch or tilt it. The browser tab, phone and home screen icons are in `frontend/public`.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F5F3FD` | `#0B1022` | Page canvas |
| `--sidebar` | `#EFECFB` | `#0E142B` | Sidebar |
| `--card` | `#FFFFFF` | `#151C37` | Cards, dialogs, menus |
| `--surface-2` | `#F4F2FC` | `#1C2445` | Table headers, tab bars |
| `--border` | `#E2DDF3` | `#29325A` | Lines |
| `--heading` | `#12122B` | `#FFFFFF` | Titles |
| `--text` | `#26283F` | `#EBEEFB` | Body text |
| `--text-2` | `#585C7D` | `#A9B2D0` | Secondary text |
| `--brand` | `#5145E0` | `#A49CFF` | Links, focus, active items |
| `--brand-btn` | `#5B4FE8` | `#6054E8` | Primary button |

Rules:
1. Pages use token names or the classes below. No raw hex values in a page.
2. Every text colour has a contrast of at least 4.5:1 on the canvas and on cards. The test fails if a new value does not.
3. Every colour has its own dark value. Dark is not the light theme inverted.

## Status

Light green for pass, light red for fail, amber for blocked, violet for skipped, grey for not run, blue for in progress. Each status has a text colour (`--st-passed`) and a lighter fill (`--st-passed-fill`) for bars and dots.

Red and green look alike to some colour-blind people, so a status colour **always** has a word next to it. Use `<Badge value="PASSED" />`; do not build badges by hand.

## Modules

Navy and sea green are the signature pair: navy (`--navy`) behind page icons, the dashboard banner and user initials, sea green (`--sea`) for the logo, the page icons and the line beside the open page. Indigo stays the colour of the main button.

Red means a problem: a failed test, a critical bug, an error. Delete and Log out look neutral until the pointer is on them, and P0 is navy and bold, not red.

Each module has one hue (`--m-bugs`, `--m-api` and so on). It colours the open page's icon in the sidebar and a faint glow behind the title. Icons of the other pages stay grey. It never colours buttons.

## Type

| Font | Use |
|---|---|
| Sora | Page titles, card titles, key figures, logo |
| Geist | Everything people read or type |
| Geist Mono | IDs and code |

Text has three sizes: 12 px for details, 14 px for everything normal, 16 px for card titles. Page titles are 24 px, big numbers 28 px. `e2e/tables.spec.js` fails if a main page uses another size.

All three are bundled with the app under the SIL Open Font License. Titles and labels are in sentence case.

## Components

| Class or component | Use |
|---|---|
| `btn-primary` | The main action. One per page or dialog |
| `btn` | Other actions |
| `btn-soft` | Main action of a table row |
| `btn-danger`, `btn-danger-solid` | Delete; the solid one only inside a confirm dialog |
| `btn-sm` | Added to a button inside tables and lists |
| `seg-group` with `seg` / `seg-on` | Tabs and either/or choices |
| `card`, `tile` | A section; a box inside a section |
| `tag tone-*`, `callout tone-*` | Short label; message box. Tones: pass, fail, warn, info, skip, neutral, navy, brand |
| `code-block`, `terminal` | Response bodies; logs and scripts |
| `Field` | Label and input. Adds the red star when `required` and the eye button for passwords |
| `RowMenu` | The "⋯" menu at the end of a table row. A row shows one main button; everything else goes here, Delete last |
| `FilterBar` | Search box and filters above a list. On a phone the filters open from one button |
| `table.stack` | Makes each table row a card on a phone. Give cells a `data-label`; add `main` or `actions` for a full line |
| `WakingNotice` | Shown while the free server starts after a quiet spell |
| `dateTime`, `dateOnly` (`lib/api.js`) | Every date on screen: "Dec 31, 2026, 1:08 PM". The month is a word, so nobody mixes up day and month |
| `ModuleTitle`, `CardTitle`, `IconChip`, `EmptyState` | Headings, icons and empty lists |

## Space, corners and movement

- 20 px between cards, 16 to 20 px inside them.
- Corners: 8 px small parts, 10 px controls, 14 px tiles, 18 px cards and dialogs.
- Movement is short (under a quarter of a second) and only shows that something opened or changed. It is switched off for people who ask their device for reduced motion.

## Charts

Use `--chart-1` to `--chart-5` in that order; the order was checked for colour-blind separation. Results use the status colours. Legend words stay in the text colour, with a coloured dot beside them.

## Adding a page

1. Add it once to `frontend/src/lib/nav.js` with an icon and a `--m-*` colour (both themes): in `NAV_GROUPS` for the sidebar, or `TOP_BAR_PAGES` for the top bar. A page has one permanent link. Then add it to `ADMIN_PAGES` in `e2e/no-duplicates.spec.js`.
2. Start with `<ModuleTitle>`, then `card` sections.
3. Check it in light and dark, on a phone and on a desktop.
4. Add its path to `PAGES` in `e2e/design-system.spec.js`, then run `npx playwright test design-system`.
