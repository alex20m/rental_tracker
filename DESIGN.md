# Rental Tracker design system

This is the design system the app is built on. Every screen follows it, and
every change to how the app looks either fits inside it or changes this file in
the same commit. `tests/design-doc.test.ts` fails if a token exists in the
stylesheets without a line here, or if this file names a token that no longer
exists. The `design-system` skill (`.claude/skills/design-system/SKILL.md`) is
the procedure for working with it.

The system is called **Mono**: black and white like the app's logo, round and
calm, with colour kept for status.

## Principles

1. **Black and white like the logo.** The logo is a near-black tile with a white
   building. The app's chrome (paper, text, buttons, menus, fields, links) is
   the same two values plus greys between them. Primary buttons are black;
   in dark mode the logo is inverted and they are white.
2. **Colour means status, and only status.** Green: rent that came in, things
   that are done. Red: unpaid rent, errors, deleting. Amber: what needs a look
   (to-dos, warnings such as "not deductible"). Yellow: costs in the chart.
   Grey: vacant, not yet logged, disabled. Colour is never decoration, never a
   brand accent and never on a button that is not destructive.
3. **One idea per screen, set big.** The screen's main figure sits bare on the
   paper at display size; its parts sit in columns under a hairline. This
   opening summary (`.hero`, or a page's title) is the only thing that is not
   a card.
4. **Every section is a card.** A section's heading and everything under it sit
   on one white sheet (`.panel`) on a soft shadow, with no hairline border.
   Inside a card, lists, to-dos, key-value rows and fields sit straight on it;
   the month grid's tiles sit on the card instead of a tray. Segmented controls
   stay sunken trays, and the sale's two methods are small trays inside their
   card. Nothing is a card inside a card.
5. **Round and quiet.** Pills for every control, 20px cards, 14px tiles and
   fields. Motion reports a state; it never decorates.
6. **Nothing tappable moves after a page opens.** Entrances fade in place. A
   slide-in once let a tap land during the animation's delay and miss.

## Where it lives

| File | What it holds |
| --- | --- |
| `app/tokens.css` | The raw theme (Mono colours, faces, radii, shadows) and the shared scales: spacing, type, motion, z-index. |
| `app/base.css` | Base rules every page gets: box sizing, `overflow-x: clip`, focus ring, headings, reduced motion. |
| `app/globals.css` | The app's own token names mapped onto the theme, the dark palette, and every component. Its first lines are the Hallmark stamp. |
| `app/layout.tsx` | Loads Plus Jakarta Sans (self-hosted from `@fontsource-variable/plus-jakarta-sans`, so a build never needs the network) as `--font-jakarta`; the browser's theme colours for light and dark. |
| `public/manifest.webmanifest` | The installed app's background (the light paper) and theme colour (the logo's black). |
| `public/icon.svg`, `public/*.png` | The logo. `components/ui.tsx` holds the same mark as `Icon.logo`. |
| `tests/theme.test.ts` | Asserts the system: greys for chrome, status hues, contrast, heights, radius. |
| `tests/design-doc.test.ts` | Keeps this file in step with the stylesheets. |

Components use the app tokens in `globals.css`, never the raw `--color-*`
theme tokens and never a literal colour. A colour or font literal outside a
token block is a Hallmark Floor failure.

## Colour

All values are OKLCH. A chroma of 0 is a pure grey; the theme test holds every
chrome token to that.

### The theme's raw colours (`app/tokens.css`, dark values in `globals.css`)

| Token | Light | Dark | Meaning |
| --- | --- | --- | --- |
| `--color-paper` | 99% 0 0 | 14.5% 0 0 (the logo's black) | The page ground. |
| `--color-paper-2` | 97.2% 0 0 | 17.5% 0 0 | A step off the paper. |
| `--color-paper-3` | 94.8% 0 0 | 21% 0 0 | Two steps off: trays. |
| `--color-ink` | 14.5% 0 0 (#0a0a0a, the logo) | 96% 0 0 | Text and the primary. |
| `--color-ink-2` | 32% 0 0 | 84% 0 0 | Secondary text. |
| `--color-muted` | 47% 0 0 | 70% 0 0 | Labels, captions, hints. |
| `--color-rule` | 91% 0 0 | 27% 0 0 | Hairlines between rows. |
| `--color-accent` | 14.5% 0 0 | 96% 0 0 | The primary: black, white at night. |
| `--color-accent-deep` | 14.5% 0 0 | 96% 0 0 | The primary as text. |
| `--color-accent-soft` | 93.5% 0 0 | 27% 0 0 | Soft fills: avatars, the "you" chip. |
| `--color-accent-ink` | 100% 0 0 | 14.5% 0 0 | Text on the primary. |
| `--color-focus` | 14.5% 0 0 | 92% 0 0 | The focus ring. |
| `--color-error` | 52% 0.19 27 | 74% 0.14 27 | Errors and deleting. |
| `--color-success` | 50% 0.12 150 | (unchanged) | Scaffold token; the app uses `--good`. |
| `--glint` | 100% 0 0 / 0 | (unchanged) | A top highlight, switched off in Mono. |

### The app's tokens (`app/globals.css`), the ones components use

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | the paper | | Page background. |
| `--surface`, `--card` | 100% 0 0 | 18.5% 0 0 | Section cards, sheets, fields, month tiles. |
| `--text` | the ink | | Body text. |
| `--text-2` | ink-2 | | Secondary text. |
| `--muted` | muted | | Labels and hints. |
| `--line` | the rule | | Hairlines. |
| `--tint` | paper-2 | 17.5% 0 0 | Sidebar, hover fills, vacant months, the quiet button. |
| `--tray` | paper-3 | 21% 0 0 | Sunken trays: segmented controls, the sale's methods, notices. |
| `--raised` | the card | 27% 0 0 | The chosen segment, the current menu item. |
| `--brand` | accent (black) | white | Primary buttons, the add button. |
| `--brand-deep` | 30% 0 0 | 84% 0 0 | A primary button under the pointer. |
| `--brand-ink` | accent-ink | | Text on a primary button. |
| `--brand-soft` | accent-soft | | Avatars, the "you" chip. |
| `--good` | 46% 0.12 150 | 78% 0.13 150 | Green status text: paid amounts, "+800,00 €", ticks. |
| `--good-soft` | 94.5% 0.045 150 | 29% 0.06 150 | Paid month tiles, tick dots. |
| `--warn` | 50% 0.11 68 | 82% 0.12 80 | Amber status text: to-do markers, warning chips. |
| `--warn-soft` | 95.5% 0.05 85 | 30% 0.06 75 | Their fills. |
| `--bad` | the error colour | | Unpaid months, errors, delete actions. |
| `--bad-soft` | 95% 0.03 27 | 28% 0.05 27 | Unpaid month tiles, error notes. |
| `--bar-rent` | 52% 0.13 150 | 62% 0.13 150 | Rent bars in the chart. |
| `--bar-cost` | 78% 0.15 80 | 84% 0.13 82 | Cost bars in the chart (yellow). |
| `--bar-net` | 25% 0 0 | 90% 0 0 | A result in the investment's charts: a profit, what is left, the owner's equity. |
| `--bar-quiet` | 68% 0 0 | 50% 0 0 | The loan, and the second series beside a result (what was left on the account). |
| `--field-edge` | 62% 0 0 | 46% 0 0 | A field's border, kept at 3:1. |
| `--scrim` | 0% 0 0 / 0.38 | 0% 0 0 / 0.62 | Behind dialogs and the menu. |
| `--knob` | 100% 0 0 | 96% 0 0 | A switch's bead. |
| `--chevron` | an ink chevron | a light chevron | The dropdown arrow, drawn as an SVG data URI so it can sit 16px in from the edge. |

`--bar-rent` and `--bar-cost` differ in lightness as well as hue (2.55:1 light,
2.08:1 dark; the test asks for at least 1.8:1), so the chart still reads for
someone who cannot tell red from green. Never draw two data series in red and
green of similar lightness.

`--bar-net` and `--bar-quiet` are greys: a result or a loan is not a status, so
they stay in the logo's black and white, at least 3:1 apart and each visible on
the card (the theme test holds both).

### Status, in one place

| State | Where it shows | Colour |
| --- | --- | --- |
| Rent paid | month tile, amount | `--good-soft` tile, `--good` amount |
| Rent unpaid | month tile | `--bad-soft` tile, `--bad` text |
| Vacant | month tile | `--tint`, no border |
| Not logged yet | month tile | transparent, dashed `--muted` border |
| Future month | month tile | transparent, muted text |
| Done | tick dot, "all set" | `--good` on `--good-soft` |
| Needs a look | to-do dot, warning chip | `--warn` on `--warn-soft` |
| Error, delete | note, link, button text | `--bad` (on `--bad-soft`) |
| Income in a list | "+800,00 €" | `--good` |
| Costs, losses | amounts | the text colour; a minus sign carries it |

## Type

One face, **Plus Jakarta Sans**, self-hosted with `next/font/local` as `--font-jakarta` and
used for `--font-display` (heads and figures), `--font-body` and
`--font-outlier`. Weights 400, 500, 600 and 700. `--font` is the body face.

| Token | Value | Use |
| --- | --- | --- |
| `--text-xs` | 0.75rem | Chips, chart labels. |
| `--text-sm` | 0.875rem | Labels, captions, secondary rows, popovers (never below 14px). |
| `--text-md` | 1rem | Body and fields (16px keeps iOS from zooming). |
| `--text-lg` | 1.2rem | Section heads, the apartment name. |
| `--text-xl` | 1.44rem | Stat figures, dialog titles, the amount field. |
| `--text-2xl` | 1.728rem | Page heads, the desktop apartment name. |
| `--text-3xl` | 2.074rem | The sign-in head; × 1.44 is the big figure. |
| `--text-display-s`, `--text-display`, `--text-section`, `--text-title`, `--text-lead` | 1.44, 1.728, 1.2, 1 and 1rem | Scaffold sizes used by `base.css` heads. |
| `--tracking-display` | -0.03em | Heads and figures. |
| `--display-weight` | 700 | Heads. |

Figures in columns use tabular numerals; display figures use proportional ones
so the cents sit close. The big figure shows the cents smaller and muted.

## Space, shape and depth

- **Spacing** is the scale `--space-3xs` 2px, `--space-2xs` 4px, `--space-xs`
  8px, `--space-sm` 12px, `--space-md` 16px, `--space-lg` 24px, `--space-xl`
  40px, `--space-2xl` 64px, `--space-3xl` 96px, `--space-4xl` 144px. Padding,
  margin and gap use these; a raw length where a token exists is a Floor fail.
- **Radius:** `--radius-card` 20px for section cards and trays (also `--radius`),
  `--radius-input` 14px for fields and month tiles, `--radius-pill` 999px for
  every button, tab, chip and the year picker. Dialogs are the card radius plus
  8px. `--rule-hair` is 1px.
- **Control height:** `--control-height` 48px for every single-line field,
  select and button, so a field never sits taller than the button beside it.
  Small buttons are 40px; hit targets are never under 44px.
- **Depth:** `--shadow-card` lifts section cards and month tiles (no border with it),
  `--shadow-lift` lifts what floats or hovers (also `--shadow`),
  `--shadow-sheet` lifts dialogs and the menu, `--shadow-edge` is the card
  shadow under another name, `--seg-shadow` lifts the chosen segment,
  `--knob-shadow` the switch bead, `--shadow-inset` and `--shadow-inset-deep`
  sink trays.
- **Layout scaffold** (from Hallmark, mostly unused by this app's shell):
  `--container` 1440px, `--gutter` 64px, `--gap-columns` 32px,
  `--section-gap-s`, `--section-gap`, `--section-gap-l` 120, 144 and 176px.
  Layers: `--z-base` 1, `--z-raised` 10, `--z-dropdown` 100, `--z-sticky` 200,
  `--z-sticky-nav` 300, `--z-modal` 400, `--z-toast` 500, `--z-tooltip` 600.

The shell is 560px on a phone, 720px from 640px, and from 960px a 232px sidebar
with two-column pages up to 1040px. The first line of each column sits at the
same height: nothing goes above the left column's first figure that the right
column does not also have. Beside a column of cards, the bare summary starts
24px down, the card's padding, so its first line meets the card's.

## Components

- **Buttons:** pill, 48px, weight 600. Default: white with a hairline ring.
  `.primary`: black (white at night). `.quiet`: tint fill. `.danger`: red text.
  `.small`: 40px. `.block`: full width and block-level, so it lines up with a
  field beside it. Hover lifts 1px with a shadow; press scales to 0.97.
  Disabled: tint fill, muted text, not-allowed cursor.
- **Fields:** 48px, `--field-edge` border, 14px radius, focus ring inside.
  Fields side by side (`.cols.fields`) line up in their row whatever their
  labels do: a label that wraps to two lines on a phone leaves its field level
  with the one beside it.
  Selects draw `--chevron` 16px in from the right. Labels sit above, 14px,
  weight 500. A date or month value starts on the left and sits on the
  field's middle, like typed text, not where iOS puts it.
- **Year picker** (`.year`): a quiet pill in the top bar showing the year,
  with the select chevron. A tap drops its own list (`.year-list`) below it,
  right-aligned: a card-coloured tray with a hairline ring and the sheet shadow, one 44px pill per
  year, the chosen one on `--tray` in weight 700. Not a native `<select>`: an
  iPhone's native list ignores a tap that lands while it is still closing.
- **Segmented control** (`.seg`): a pill tray; the chosen segment is raised.
- **Share switch** (co-owned apartments, Home and Tax): a segmented control,
  "Your share (n %)" or "Whole apartment". On a phone it sits above the
  figures; from 960px it moves to the top bar beside the year picker, since
  both decide what the page shows, and both columns then start on the same line
  under the title.
- **Choices** (`.choice`): pills; the chosen one is soft-filled.
- **Section card** (`.panel`): a section's heading and content on one white
  sheet, `--radius-card`, `--shadow-card`, 16px padding on a phone and 24px
  from 640px. Cards stand 24px apart, and from 960px fill two columns 40px
  apart. Rows' own padding is taken off the card's edge, so a list starts and
  ends as far from the edge as anything else. A card that opens on a field has
  no label margin above it.
- **Lists:** rows in a card, with a hairline between them and none under the
  last. A page that is one list (Recurring) is that list as a card, with the
  same side padding as any card. A row's second line is cut off with an
  ellipsis, except where it has to be read whole (when a recurring entry books
  next), which wraps instead.
- **To-dos:** rows in their section's card, each with an amber dot (a green
  tick when done).
- **Month grid:** twelve tiles, three across on a phone, four from 640px, six
  from 960px, straight on their card (a sunken tray where one stands alone).
  States as in the status table.
- **Sale methods** (`.method`): the two ways of counting a gain, as trays in
  their card; the better one has a 2px ink outline.
- **Chart:** rent and cost bars per month on one baseline; bars grow from it
  on load. Each month is a button: a tap picks it, the other months' bars step
  back to 35 % opacity, and the legend spells out its rent and costs; a second
  tap goes back to the whole year, which the legend shows by default. The
  legend's first line names what it is showing, so picking a month never
  changes the card's height.
- **Investment page:** laid out like a rental investment dashboard, for a
  landlord rather than an analyst, and kept short: a figure appears once,
  and no term needs a course to read. The opening (bare, like any page's) has
  the two answers side by side at every width (`.duo`; a size smaller on a
  phone, so a five-figure amount fits its half on one line, and level with each
  other when one label wraps), cash flow and
  profit before tax (the page has no tax in it), and under a hairline four
  key figures two across (`.kpis`) in pairs that share a row: rental income
  and costs, gross and net yield. From 960px it sits in two columns like
  Home and Tax, the opening at the top of the left one rather than a band
  across both: a full-width opening over two columns of cards read as one
  column turning into two. Each figure's explanation is behind its "i". Then
  the cards: income and costs month by month, the income statement, costs by
  kind, cash flow by year, value and return (the value against the loan, four
  key figures, and under a hairline, `.since`, the return since the purchase
  as rows that add up), and the form last. Until the owner has saved anything
  in the form, it comes first instead, right under the list of what is
  missing: every figure on the page waits for it.
- **What is missing** (investment page): what the figures need and the owner
  has not filled in is hard to miss, and stays on that page alone (nothing on
  Home, in the menu or in a checklist). A `.notice.gaps` at the top, across
  both columns, names each thing missing as a `.link` that takes focus to
  where it is filled in; it follows the form as it is typed. A figure counted
  without something says so in a `.chip.warn` under its value (`.mark`, e.g.
  "Without loan payments"), from what is saved. In the form, a field or a
  question still to fill in carries a `.chip.warn` "Missing" beside its label,
  which also describes the field to a screen reader. Changes not saved ask
  before the page, the year or the tab is left.
- **Filled in or worked out:** on a form that works figures out, what the
  person fills in is a field and what the app works out from it sits apart,
  under the fields, in a `.computed` box: `--tray` ground, a small uppercase
  caption ("Worked out"), key-value rows whose values are `<output>`s and
  change as they type. A worked-out figure is never a field, and a filled-in
  one is never in the box. Where a key figure on the page comes from
  something filled in (the loan's balance), a `.note` under its value says
  from what. The loan form groups its payments under a `.group-head` (a
  hairline and a heading inside the card) with a segmented choice of the two
  ways to fill them in. A yes-or-no question is a segmented control with
  nothing chosen until the person answers, its question as a label above it;
  a no hides what a yes would ask for; month by month is a `.loan-months` grid of the month
  and two fields, interest and repayment.
- **Investment charts:** income and costs (`.mc`): a pair of bars per month,
  rent `--bar-rent` and costs `--bar-cost`, on one scale; it works as the
  chart on Home does: each month is a button, a tap picks it, the other
  months' bars step back to 35 % opacity and the legend spells out its rent
  and costs, and a second tap goes back to the whole year, which the legend
  shows by default. Looking at another year starts with no month picked. Costs by kind (`.kinds`): one `--bar-cost` bar
  per category under its name and amount, the largest first and full width.
  Cash flow by year: `--bar-net` columns on a zero line, rounded at the end
  away from zero, the year and its amount under each column and the year
  looked at in bold. Value and loan: one bar split into the owner's equity
  (`--bar-net`) and the loan (`--bar-quiet`) with a legend carrying the
  amounts, over four key figures. Every bar is `aria-hidden`; the text beside
  it, or the month buttons' names, say the same.
- **Key-value rows** (`.kv`): the label on the left, never narrower than its
  longest word; the value on the right, right-aligned, and a long one (a
  description) wraps under itself.
- **Menu:** a drawer on phones (hidden only once scripts run), a sidebar from
  960px; the current item is raised.
- **Chips:** tiny pills; `.warn` is amber.
- **Loading screen:** while the account and apartments load, the outline of
  the page about to appear (top bar, the opening figure, two cards, and the
  sidebar on a desktop) in grey shapes: `--tray` on the paper, `--line` on a
  card, where the tray's grey all but vanishes in dark mode. It is rendered on
  the server, so it is on screen before any script runs, and fades in only
  after 150ms, so a fast load never flashes it. To a screen reader it is one
  status, "Loading", with the shapes hidden. If the load fails, the error and
  a Try again button take its place. A lone spinner is only for a short wait
  inside a dialog (deleting the account).
- **Checklist:** a page head like Settings (the progress chip at its right,
  the "shared" line under it), as the page's summary, then one card: the rows
  (a round tick, the text, a × to remove it) and under them the box to add an
  item, with a primary Add. Ticked is `--good` on `--good-soft`, like the done
  dot, and the text turns muted and crossed out. The real checkbox sits unseen
  over the drawn tick, so it is what is clicked, focused and announced.

## Motion

`--ease-out` (an exponential ease-out) for everything but the loading
screen's shapes, which breathe in opacity on `--ease-in-out` (1.6s, down to
0.45 and back); `--ease-in` exists but is unused. Durations: `--dur-micro` 120ms (press,
popovers), `--dur-short` 220ms (hover, the menu), `--dur-long` 420ms
(entrances, dialogs). Page sections and month tiles fade in, staggered a few
tens of milliseconds; chart bars scale up from the baseline; dialogs rise 16px
and scale from 0.98. Only opacity and transform are animated. Under
`prefers-reduced-motion` every animation shows its end state.

## Dark mode

Dark mode is the logo inverted, not a recolour. It is declared twice in
`globals.css` with identical values: under `prefers-color-scheme: dark` (unless
Light is chosen) and under `[data-theme='dark']` (Dark chosen). The theme test
fails if the two drift apart. A dark value is set only for tokens that differ;
the rest follow the light mapping.

## Copy

- No middle-dot meta strings (`A · B · C`): use commas, parentheses or a
  second line.
- No dashes in prose: a comma, colon, full stop or parentheses. Ranges such as
  `1–28` keep the en dash.
- Labels in sentence case, never tracked capitals.
- English, Swedish and Finnish change together (`lib/i18n/`).
- **Explanations live behind the "i", always.** The page itself carries
  figures, labels and at most one short sentence per card (a one-line answer
  such as "1 234 € was left on your account"). Anything longer, why a figure is
  what it is, how it was worked out, what to do about it, goes in an `Info`
  popover beside the heading, row or label it explains.

## Accessibility

- Text pairs are at least 4.5:1 in both schemes; the theme test lists every
  pair the stylesheet draws, including a hovered primary button.
- A visible focus ring on every control, appearing instantly.
- 48px controls; 16px fields on phones.
- Reduced motion respected; nothing tappable moves after the page opens.

## Checking a change

1. `npx vitest run tests/theme.test.ts tests/design-doc.test.ts`
2. The Hallmark sweep, where the skill is installed:
   `node ~/.claude/skills/hallmark/scripts/sloplint.mjs app/globals.css app/tokens.css app/base.css components --genre modern-minimal --scope app`.
   It must show 0 FAIL.
3. `npm run test:e2e`: 100 % end-to-end coverage.
4. Look at it: phone and desktop, light and dark (the `ui-preview-screenshot`
   skill).

## Changelog

- **2026-12:** What the investment page is missing is hard to miss: two
  yes-or-no questions (a loan, a share of the company's loan) that nobody
  answers for the owner, the form first until anything is saved, a list of
  what is missing at the top, amber "Missing" chips in the form and amber
  chips under each figure counted without something. A segmented control may
  now have nothing chosen. The cash-flow column of `.duo` has a third row for
  its chip.

- **2026-12:** The investment page's monthly chart works as Home's: a tap
  picks a month and the legend spells out its rent and costs, a second tap
  goes back to the year. It used to follow the pointer and focus, which a
  phone only half does, and said the month in a line of its own under the
  legend.
- **2026-12:** The investment page's cash flow and profit sit side by side on a
  phone too, instead of stacked, with the figures one type step smaller there
  (`--text-2xl`) so five-figure amounts still fit, and the two halves sharing
  rows so the figures stay level when a label wraps.
- **2026-12:** The monthly chart can be tapped: a month's bars show its rent
  and costs in the legend, which otherwise shows the whole year's. The bars had
  only a hover title, which a phone never shows.
- **2026-12:** The loan form's "Worked out" box shows only when the
  payments are filled in month by month, where it sums the months; paid the
  same every month, there is nothing to sum, and the statement has the
  year's payments.
- **2026-12:** The investment page cut down: the opening keeps four key
  figures, the statement loses the net operating income and the financing
  row, and the "more key figures" and "since the purchase" cards are gone.
  The return since the purchase now closes the value card, in rows that add
  up (`.since`).
- **2026-12:** What is filled in and what is worked out are kept apart on the
  investment page's form: a `.computed` box under the fields, a `.note`
  under a key figure that comes from a figure filled in, a `.group-head` for
  the loan's payments and a `.loan-months` grid for filling them in month by
  month.
- **2026-11:** The investment page counts before tax: the opening is cash
  flow and profit before tax, the statement ends in the loan payments and the
  cash flow, and a card of four more key figures follows it.
- **2026-11:** Fields side by side line up even when a label beside them wraps
  (`.cols.fields`); the investment page's loan fields and the sale page's
  purchase and sale fields stood out of line on a narrow phone.
- **2026-11:** The investment page redone as a dashboard: key figures first
  (cash flow, profit, income, costs, net operating income, yields,
  occupancy), then income and costs by month, the income statement, costs by
  kind, cash flow by year, and value and loan. The money-in-and-out bars, the
  month-by-month account line and the profit/cash switch are gone.
- **2026-11:** Explanations live behind the "i", always: a card shows figures
  and at most one short sentence. The investment page's tax note, month
  introduction, ratio introduction and value sentence moved into popovers.
- **2026-11:** The investment page's charts: money in against money out with
  the loan repayment hollow, the account month by month, the years one series
  at a time, the value split into equity and loan and the loan by year, and a
  two-figure opening for the profit and what was left on the account. Two grey chart
  tokens, `--bar-net` for a result
  and `--bar-quiet` for the loan, since neither is a status colour.
- **2026-11:** The year picker opens its own list instead of the native one,
  which on an iPhone would not open again on a tap straight after closing.
- **2026-11:** A date field on an iPhone shows its date on the left and on the
  field's middle line, like the amount beside it. It had sat centred and
  pressed to the top, because the rule that kept it inside its column also
  switched off Safari's own vertical centring.
- **2026-11:** A loading screen instead of a lone spinner: the outline of the
  page about to appear, breathing slowly, drawn before any script runs and
  faded in only when a load is slow. A failed first load now offers Try again
  instead of leaving an error on an empty page.
- **2026-11:** Sheets hold the page behind them still, which they had
  only claimed to: the scroll lock sat on `<body>`, where it does nothing once
  the root clips overflow. A long value in a key-value row (a cost's
  description) now wraps on the right instead of squeezing its label until it
  ran into the text.
- **2026-11:** Every section is a card. A section's heading and content sit on
  one white `.panel`; only the opening figure stays bare on the paper. Lists,
  to-dos and the month grid lost their own sheets and trays inside a card, the
  sale's methods became trays, and cards stand 24px apart (40px between
  desktop columns). The checklist's rows and its add box share one card. The
  recurring list, a list that is itself the card, had lost its side padding on
  phones; it now has the card's, and its "books next" line wraps instead of
  being cut off.

- **2026-11:** The checklist page brought into the system: a page head like
  Settings, round ticks instead of the browser's square checkboxes, done items
  crossed out, and the add box moved out of the sheet with a primary Add.

- **2026-11:** The share switch moved into the top bar on desktops, beside the
  year, so Home's and Tax's two columns start on the same line; the rule above
  Home's occupancy and yield went with it on desktops.
- **2026-11 (#82):** Mono. A full Hallmark redesign: black and white like the
  logo, Plus Jakarta Sans, round controls, trays and sheets, status colour,
  the month grid, the category dropdown, one control height, the logo's door
  line removed.
