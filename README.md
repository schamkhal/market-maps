# AI Market Maps

Public, sourced VC market maps, refreshed by hand. Seven maps so far: **Personal AI Agents (USA)**, **World Models**, **Agentic Commerce**, **Robot Training Data**, **AI Wearables**, **AI Scientists** and **Robot Foundation Models**. The site is built for up to ten.

The design rule the whole repo enforces: **every figure carries its source, or it is explicitly marked as having none.** A market map nobody can check is a screenshot.

```
npm install
npm run validate     # schema + editorial rules
npm test             # rules, build, labels, admin
npm run build        # → dist/
npm run preview      # → http://127.0.0.1:5173  see the whole site locally
npm run admin        # → http://127.0.0.1:4321  edit data by hand
npm run logos        # fetch logos for companies that lack one
npm run previews     # link-preview images and the site icon (on a Mac)
npm run handbook     # this handbook's sections and sizes; -- "<title>" prints one
```

## Seeing it before you push

`npm run preview` builds and serves the site on localhost. Nothing is published and
nothing leaves your machine — it is the same `dist/` the deploy uses.

Two link modes exist because root-relative links (`/world-models/`) need a real server:

| Command | Links | Use for |
|---|---|---|
| `npm run build` | `/world-models/` | Production deploys |
| `npm run preview` | `../world-models/index.html` | Localhost, or opening `dist/index.html` directly |

`npm run build:relative` gives you the relative build without starting a server —
useful if you want to host the site inside a subdirectory.

## How it works

### The site

```
/                               the hub: every map as a card, newest first
/<map>/                         one interactive map, e.g. /world-models/
/<map>/<company>/               forwards to the company's profile on its map
```

The hub shows each map's name, tagline, focus groups, company count and axes,
with a small preview drawn from the map's own data; the cards follow the short introduction directly. Every page's wordmark leads back to it; on a map, a
switcher in the masthead jumps straight to another map, listed by name in edition order
(phones have no room for it, so there the wordmark is the way between maps).
Map addresses never change when a map is added, so a link to a map or a company
keeps working.

Every masthead (hub, maps, 404) also carries a company search. Typing lists
the best matches across all maps as you type, by the name on the map or any other
name the data knows (`shortName`, `company`, `brand`, `aliases`: "Gyges" finds
Halliday, "Comet" finds Perplexity Computer). The whole name ranks first, then its start,
a later word, the initials, a match inside a word, and last a match with a typo
(one in queries of 4 letters or more, two from 7, never in the first letter).
↑/↓ and Enter choose, Esc clears, and `/` jumps to the box from anywhere on a
page. A company on the map you are on opens in place; any other opens its map at
its profile. On phones a magnifier in the masthead opens the box over it. The
code is `templates/site-search.mjs`; the build ships it as
`assets/build/search.<hash>.js`, a classic script (so relative builds work from file://) with the index of every
company in front of it.

Before the hub, map 01 was served at `/`. Links from then (`/?company=hark`,
`/?view=map`, `/#methodology`) are forwarded to `/personal-ai-agents/` by a few
lines in the hub's `<head>`; links without map parameters stay on the hub. The
market marked `featured` (or, with none flagged, the lowest edition) is the one
those old links open.

### Exploring the map

Focus groups and axes are data, not code: `market.categories` and `market.axes`
in the market file, with a `category` on every company. Every map uses the same
two colours: blue for its first focus group, green for its second. Each axis carries its label, an optional `short` label for controls, its
rubric, and `low`/`high` phrases printed at the ends of the axis. A rubric is
anchored to its market: 0 is the least a company must do to be on the map and
100 the frontier, so the scores use the whole chart (the agents map's autonomy
and breadth, and World Models' interactivity, were re-anchored this way on
October 6, 2026, and AI Scientists' autonomy and Agentic Commerce's spending autonomy on December 6, 2026). Every rubric spells out five steps (0, 25, 50, 75 and 100),
or six (0, 20, 40, 60, 80 and 100) where five left too many companies on the same step. The chart's
gridlines are the same on every map, whatever the steps: the horizontal axis at 0,
25, 50, 75 and 100 (0, 50 and 100 on phones) and every vertical axis at 0, 50 and
100. Only the lines differ, never the scores. A grid number that a company's name covers
(a name placed by hand may run over the axes) is left out. Personal AI Agents' autonomy, Agentic Commerce's spending autonomy, Robot Training Data's grounding, World Models' interactivity, AI Wearables' always-on capture and AI Scientists' research autonomy moved to six steps on December 6, 2026;
the agents map's distribution and World Models' generality gained their middle
steps on October 7, 2026. On November 7, 2026 the agents map's default view
became autonomy against distribution, World Models' interactivity began counting
robot control, and AI Scientists' autonomy stopped requiring a physical lab. Map 01 has two
groups, personal assistants and work and productivity. Ownership is a separate
filter, offering only the kinds of company the map has (no "Acquired" on a map with
no acquired company). Search matches company names, short names, brands, aliases and capability
descriptions; category counts reflect the active search and ownership selection.

Choose either vertical axis the market defines (distribution, the default, or
context breadth for map 01), and valuation or total funding for the bubble size. Bubble **size**
follows the selected figure on a **compressed power scale**: a bubble's width grows
with the fourth root of the figure, rising evenly in that root from the minimum size
at $10M to the largest size at the dataset's biggest figure (`SIZE_POWER` in
`templates/map-model.mjs`; 1 would be linear width, and lower values compress
further). How much bigger a tenfold step looks depends on that biggest figure. Where
it is near $10B, as for valuations on most maps, each step is about 2.5–3 times the
area: a $10B company reads about three times the size of a $1B one, clearly larger,
where a log scale made it barely bigger and a linear one ten times bigger. Where it
is a few hundred million, as for total funding on the robot-data and wearables maps,
the steps are bigger: $100M draws about 9–13 times the area of $10M. The largest figure draws at a 22px radius on a
desktop chart and the range shrinks on narrow screens. The
scale is fixed for the whole dataset. Figures of $10M or less are drawn at the
minimum size, never smaller than the hollow mark for an unknown figure, and the
size legend shows one reference circle per tenfold step. Platform products use
colored squares labelled with their consumer brand (`brand`: Google, not Alphabet);
undisclosed company figures use hollow circles with no figure in the label (the
legend calls them "Undisclosed figure"; their tooltips show no figure). An acquired
company keeps its circle inside a thin ring ("Acquired company" in the key). It is
sized by the acquisition price when that was disclosed, otherwise by its last private
valuation, and its tooltip says which ("$8.2B deal", "$300M before acquisition"). A
product a parent launched after an acquisition, such as Superhuman Go, is a platform
product, because it never had a price of its own. Map labels show
the plain figure. Tooltips, the list and profiles round every figure to one decimal
place ($53.6M, $1.4B); notes follow the same rule, while quoted headlines and
subscription prices stay as published. Map labels use whole numbers below $1B ($5M,
$286M) and one decimal from $1B ($1.3B), and a lower bound never rounds up: a
"$2.5M+" round reads "$2M+" on its label, never "$3M+". The other exception is the
money figure at the top of each map (see below). A rumored figure or an acquisition price says what
it is in its tooltip, list row and profile, and a figure entered manually says so
on its profile. No other figure carries a label (the owner's call, December 15,
2026): a reported or estimated figure is plain everywhere, its profile citing the
source, and a lower bound shows only its "+". Funding
labels likewise show just the figure, and tooltips say "raised". The key under the
chart names each focus colour as well as each shape. The methodology section
publishes the scoring rubrics, one row per anchored score, and the scope from the
canonical dataset.

The figures at the top of each map are the products tracked, the money publicly
raised in the last 12 months, the rounds announced in the last 90 days and the
big-platform products. **Publicly raised in the last 12 months** adds up every
funding round announced in
the year to `asOf` by a company on the map, not only each company's latest round,
and it includes companies that shut down or were acquired in that year and have
since moved to the judged-and-excluded list. Platform products, acquisition prices
and rounds whose size was not disclosed are left out, so the true number is higher;
"publicly" in the label says as much, and since December 7, 2026 no note sits under
the figures. `scripts/lib/funding.mjs` works it out at build time
from `lastRound`, `earlierRounds` and `judgedExcluded[].rounds`, so every refresh
recalculates it. It rounds to whole millions under $1B ($386M), two decimals from
$1B to $10B ($2.37B) and one above that ($12.4B). **Rounds announced in the last 90
days** counts, in the same file (`recentRounds`), every funding round of an
independent company on the map announced in the 90 days to `asOf`, earlier rounds
included and whether or not its size was disclosed; until December 13, 2026 it
counted only each company's latest round. On desktop the masthead carries no
Landscape / News / Methodology links; phones keep them.

Since December 8, 2026 the desktop chart is laid out once, at a design width of
1,320 by 560 pixels (`DESIGN_WIDTH` in `templates/label-layout.mjs`), and scaled to
the reader's frame, names included, so every reader on a laptop or a larger screen
sees the same arrangement, and the labels placed by hand (below). In a 1,280px
window it draws at about 88%, its names about 11px. Below a 1,080px frame (a window
of about 1,200px, `DESIGN_MIN`) the text would read too small, so there the chart is
laid out afresh at its real width, every label placed automatically. Either way it
never scrolls sideways, and the size legend's circles match the bubbles as drawn.
Labels are measured with the browser's own text engine and placed by
`templates/label-layout.mjs`, a DOM-free module with its own tests. Labels prefer
to sit right beside their marks. A label shows the value under the name or, where
two lines do not fit, beside it on one line. That value is rounded to a whole
number below $1B ($5M, $286M, $500K) and to one decimal from $1B ($1.3B, $10B),
always downwards for a lower bound; tooltips, the list and profiles keep the fuller
figure ($5.3M). Where a name and
value would only fit at the end of a leader line, the label shows the name alone (the value stays
in the tooltip and profile). A label left with only its name may still win its
value by moving a neighbour's label, as long as the neighbour keeps its own value
and needs no new leader. On every chart a placed label never overlaps another label or a
quadrant name, never covers
another company's mark, never hides its own (since December 7, 2026: a label pushed
back from the chart's edge may graze its mark but not cover its centre), stays within
reach of its own mark, and no leader runs
through another mark or label. The one exception: when two companies score almost
the same and the smaller mark sits inside the bigger bubble, its leader may cross
that bubble on the way out. Labels may use the empty margin above and to the
right of the plot. Names come before values: a label that fits nowhere close
tries farther positions with a leader, may borrow a neighbour's spot if the
neighbour finds another, and makes the labels around it drop their value line
before it gives up. `npm test` checks that from 633px up every company is named
in every view (both axes, all three bubble modes, every 20px of width), and,
with approximate text widths, that every figure shows beside its name from a
1,280px window up. In the browser a figure can still give way in the tightest
spots, where showing it would take a leader line. Phones never draw the map (see
below), so the narrowest chart anyone sees is 633px wide, in a 701px window. A
chart under 700px wide, in a narrow browser window or on a small tablet, uses a
compact layout. Should a name give way there in the browser, its mark keeps the
tooltip, accessible name and profile, and the note under the chart says how many
were hidden. On compact charts, leaders never cross, a label
without a leader always sits nearest its own mark, and labels are name-only. A
compact chart of more than 30 companies is drawn taller (1.8 times its width, up to
760px, rather than 1.4 times, up to 600px), whatever the filter, so its crowded
rows keep room for their names. Since December 15, 2026 the label tests check no
width narrower than 633px, since no visitor sees a narrower chart.

### Arranging labels by hand

The owner can place any label by hand in a local tool that is never deployed:
`npm run admin`, then http://127.0.0.1:4321/arrange/ ("Arrange labels on a map" in
the editor's header). It opens the real map pages, built from the working copy.
Drag a name where it should sit: it stays there, and the other names arrange
themselves around it. Pick its form (figure below, figure beside or name only),
nudge it with the arrow keys (1px, or 5px with Shift), or release it to the placer
(Delete). "Place all as shown" turns every label as drawn into a pin, so nothing
moves but what is dragged; Undo steps back. Save writes the positions to the map's
`market.labelPins` as an ordinary git diff. Nothing is published until that is
committed and pushed.

Since December 8, 2026 each view keeps its own positions: each vertical axis at
each bubble size, `market.labelPins[axis][size][company]` with `size` either
`valuation` or `raised`. Bubbles differ in size between the two, so one set could
not suit both. Moving a name in one view never moves it in another, and Save
touches only the views changed since the last save, so saving one view never
changes how another is drawn. "Release all in this view" likewise clears only the
view on screen. (Before that date there was one set per vertical axis; on the
change it was copied into both bubble sizes.) Each position is relative to its own mark:
`{ "form": "stacked", "x": "right 2", "y": "middle 0" }` puts the label 2px right of
the mark's edge, centred on it. `x` is `right n`, `left n` (the label ends n px left
of the mark's edge) or `middle n` (its centre n px right of the mark's centre); `y`
is `below n`, `above n` or `middle n`. So when a score changes, the label moves with
its mark, and when a bubble grows, the label keeps its gap.

These rules look at what a reader sees of a pinned label: each line of text with
its 2px halo, not the label's box, which is empty beside a short line and around
the text. So a name may overlap another label wherever that label's box is empty.
A pinned label may run past the plot's edges, over the axes and into the margins
around the chart, but not off the map's frame, where the page would cut it off at
the sides or run it into the controls above and the key below. It may not hide its
own mark (it may sit on its own bubble where the bubble is tall enough), cover
another company's mark, come within 2px of another pinned label's text, run into a
quadrant name, or have a leader line through another mark or another pinned
label's text. A leader appears once a name sits more than 17px from its mark. The
tool shows a breaking position in red, with the reason, and checks every view
(each vertical axis at each bubble size) with the page's own fonts. A breaking
position can still be saved, since some look right although they fail a check: it
is saved with `"keep": true`, the site draws it where it was put, and Save lists
what it breaks. Only a name that would run off the map's frame is refused, since
the page would cut it off. Saving a position that holds clears `keep`. A broken
position in a view that was not changed is left as it was. The tool
also warns when a leader crosses another or a name with no leader sits nearer
another company's mark.

Pins are the owner's, like locked fields, and are never moved for them. When a change
to a map moves a bubble or adds or removes a company (the owner's rule since December
16, 2026), only the labels that need moving lose their pins: those of the changed
companies, and any pin that `npm run validate` or the label tests now flag. The placer
places those, and every other pin stays. If the placer cannot place a label cleanly,
the problem goes to the owner, and nothing is pushed until it is resolved.
`npm run validate` re-checks every view's pins at the design width,
with text widths estimated from the fonts (`scripts/lib/text-widths.mjs`, within
about a pixel), and warns about any that break, naming the company and the view: a
score change that moved a mark into another's way, say. On the site a broken pin
is placed automatically until the owner moves it, unless it was saved anyway
(`keep`), when it stays where it was put. A pin for a company no longer on
the map, for an axis the map does not have, or outside a bubble size (the old
one-set-per-axis shape) fails validation. Below
`DESIGN_MIN` every label is placed automatically, and so is every label while a
filter or search is on: the positions are arranged for the whole map, and with
neighbours hidden each name can sit right beside its own mark. The arranging tool
shows a filtered map the same way, and nothing on it can be dragged.

Labels carry a halo in the page colour rather than a box. Hovering or focusing a
company brings its mark, label and leader forward and dims the rest; a mark keeps
its white border on hover, and keyboard focus adds a ring. Keyboard focus shows the
same figures a mouse hover does.

On screens wider than 700px the map is the default view and the sortable company
list is one click away (`?view=table`). Since December 7, 2026 phones (700px and
narrower) show the list only, since the map needs more room than a phone has: the
Map / List switch and the chart options are gone there, and a line above the list,
in red since December 10, says to open the page on a computer to see the map. A shared `?view=map` link opens
the list on a phone and the map on a wider screen.
The list has one column per axis plus valuation and total funding, and its headers
sort: scores and money from high to low, names from A to Z, and a second click on
the same header turns the order round (since December 13, 2026; a link keeps it as
`order=reverse`). Companies with no figure stay at the end either way. A click anywhere on a row opens its profile. A coloured dot marks each company's focus beside a short ownership tag, and a
platform row shows one muted "Platform" across the money columns; the table fits
without sideways scrolling from a 1,024px window. Profiles open in a keyboard-accessible dialog, and the dialog is the whole
profile: founders (with LinkedIn links where a profile could be confirmed),
confidence notes, a "Why this figure?" explanation and every source (the latest four
stories show; older ones fold open). A company's own
address, `/<map>/<company>/`, forwards to its profile on the map, so links shared
before still land on the same company; the forwards stay out of the sitemap. Previous and next (or ← and →) walk the companies in the order
you are viewing them. Opening a profile adds one history entry, so the Back button
or a phone's back gesture closes it instead of leaving the site. The news feed
groups duplicate article URLs, follows the current filters, and draws only on
`news`; a roundup names its first two companies and counts the rest ("Instinct,
Town +7"). It opens on six articles, newest first, each naming a company the newer ones
do not; a button under them adds every other article dated in the four weeks to the
map's snapshot date and lists them all newest first, and the choice holds while
filters change. View settings persist in the URL, including an explicit map/list choice
across devices.

Company logos appear in the list and in profiles, in place of the letter tiles,
and never on the chart, where they would compete with bubble size. Each is the
company's own site icon (a home-screen icon where the site has one), fetched by
`npm run logos` into `data/logos/<market>/<company>.<ext>` and stored at no more
than 128px. A company whose site blocks automated reads, or offers only a tiny
favicon, gets its own App Store icon instead. `sources.json` beside the files
records where each logo came from. The fetch follows redirects one hop at a time
and refuses any hop to a private or local address, caps what it reads (5 MB for a
page, 1 MB for an icon), skips an SVG that carries scripts or outside links, and
never enlarges an icon when it resizes it. A logo shows on a white tile in both themes;
a company that publishes a dark-page icon (Hark, Odyssey) gets it, on a dark
tile, in dark mode. A company without a logo file keeps its initials.

### Link previews and the site icon

A link to the site, pasted into LinkedIn, X, Slack or iMessage, previews as a
1200×627 picture (`og:image`). The front page shows both maps; each map shows
itself, with its title, labels and key; a company link (`/<map>/<company>/`)
previews as its map. `npm run previews` takes these pictures: it builds the
site, lays each page out alone (`?card`) and screenshots it with macOS's own
WebKit through `scripts/snapshot.swift`, so no browser needs installing (set
`CHROME_PATH` to use Chrome elsewhere). The images live in `data/previews/`
with a manifest of what each was made from, and the build names any that a
data or template change has since made out of date. Run the command before
sharing a link after the data changes.

The site icon is `data/brand/icon.svg`, the same mark as the masthead's. To
change the logo, replace that file and run `npm run previews`, which also
makes `favicon.ico` and the opaque `apple-touch-icon.png` from it.

LinkedIn keeps a link's preview for about a week. After an update, paste the
link into LinkedIn's Post Inspector (linkedin.com/post-inspector) to refresh
it; posts already published keep the picture they had.

Every colour is a token with a light and a dark value; the site follows the
reader's system setting, or a `data-theme` on the root element.

The map is maintained in `templates/map.html`, `map.css`, `map.js`,
`map-model.mjs`, `label-layout.mjs`, `profile.mjs` and `site-search.mjs`; the build
(`scripts/lib/site.mjs`) writes each map's data into its page and builds the rest
into files every page shares, named by their content so a browser keeps each one
until it changes: `map.js` and the modules
it imports, joined by `scripts/lib/bundle.mjs` into one script that still loads
from `file://` (`assets/build/map.<hash>.js`), and `map.css`, the stylesheet of
every page (`assets/build/site.<hash>.css`). Each module imports by name what it
uses from another, and the joiner gives it only that. The title, tagline and
byline are written into the page, so its top does not move as the script runs.
`npm test` checks
the map's financial encoding, legend, hero figures, saved settings, filters,
article grouping, label placement, the shared profile renderer, the company
search's ranking, and that every link in the built site resolves, the search's
included.

There is no database and no backend. Data is JSON in git, and **the review queue is a pull request.**

```
data/markets/*.json   ← the only source of truth
      │
      ├── scripts/validate.mjs   schema + rules that a schema can't express   (CI, every PR)
      ├── scripts/build.mjs      → dist/ : the hub, maps, company forwards
      ├── scripts/preview.mjs    local server, see it before you push
      ├── scripts/admin.mjs      local form editor, writes back to the JSON
      ├── scripts/fetch-logos.mjs  company logos → data/logos/<market>/
      └── scripts/previews.mjs   link-preview images → data/previews/, icons → data/brand/

scripts/lib/   the logic those commands share, each with its own tests
      ├── validate-market.mjs    every editorial rule, used by validate, admin and tests
      ├── site.mjs               renders the whole site as data: path → HTML
      └── edit-company.mjs       what an admin save does to a company
```

Merging a PR deploys the site. Git gives you the review queue, audit log, version history and rollback for free.

## The data model

Two details carry the design:

**`source` on every figure**, not one citation per company. This is what lets a page say "as of Aug 2026, per TechCrunch" and mean it. The round has `source`; the valuation may carry its own `postMoneySource` (falling back to the round's), and total funding has `metrics.totalRaisedSource` with `metrics.totalRaisedConfidence`. What the profile links (the owner's call, December 15, 2026): the round links a page that shows it happened (an amount, a date, or a confirmation); the valuation links a page that states it, which may be the round's page; total funding shows no link, and its source stays in the data for the refresh and the validator. Only `http(s)` links are accepted anywhere.

**`locked`** is your manual override. Add a dot-path — `"locked": ["lastRound.postMoneyUsd"]` — and a refresh must leave that field alone; any change to it goes to you first. The admin editor's padlock buttons write this array, and rule 5 checks that every path resolves.

**The admin editor** (`npm run admin`) answers only on 127.0.0.1 and refuses a save
that does not come from its own page: each save carries a token made when the
editor starts, and the editor checks the address, origin and content type. Each
save also names the version of the file it was edited from, so a save made over
a newer copy (a second tab, or a refresh run meanwhile) is refused rather than
overwriting it, and the file is written whole or not at all. To record a new
round, tick "Record a new round": the current round moves into `earlierRounds`
first, its locks becoming a lock on the history, and the form starts empty. Without
the box, a save that moves the round's date later and also changes its series or
amount is refused, since that would overwrite a round rather than correct it. A save
no longer moves `market.asOf`: that stays with the refresh (step 10 below).

`confidence` is one of `reported | minimum | estimated | rumored | manual | undisclosed`. `minimum` is a lower bound: the source shows at least this much and the full figure is higher or not itemised, such as a total that counts only the one round made public. It is drawn with a plus ("$50M+") on the map, in the list and on the profile, and the profile labels it "At least". In the admin editor, a round size, valuation or funding total you type without attaching a new source is marked `manual` and locked automatically, so the UI never implies a citation that doesn't exist; a manual figure stays manual until a new source comes with it. The editor runs the same rules as `npm run validate` and refuses to save a change that breaks one (a manual valuation still needs its note, for example).

`postMoneyBasis` says what the valuation prices: a funding round (the default),
an announced acquisition, or `carried`. For an acquisition the map label shows just the figure; everywhere else
says what it is ("$8.2B deal" in the tooltip, "Acquisition price" in the list, its
own wording on the profile), so it is never mistaken for a round valuation. World Labs, which
AMD bought in a deal valued at $8.2B, is the only one so far.

`carried` is the owner's rule (December 9, 2026) for a latest round with no known
price: the valuation shown is the last known post-money valuation plus every
amount raised since. It is a lower bound when a round since has no amount, and
the note names the round it comes from (rule 16b). The map, list and tooltips
show it as a plain figure; the profile's "Why this figure?" says how it was
built. A second owner rule covers a round that mixes debt and equity without
saying how much of each: all of it is treated as debt, so the round's pre-money
valuation is shown as its post-money one, and total funding includes the whole
round (Simular, Autoscience, Crossmint's 2025 round).

`confidence` describes the **round**; `postMoneyConfidence` describes the **valuation**, falling back to `confidence` when absent. They are separate because a round can be well reported while the post-money beside it was typed in by hand — Pally's $5.2M seed is sourced to Dealroom, but its valuation is not. The company page reflects this: the round row cites Dealroom, the valuation row does not.

**`news` and `checks`** are separate. `news` is published coverage — articles,
announcements, data profiles — and feeds the research section. `checks` is the
verification log: pages an editor visited to confirm a fact ("Product availability
and features", dated the day it was checked). Checks stay in the data as the record
behind `lastVerified`; the site does not show them or ship them to the browser.
Validation rule 10 fails any news title that reads like a check.

`shortName` is an optional compact map label (`Copilot` for Microsoft Copilot);
`brand` is the consumer-facing parent a platform product is labelled with.

The market itself carries its presentation facts: `edition` (the map's number,
which orders the maps), `author`, `regions` (every company's `region` must be one
of them), `allDescription` (the line under the map title when every company is
shown), `featured` (the map that links from before the hub still open),
`judgedExcluded` and `excludedNonUS` (both shown under Methodology). A judged entry
for a company that was on the map also keeps `record`, `removedOn` and `outcome`
(see Who is included); none of the three is shipped to the browser.

**Earlier rounds** add up the 12-month figure and keep a company's funding
history; the site does not show them anywhere else. `earlierRounds` lists a company's other rounds announced in the
last year (series, amount, the day announced, confidence, source) and any older
round worth keeping, such as the round histories the owner supplied on December 9,
2026, with their investors and, where known, their post-money valuation
(`postMoneyUsd`, `postMoneyConfidence`). An owner-supplied history is locked
(`earlierRounds` in `locked`). `judgedExcluded[].rounds`
keeps the rounds of a company that left the map in that year, and
`lastRound.newMoneyUsd` gives the fresh money when `amountUsd` is a cumulative
figure, such as an extension that restates the whole round (only that part counts).
None of them is shipped to the browser; profiles and total funding are unchanged.

A `manual` figure was entered by hand from a source that is not public. A round known only from such a source needs no public link (`source` may be null); its amount is locked (rule 4c) and, when it falls in the last 12 months, counts in the 12-month figure like any other. The map, the list and the tooltips show it like any other figure; the company profile labels it *"Entered manually"* and the note explains it. The profile shows no link beside it, even when the data keeps a public page that dated the round (the owner's call, December 15, 2026). When such a page states the same figure, the figure becomes `reported`, with the page's number; when the page gives another number, the owner is told. Since December 9, 2026 (the owner's request) the label stands alone: no "source not public" line, and the valuation box keeps its usual colours. Manual figures stay locked, so a refresh never replaces them.

**Scores** live in `axes.<axis key>`: the `score`, its `rationale` (shown on the
profile), and its structured evidence: `product`, the product and version scored
("Genie 4"), and `evidence`, the pages from the company's `checks` the score rests
on. Neither of the last two is shown on the site. They are required for every score
changed from December 15, 2026 on and are added to the others as each map is
reassessed; a rationale must still name its product, and the anchor it meets when it
sits between two (rule 8).

**Round dates**: `date` is the day a round was announced; `closedOn` and
`reportedOn` give the day the deal closed and the day the press first reported it,
where those differ (rule 21; see Round dates under Editorial policy).

## Validation rules

`npm run validate` enforces the JSON Schema plus the editorial rules it can't express:

| # | Rule |
|---|------|
| 1 | Any confidence other than `undisclosed` or `manual` must carry a source |
| 2 | A stated post-money must carry a source, unless it is openly hand-entered (then rules 4 and 4b apply) |
| 3 | `platform` companies must not carry a valuation — a parent's market cap is not a bet on one product |
| 4 | An `estimated` or `manual` valuation must carry a note explaining the basis |
| 4b | A `manual` valuation must be locked, so a refresh cannot overwrite it |
| 4c | A `manual` round amount must be locked, like a manual valuation |
| 5 | Every `locked` path must resolve to a real field |
| 6 | No date may be later than `market.asOf`, including verification checks |
| 7 | A platform must carry a `parent` description |
| 8 | Every score carries a rationale, shown under it on the profile. A score between two anchors names in its rationale the anchor it meets (the highest at or below it). A score's `product`, where given, is named in its rationale, and each `evidence` page is one of the company's `checks`. A score changed from December 15, 2026 on (by its `scoreLog` entry) has both |
| 9 | Every `category` must be one of `market.categories` |
| 10 | A news title that reads like a verification check (“… checked September 26, 2026”) belongs in `checks` |
| 11 | *(warning)* A platform should carry a `brand` for its map label |
| 12 | Every company scores exactly the market's axes; no axis may reuse a name the page payload already uses |
| 13 | Every company's `region` must be one of `market.regions` |
| 14 | An independent's total funding cannot be smaller than its last round |
| 15 | A reported, estimated or rumored total needs `totalRaisedSource`; a manual total must be locked |
| 16 | An acquisition price (`postMoneyBasis: "acquisition"`) must state the figure and carry a note saying whose deal it is and whether it has closed |
| 16b | A carried valuation (`postMoneyBasis: "carried"`) must state the figure and carry a note naming the round it comes from |
| 17 | `lastVerified` must be the date of the newest entry in `checks`, or null when there are none |
| 18 | Every score change is logged in `market.scoreLog`: entries are dated on or before `asOf` and never in the future, run oldest first, name a real axis, change something, follow on from the entry before (each entry's old score is the previous entry's new one), are never repeated, and the newest entry for each score matches the score shown |
| 19 | An earlier round (`earlierRounds`, `judgedExcluded[].rounds`) is dated on or before `asOf` and, for a company, not after its `lastRound`; a round with an amount cannot be `undisclosed` (nor can `lastRound`); a round that is not `undisclosed` or `manual` carries a source; a valuation on an earlier round has a source or is `manual`, and an estimated or manual one has a note; `newMoneyUsd` is no larger than `amountUsd` and the round's note explains it |
| 20 | A judged entry for a company that left the map has `record`, `removedOn` and `outcome` together; the record names its company id, that company is no longer on the map, `removedOn` is on or before `asOf`, and the record passes the same schema as a company on the map |
| 21 | A round's `closedOn` and `reportedOn` (any round, wherever it is kept) are on or before `asOf`; `closedOn` is not the announcement day itself, and `reportedOn` is before the announcement (`date`) |
| — | Scores are whole numbers from 0 to 100 in steps of 5 (schema) |
| — | A platform carries no total funding (a parent's capital is not the product's); only one market may be `featured`; market ids are unique; every market defines `categories` |
| — | Against the published site (`origin/main`, or `VALIDATE_BASE`): a locked value may not change unless the run says the owner approved it (`npm run validate -- --owner-approved`, or `OWNER_APPROVED=1`), and a changed score needs a new `scoreLog` entry that starts from the published score. *(warning)* A company whose recorded rounds add up to less than before |
| — | *(warning)* Never verified, not verified in 60 days, or verified more than 7 days before the `asOf` snapshot the site displays (30 days when the watch saw every listed page of the company unchanged near the snapshot; past 30 days a full read is due either way) |
| — | *(warning)* Total-funding figures with no recorded source, listed in one line |
| — | *(warning)* Founders with neither a LinkedIn link nor a `linkedinSearched` date, listed in one line |
| — | Research files (see Research tooling): each ledger entry has a date read, a page without tracking parameters, a result and, unless the page was blocked, a quote of at most 200 characters; source lists name a real map and a known `kind` for each page, with no page listed twice; the blocked list is well formed. *(warning)* A ledger company on neither the map nor its judged-and-excluded list, or a listed page on a blocked site |

Rule 4 caught a real gap on its first run: Superhuman's $825M was marked estimated with nothing saying it was a pre-acquisition primary round rather than an exit price.

## Refreshing a map

There is no scheduled agent. A refresh happens when you ask for one, about weekly,
and nothing is published until you approve the push to `main`.

A refresh, for each map:

1. Runs the watch and reads the plan: `npm run watch -- --map <map>`, then
   `npm run report -- plan <map>`. The plan lists, for each company, the listed
   pages that changed since someone last read them, came back blank, blocked or
   walled, or have no recorded quote, the pages the watch leaves out (`watch:
   false`, read by hand), any stable fact the ledger says news has contradicted,
   and whether a full read is due: every listed page read, in the ledger or in
   `checks`, within 30 days. When the last watch run is out of date, or there has
   been none, every listed page goes to a reader. Any ledger finding that
   disagrees with a locked field goes in a "For the owner" section.
2. Reads first-party sources first: the company's site, blog and newsroom, and for
   platform products the parent's product blog. It reads every page the plan lists,
   and every page of a company whose full read is due. A page the watch found
   unchanged needs no reading unless the news says otherwise.
3. Looks for news from the last 90 days and for new launches, for every company
   whatever the watch says, and confirms any aggregator claim (Dealroom, Crunchbase
   and similar) against the company or tier-1 reporting before it changes a figure.
4. Checks facts by how often they change. Volatile facts (shipped features,
   availability, pricing, traction, status) are confirmed at every refresh. Stable
   facts (founders, founding year, rounds already announced) are re-read only when
   news or a page contradicts them.
5. Writes every finding to the research ledger as it is made, confirmations
   included: `npm run research -- add …` with the company, the claim, the page, the
   date read, the result and a short quote (see Research tooling below).
6. Records what it read as a dated entry in `checks`. `lastVerified` is the
   newest check's date (rule 17), so a "last verified" date always points at a page
   someone actually read. Watch results are never checks. A site that cannot be
   reached keeps its older date, and `npm run validate` warns about it.
7. Leaves locked fields alone and reports any conflict with them.
8. Keeps every round of the last 12 months: when a new round replaces `lastRound`,
   the old one moves into `earlierRounds`; when a company shuts down or is acquired
   and leaves the map, its rounds go with it to its `judgedExcluded` entry. Any company
   that leaves keeps its full row there too (`record`, with `removedOn` and `outcome`). Rounds
   older than a year can be dropped from `earlierRounds`, except a locked history the owner supplied.
9. Looks for the LinkedIn profile of every founder it added, and of any founder
   `npm run validate` names as having no link. The company's own site, its accelerator
   page and the founder's homepage come first, then a search. A link is added only
   where the profile names the same person, company and role. When none can be matched, the
   founder gets `linkedinSearched` with the day of the search, and the warning stops.
10. Moves `market.asOf` to the refresh date and runs `npm run validate` and
   `npm test`. The 12-month figure is recalculated by the build.

A **score reassessment** (to check scores against the anchors, or when marks clump
on a gridline) reads the evidence for every company it scores, from ledger quotes or
the page itself. It never skips a company because the watch saw no change.
`npm run report -- peers <map> <axis> [score]` lists the companies on each anchor
with their rationales, and `npm run report -- company <map> <id>` shows one
company's funding (every round with its dates, investors, sources, note and locks)
and its scores against their anchors, with each score's product and evidence,
beside its ledger quotes.

### Research tooling

Nothing here is built into the site. It exists so a refresh reads less and keeps
what it found.

| File | What it holds |
|------|---------------|
| `research/sources/<map>.json` | The pages to read for each company: home, newsroom, blog, RSS, docs, pricing, product and article pages, each with its `kind`. `watch: false` leaves a page out of the watch; `note` explains a choice. The quotes the watch looks for come from the ledger, not from this list. |
| `research/blocked.json` | Sites that refuse scripted reading (Business Wire answers 403, Yicai was not approved, Bloomberg is paywalled). The watch skips them; a refresh reads them another way: in the built-in browser, in the owner's Chrome with their subscriptions, or through a syndicated copy, an archived copy or a filing. Until December 10, 2026, when the owner lifted the rule, a refresh did not work around these sites. |
| `research/ledger/<YYYY-MM>.jsonl` | Every finding, one JSON line each: `read`, optional `time` (UTC, added when the page is read the day it is recorded), `market`, `company`, optional `field`, `result` (`confirms`, `updates`, `new`, `contradicts` or `blocked`), `claim`, optional `value`, `quote`, `url`, optional `publisher` and `by`. An exclusion reason that states a figure, date or status gets a ledger line like any company's fact, under the excluded company's name in lower case, since `judgedExcluded` entries have no source field. |
| `research/watch/<map>.json` | What the watch saw for each page: status, a hash of its text, its length, the day it last changed, feeds found. No page text. |

Commands:

- `npm run research -- sources-seed [map]` adds the first-party pages the data
  already links to (the company's own site only), the blog or newsroom index they
  sit in, and feeds the watch has found. It never removes or rewrites a listed page.
- `npm run research -- add --market … --company … --result … --claim "…" --url … --quote "…"`
  appends one finding (`add -` takes JSON lines on stdin). Quotes are the page's own
  words, at most 200 characters: enough to find the fact again, never a copy.
  `--check "title"` (or `"check": "title"` in a JSON line, with a `publisher`) also
  records the visit in the company's `checks` and moves `lastVerified`, so one
  reading is typed once; a check may not be dated after the map's `asOf`. Every
  entry is checked before any is written, so a bad line leaves the files as they
  were, and an entry already in the ledger (the same in every field but `time`) is
  skipped, so a batch can be run again.
- **Settling a contradiction.** The plan lists a `contradicts` line until a newer
  line for the same field arrives. When the map changes, or the owner keeps it as
  it is, add that line: `updates` if the map changed, `confirms` if it stayed,
  dated the reading the decision rests on, with that reading's quote and a claim
  that says who settled it and when.
- `npm run research -- ledger <map> [id]` and `npm run research -- sources <map> [id]`
  print what is recorded; `npm run research -- check` validates the research files,
  as `npm run validate` also does.
- `npm run watch -- --map <map> [--company id]` fetches each listed page. It
  identifies itself as `source-watch` (set `WATCH_USER_AGENT` to change the
  wording), obeys robots.txt and the blocked list, never retries a refusal and
  waits between requests to one site. It follows redirects one hop at a time,
  checking each hop against robots.txt, the blocked list and private or local
  addresses, and reads at most 5 MB of a page.
- `npm run report -- company | peers | rounds | layout | plan …` prints short
  reports (`--json` for data): one company's funding and its scores against the rubric; the companies on
  each anchor with their rationales; the rounds in each map's 12-month window and
  those left out, with the reason; a count of hidden labels, overlapping marks,
  labels over other marks and marks outside the plot at the design width with the
  owner's pins, as a laptop shows the map, and at 960 and 720px laid out afresh
  (phones show the list; label widths are estimated); and the refresh plan.

**How the watch decides.** A page counts as unchanged only when someone read it on
or after the day its text last changed (after the moment, where both the reading's
`time` and the change are recorded) and every quote the ledger recorded at that
reading is still on it. Everything else goes to a reader: a changed page, a page
with no recorded quote, a missing quote, a page that comes back nearly empty (drawn
by script, or walled), a refusal, or an error. So each reading should leave at least
one quote in the ledger, or the watch can never clear that page.

**Watch results are not checks.** They never go in `checks` and never move
`lastVerified`. They change one thing: when the watch saw every listed page of a
company unchanged within 7 days of the snapshot, the staleness warning waits 30 days
instead of 7. Past 30 days a full read is due whatever the watch says.

The repository is public, so the ledger, the source lists and the watch log are
published with it when pushed.

## Editorial policy

**Who is included.** An independent or acquired company qualifies when it has
raised from venture investors other than accelerators, incubators or similar
programs (corporate venture arms and strategic or state funds count) and meets at
least one of three tests: at least $2M raised in total, a valuation of at least $5M,
or an investment from an established venture investor. An established venture
investor invests in startups as its business, has done so for at least three years
and has at least 20 public portfolio companies; individuals, angel syndicates,
family offices, celebrity funds, accelerators, incubators, fellowships, scout checks
and partners investing personally do not count. By the owner’s rulings, Pioneer Fund counts as established; Team Ignite Ventures, Pareto Holdings, Exitfund (mainly an angel syndicate) and scout funds do not. A company that fails these tests
still qualifies on material traction: revenue above $1M a year, or clear signs of
fast growth. Each fact must be confirmed by the company, an investor, an official
filing or tier-1 reporting, or come from figures the owner enters by hand; a data
provider's listing alone is not enough. Products inside larger companies are shown
as platform products and qualify on the map's criteria alone. Each map lists the
candidates it judged and excluded, with the criterion each one fails. A company that
leaves a map goes on that list with its full row saved (`record`), the day it left
(`removedOn`) and what became of it (`outcome`: shut down, pivoted, acquired, or
excluded while still operating), so its funding and history are never lost; the site
shows only the name and reason. A company whose team now works on another project
under a new brand counts as shut down, even if the old product is still sold;
one that changed its business under its own name counts as pivoted (the owner's
rule, December 9, 2026).

**Round dates.** A round is dated the day it was announced (`date`). A round
never announced is dated the day it was first reported. Where the deal closed on a
different day, `closedOn` gives that day, and where the press reported the round
before it was announced, `reportedOn` gives the first report; the profile note
says so as well, since the site does not show either field.

**Scores.** Every score is set in steps of 5 against the rubric anchors shown on the
map (0, 25, 50, 75 and 100 on each vertical axis; 0, 20, 40, 60, 80 and 100 on each
map's horizontal axis), with its reasoning shown under it. Scores are never moved
to tidy the chart: companies with identical scores are drawn apart around their
shared point, two of them one above the other (the first by id on top) and three
or more round a small circle. A pair on the plot's top or bottom edge (both at 0 or
100 on the vertical axis) sits side by side instead, the first by id on the left,
so both stay on the edge; a pair in a corner stays upright (the owner's rule,
December 8, 2026). Three or more tied on any edge of the plot go round a half
circle that opens into the plot, a quarter circle in a corner: the first and last
sit on the edge itself, half in and half out like any single company scored 0 or
100, and the rest inside, so no tied mark is drawn outside the plot over the axis
numbers (approved December 9, 2026). Crowded labels are the label placer's problem.
Where a tie still lands on another company's mark, the tied marks step a little
further apart, and marks of two different ties keep a gap wide enough for a leader
line to pass between them; on compact charts (under 700px wide) two ties one score
step apart share one circle, so every mark keeps a way out for its label's leader
line. On wider charts, where a small mark still ends up sealed in by its neighbours,
its circle turns just far enough to open a way out (December 23, 2026). A score
between two anchors says which anchor the company meets and what lifts it above, or
holds it below, the next. Since December 7, 2026, written lift criteria set how far
on every map (see each map's scope section): a company sits on the highest anchor one
of its shipped products fully meets, and only evidence of the next anchor lifts it,
by 5 for each piece of that anchor, or, where the anchor is one capability, by 5 when
shown in part and by 10 when shown in full but for one stated limit. Plans, more of
the anchor already met and evidence of a later anchor do not lift, and no score is
held below an anchor it meets. Only what has shipped is scored, including invite-only
betas and research previews; announced features are mentioned but not scored. Every change
to a published score since November 6, 2026 is logged in `market.scoreLog` with its
reason (rule 18), and `npm run validate` refuses a changed score with no new entry; the
log stays in the data and is not shown on the site.

**Figures entered by hand.** A figure with no public source is marked `manual`,
locked and explained in a note. The map shows it as a plain number; only the
profile says it was entered manually.

## Setup

1. Push this repo to GitHub. Public repos get unlimited Actions minutes; a private repo works too, since these jobs are small.
2. For deploys, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, plus repo variable `SITE_URL`.
3. Create a Cloudflare Pages project named `market-maps`. Free tier, unlimited bandwidth.

Until its secrets exist, the Deploy workflow is skipped with a notice rather than failing.

`npm run build` runs `npm run validate` and `npm test` first, so a broken rule or a
failing test stops a deploy. On Cloudflare Pages, and in the Actions deploy
(`REQUIRE_SITE_URL=1`), it also stops when `SITE_URL` is not set, since canonical
links, the sitemap and link previews need the site's address. The Validate workflow
runs on every pull request and every push to `main`, whatever files changed.

**Or let Cloudflare Pages build the site itself** (Workers & Pages → Create → connect this repository): framework preset *None*, build command `npm run build`, build output directory `dist`, environment variable `SITE_URL` set to the site's address. The Node version comes from `.node-version`. Leave the Cloudflare secrets out of GitHub so the Actions deploy stays skipped and the site is not deployed twice.

Total recurring infrastructure cost: a domain, about $12/year.

## Adding a market

Add `data/markets/<slug>.json` matching `schema/market.schema.json`, with the next
`edition` number. The build picks it up automatically, with no code changes: the
map appears at `/<slug>/`, gets a card at the top of the hub, and joins the
masthead switcher, the sitemap and the 404 page. Axes, categories, colours, scope,
exclusions and the `allDescription` line all come from the file (optional corner
names go in `market.quadrants`; the current maps have none); axis keys must not reuse a name the
page payload already uses (`npm run validate` checks).

Run `npm run logos` to fetch the new companies' logos (the tests check that every
company has one).

`npm test` then holds the new map to the same promises as the others: it validates
every data file, runs the label-placement checks against every map at every width,
and builds a third market to check every link in both link modes.

The rest of a new map, in order:

1. **Edition.** The next number, not one in use: `npm run validate` refuses two maps
   with the same edition.
2. **Source list.** `npm run research -- sources-seed <slug>` writes
   `research/sources/<slug>.json` from the pages the data already links to; add the
   newsroom, blog and pricing pages a refresh should read.
3. **Ledger.** Every fact read for the first time goes in the ledger as it is found
   (`npm run research -- add`, with `--check` for the visit), as in a refresh.
4. **Scope.** A "Scope of map <NN>" section in this handbook: what is in, what is
   out, and what each axis measures, with the anchors.
5. **Labels.** Arrange the labels for each vertical axis and bubble size
   (Arranging labels by hand), then check `npm run report -- layout <slug>`.
6. **Link previews.** `npm run previews` makes the map's share image and refreshes
   the hub's (the build warns while they are out of date).
7. **CLAUDE.md.** Its first line says how many maps the site has: update the count,
   and add a line only if the new map brings a rule of its own.
8. **Before the push.** As for any change (Seeing it before you push).

## Scope of map 01

US-headquartered companies only. A company is included if it acts on behalf of an *individual* (not a team), spans at least two life surfaces, and *takes actions* rather than only answering questions.

Out of scope: coding agents, enterprise and vertical copilots, companionship AI, and agent infrastructure. Notable non-US players tracked but excluded: Manus (Singapore), Today AI (China), Fyxer (UK), Orbits (Canada), Sones (UK), Emergent's Wingman (India), Animoca Brands' Minds (Hong Kong).

### Judged and excluded

Kept in the data (`market.judgedExcluded`) and shown on the site under Methodology, so the boundary stays falsifiable — each name fails a stated criterion, not a mood: Notion AI (two surfaces), Granola (takes actions), Glean and Sierra (on behalf of an individual), Replit Agent, tldraw computers, Microsoft Copilot Autopilot and Stanley (scope), Photon and Linq (scope: agent infrastructure), folk (scope: it is now a feed of AI characters, which is companionship AI), Skye (takes actions), Miso (two surfaces), Cora, Superhuman Mail and DoorDash's iMessage agent (two surfaces), Motion, Szn, Lindy, Pine and Yutori (on behalf of an individual: Motion now sells AI employees to businesses, Lindy an AI employee for the whole team, Pine its assistant to owner-led businesses, and Yutori Navigator, a computer-use model for companies and developers), Dia (takes actions), Voyage Labs (two surfaces: travel only), Jarvie and Continua (on behalf of an individual: assistants for whole group chats), Gemini agent and minis (on behalf of an individual: Workspace agents for business plans), Aesona (takes actions), AgentPhone (scope: agent infrastructure), Caddy, Comma, Iris, Rene, Ask Proxy and Maverick (no funding shown yet), Ollie (still operating: it shut down on November 6, 2026), Inkling Interaction from Thinking Machines Lab (scope: a model for others to build on), and Martin (an active product: its founders now run Letterbook, and Martin, though still sold, is no longer developed).

Added in October 2026: **Superhuman Go**, a proactive assistant from Superhuman (formerly Grammarly) that drafts, sorts, schedules and updates across work apps, each action on your approval; **Microsoft Copilot**, the consumer assistant that books and buys through partner sites with your confirmation; and **Genspark**, a general agent that makes calls, handles email and produces documents. **Comet (Perplexity)** was judged *in* and added earlier: it acts across every authenticated site. Cora and Motion were on the map and moved to the judged list. **Manus** qualified on the criteria but is Singapore-based, so it falls to the US-only scope rule. **Muse** was already on the map.

Added in November 2026: **Simular**, whose agent Sai works a computer (its own in the cloud, or your Mac or PC) through browsers, apps, files and terminals; **Yutori**, web agents that browse, fill in forms and run recurring tasks, with Scouts that watch the web and report back; **Pine**, which phones companies, waits on hold and negotiates bills within limits you set; and **Underdog**, a private assistant that runs on your own computer and books, cancels and buys, asking first on sensitive tasks. Underdog had been on the judged list and moved onto the map.

Changed in December 2026: **Wabi**, Eugenia Kuyda's personal agent that plans, books and coordinates family, group and work life in one app, joined the map. Three rows left it. **Lindy** now sells itself as an AI employee for the whole team and **Pine** sells its assistant to owner-led businesses, so both fail "on behalf of an individual"; **folk** is now a feed of AI characters, companionship AI that is out of scope. Three rows were renamed after their products: Gemini Spark is now **Tasks in Gemini**, Persona is now **Agent** and Underdog is now **Loyal**. On December 7 the Claude entry became **Claude Duet**, Anthropic's proactive agent app, and is now scored on Claude Duet alone rather than on Claude Duet and the main Claude app together: its distribution falls from 60 to 25, because the Chrome extension, Excel add-in and Slack belong to the main app, while autonomy (80) and breadth (65) hold. The same day **ChatGPT** came to be scored on
dots alone: dots use the Health and Finances plugins and partner apps such as Instacart,
so breadth holds at 80, but 1-800-CHATGPT and WhatsApp reach the general ChatGPT, not a
dot; reached in ChatGPT, in Slack and by text in beta, its distribution moves from 55 to
60, as for Littlebird and Simular. On December 9, at the owner’s request, the row was
renamed **Dots in ChatGPT** after what it scores. **Tasks in Gemini** keeps distribution 100 on a
corrected basis: Task mode is not built into Gmail or Chrome, but it lives in the Gemini
app, Android's built-in assistant. The map has 28 entries. On December 9, at the owner’s
call, Martin left it: its founders now run Letterbook, an AI customer-support company
whose Y Combinator page calls Martin “our last product”, and Martin’s app was last
updated around January 1, 2026, leaving 27. On December 10 **Hello Haven** joined
it: Haven, a personal assistant you call, text, email or use in its apps, books
restaurants, places orders, handles returns and runs recurring tasks you set, after a
$15M pre-seed led by Mayfield, making 28. The same day, at the owner's call, two more
joined. **Maple**, a private AI whose desktop agent Maple Work finishes tasks across
your files, computer and 26 connected apps, after a $5.3M seed led by EPIC Ventures;
it had been held back while its agent was still to come. **Ambi**, from Mistlabs in
San Francisco, which follows your conversations when you switch listening on and runs
Tasks and Routines across your mail, calendar and messages, after $26M led by
Luminous Ventures and Huaqin; it waited until its privacy notice confirmed it is
based in the United States. That makes 30. On December 14, at the owner's go, three
more joined. **Fambot**, which turns school email into a daily plan and updates your
calendar when plans change, moved from the judged list: Ohai, which does the same, is
on the map, so those calendar updates count as taking actions. **Aside**, an AI
browser for Mac and Windows whose agent works in the accounts you are signed in to,
after a $6M seed with Vercel Ventures and Pioneer Fund. **Color**, a proactive
assistant that books, checks you in and pays with your OK, after a $12.5M seed. That
makes 33. Emergent's Wingman, an agent in WhatsApp, Telegram and iMessage, meets the
criteria, but Emergent calls itself Bengaluru-based. The same day Instinct's breadth
rose from 75 to 80 for paying bills, Maple's distribution fell from 25 to 0 on Maple
Work alone, and the inclusion rule lost "or credibly intends to". On December 15, at
the owner's call, **Yutori** left the map as pivoted: Scouts, its iPhone app and
Delegate are gone from its site, and it now sells Navigator, a computer-use model for
companies and developers, so it fails "on behalf of an individual". That leaves 32.

The **December 15 refresh** read every row again (Comet excepted: perplexity.ai refused
every route) and, at the owner's go, moved twelve scores. Grok Bot's autonomy rose from
60 to 85, since Bots have taken initiative and followed up since Grok Bot 1.0 and keep
working 24/7, and its breadth from 55 to 75 with restaurant, flight and hotel bookings.
Hark rose on all three axes (autonomy 60 with Scheduled Tasks, breadth 80 with bill pay
and Hark Card, distribution 50 with iMessage and RCS); Town to 65 and 60 (it texts you
first; group-chat reservations and family routines); Littlebird's breadth to 55 (Gmail,
Teams and files, at work and at home); Pally's autonomy to 65 (it books and buys itself,
runs automations and makes suggestions); Genspark to 60 and 50 (Workflows, and Claw in
WhatsApp, Telegram, Teams and Slack); and Siri AI's autonomy to 20 with iOS 27.3. Siri
AI's breadth stays 50: health and the home are pieces of the 100 anchor. Eight
candidates were judged and left off, and Minds joined the non-US list. The map stays at 32.

On **December 16** the Comet row became **Perplexity Computer**, read from pages the owner
saved in Safari since perplexity.ai refuses scripted reading. Perplexity's site now lists
Computer and its Teammates ahead of the Comet browser, so the row scores that agent, as
ChatGPT's scores dots and Claude's scores Duet. Teammates (a research preview since
November 6) keep a role, start work when something arrives, follow up and reach out
first: autonomy 85, from 20. You tag them in Slack, GitHub or Linear, use Computer by
email and call them by voice: distribution 50, from 25. Perplexity's pages show work
only, so breadth is 50, from 75, which the owner kept.

Also on December 6, **autonomy moved to six steps**: 0 acts when asked; 20 runs multi-step tasks but asks before anything goes out; 40 runs an errand end to end; 60 also runs background work you set up, such as schedules, routines and watches; 80 also works toward longer goals on its own initiative, following up and reaching out first; 100 is unchanged. Eleven agents had sat between 70 and 80. Scheduled and watching agents (Tab, Yutori, Town, Grok Bot, Simular) are now at 60–65, Poke and Martin, which also reach out first, at 70, Claude Duet and Instinct at 80, and Muse, Tasks in Gemini and ChatGPT at 85. Alexa+'s self-directed Thumbtack booking is still to come on Amazon's own page, so it is no longer counted.

**Between anchors** (December 7, 2026). As on AI Scientists, a score between two
anchors follows written lift criteria. A company sits on the highest anchor it fully
meets in a shipped product and is lifted toward the next one only by evidence of that
next anchor, never as far as reaching it. Each piece of the next anchor lifts by 5;
where the next anchor is one capability, it lifts by 5 when shown in part and by 10
when shown in full but for one stated limit. Evidence of a later anchor, more of the
anchor already met and plans do not lift, and no score is held below an anchor it
meets.

- *Autonomy* (steps of 20). Toward 20, chaining a lookup to an action lifts by 5.
  Toward 40, work that runs on its own, such as routines or reminders that go out by
  themselves, lifts by 5, and errands done end to end with a stated limit (Duckbill's
  human staff) by 10. Toward 60, check-ins it makes on its own lift by 5. Toward 80,
  working toward longer goals on its own initiative, following up, and reaching out
  first each lift by 5. Toward 100, running continuously on standing goals and acting
  with minimal oversight each lift by 5. An agent's own phone number, card or computer
  is how it runs errands, not a lift.
- *Distribution* (steps of 25). Being reachable by text, email or Slack is the 50
  anchor itself; reports that only arrive by email lift 25 by 5. Living inside the
  messaging apps you use is the 75 anchor whether it is one app or several; living
  inside one that is still rolling out lifts 50 by 10 (Grok Bot's X Chat). A built-in
  assistant reaching hundreds of millions rather than billions lifts 75 by 10 (Alexa+).
- *Context breadth* (steps of 25). Toward 50, reading whatever is on screen lifts by 5.
  Toward 75, the other part of life, bookings, and purchases each lift by 5. Toward
  100, payments, health, the home and travel each lift by 5.

Every company was checked against these on its evidence, with first-party pages read
again where a score depended on them. Thirty-one scores moved. On autonomy, Claude
Duet rose from 80 to 85, since it checks your apps every few hours on its own, as
ChatGPT's dots run continuously; Muse fell from 85 to 80, since booking and paying
belong to earlier anchors; Poke and Martin fell from 70 to 65, since each shows one
piece of the 80 anchor, reaching out first; Simular fell from 65 to 60, Tomo from 50
to 45, Fo from 45 to 40, Duckbill from 35 to 30, Alexa+ from 35 to 25, Littlebird and
Pally from 30 to 25, and Superhuman Go from 25 to 20, whose unprompted suggestions all
wait for you. On distribution, seven agents that live in several messaging apps or work
tools (Instinct, Superhuman Go, Martin, Fo, Poke, Tab and Agent) fell from 80 to 75,
since the 75 anchor already describes several; Littlebird, ChatGPT's dots and Simular
fell from 60 to 50, since being reachable by text is the 50 anchor itself; Yutori fell
from 35 to 30 and Comet from 35 to 25. On breadth, Superhuman Go rose from 45 to 50,
since it covers mail, calendar, documents and chat as the 50 anchor lists them, and
Duckbill rose from 55 to 60 for bookings and purchases; Alexa+ fell from 65 to 60,
Claude Duet, Grok Bot and Tomo from 65 to 55 (purchases only), and Poke from 75 to 55,
since its site shows no bookings or purchases. Microsoft's Autopilot is a Microsoft 365
agent for organizations, so it does not count for the consumer Copilot. Tasks in
Gemini and ChatGPT's dots on autonomy, Grok Bot and Alexa+ on distribution, and Muse,
Tasks in Gemini, ChatGPT, Fo, Genspark and Littlebird on breadth already followed the
criteria and keep their scores.

## Scope of map 02

Companies worldwide, judged on the same criteria; each profile gives the
headquarters. A company is included if it builds its own *world model* (a learned
model that generates an environment or predicts how one evolves; a physics or game
engine may run that world, but an engine alone, with no learned model building or
predicting it, does not count), the model
*responds to actions* (camera moves, controls or an agent's actions, not only a text
prompt), and *the model is the product*: offered to users, developers or customers
rather than used only in-house.

Axes: **interactivity** (renders ahead of time → responds live to actions, whether
from a player or a robot controller),
**generality** (one game or scene → any world from a prompt) and, as the alternative
vertical axis, **access** (lab demo → open weights). Focus groups: interactive worlds
and physical AI.

24 entries: World Labs, Odyssey, Decart, General Intuition, Runway, Moonlake AI and
Overworld (US); SpAItial (UK); Black Forest Labs (Germany); GigaAI, Manifold AI, Noiz AI
and PixVerse (China); and big-platform models from Google (Genie), NVIDIA (Cosmos), Microsoft
(Muse), Meta (V-JEPA 2), Tencent (HY-World; the row scores HY-World 1.5, and the profile also covers HY-World 2.0 and Hy-Nomas;
and WorldCrafter from its ARC Lab),
Alibaba (Happy Oyster, and ABot-World from its Amap unit; the row scores ABot-World 0.5 Iris), Ant Group (LingBot-World; the row scores LingBot-World 2.0),
JD.com (Echo-WM) and Kunlun Tech's Skywork AI (Matrix-Game). The Decart row scores
Oasis 3 Preview, its world model for physical AI.

Out of scope: video generators without camera or action control, robot and
self-driving companies whose world models stay in-house, robot policy models, and 3D
asset generators, game engines or physics simulators without a learned world model.
Judged and excluded:
Sora and Luma AI (responds to actions); Physical Intelligence, Reactor, Genesis AI and
Huawei CloudRobo-WM1.2 (builds a world model: Genesis AI's Genesis World loads 3D assets
into a physics engine, with no learned model building its worlds; Huawei's model, released November 30, runs as a robot policy that outputs
actions without showing the scene); Alaya Lab (funding: its EVOKE model is open, but
outside funding is not yet shown); Rhoda AI, Tesla, AMI Labs, Wayve, Veeda AI, Third
Dimension, One Robot, Embo and Baidu Apollo World (the model is the product: AMI Labs,
Veeda AI and One Robot have not released a model yet; Embo's Cortex (announced November 30)
and Rhoda AI's, Tesla's, Wayve's and Baidu's world models serve their own robots and driving
software); and PAN 2 (scope: it comes from MBZUAI, a
university rather than a company).

Changed in December 2026: **Manifold AI**, a Beijing company whose open-weight
WorldScape Policy models predict what a robot will see along with its next actions,
joined the map. Google's **Genie 4** reached the paid tier of the Gemini API, SpAItial's
API became self-serve, PixVerse R2's characters now react to prompts, and GigaAI's
GigaWorld-0 and GigaWorld-1 are scored as the Apache 2.0 open weights they are. The
LingBot-World row now scores version 2.0, whose weights bar commercial use. AMD
completed its purchase of World Labs on November 16, 2026, and on November 23 Amazon
agreed to buy the technology behind Decart's chip-optimization software and hire its
founders; Decart still offers Lucy and Oasis. The map has 21 entries. On December 9
PixVerse's valuation became $2B+, the figure it gave TechCrunch for its July extension.

On December 15 the owner decided the ChatGPT audit's World Models calls. The first
criterion now says what counts as a world model: a learned model must build the world
or predict how it evolves, and a physics or game engine may run it. Moonlake stays
under it, since its Reverie diffusion model predicts what a robot's cameras see inside
its simulator, and Genesis AI stays out. **Decart** is scored on Oasis 3 Preview instead
of Lucy 2.6, which edits live video: interactivity 60 to 65, generality 55 to 50, and
it moved from interactive worlds to physical AI, since Oasis 3 is built for self-driving
cars and robots.
**ABot-World** is scored on ABot-World 0.5 Iris, which streams at 21 fps: interactivity
50 to 60, generality 75 to 80 for events added by Prompt Switch. **Moonlake's** game
engine is no longer offered, so its generality fell from 55 to 50. Three entries joined:
JD.com's **Echo-WM** (September 9), Tencent ARC Lab's **WorldCrafter** (September 21)
and **Noiz AI**, a Shenzhen audio company whose Helix World (October 12) generates video
and stereo sound in real time. The map has 24 entries.

Also on December 6, **interactivity moved to six steps**: 0 renders ahead of time; 20 is a persistent world that does not react, or a planner too slow for the robot; 40 reacts step by step below real time; 60 reacts in real time for a minute or two; 80 does so through sessions of several minutes (three or more); 100 is unchanged. Happy Oyster, whose Directing Mode runs up to three minutes, is at 80. Genie 4 is at 65: Google DeepMind says it supports around a minute of continuous interaction, not the few minutes the map had said.

**Between anchors** (December 7, 2026). As on AI Scientists, a score between two
anchors follows written lift criteria. A company sits on the highest anchor it fully
meets in a shipped model and is lifted toward the next one only by evidence of that
next anchor, never as far as reaching it. Each piece of the next anchor lifts by 5;
where the next anchor is one capability, it lifts by 5 when shown in part and by 10
when shown in full but for one stated limit. Evidence of a later anchor, more of the
anchor already met and plans do not lift, and no score is held below an anchor it
meets.

- *Interactivity* (steps of 20). Each next anchor is one capability. Reacting live at
  a little under the real-time pace (15 or 16 steps a second) is the 60 anchor in full
  but for that limit, +10; reacting live where only the camera responds is the 60
  anchor in part, +5; about half the real-time pace is the 40 anchor itself. Sessions
  with no preset length, or a model built for long-horizon consistency, without
  published session lengths, show the 80 anchor in part, +5. Toward 100, staying
  consistent for many minutes and reacting to any action each lift by 5. Higher frame
  rates and lower latency are more of the 60 anchor and do not lift.
- *Generality* (steps of 25). Toward 100, four pieces each lift by 5: building
  worlds from text, an image and video; objects and events that react; characters
  that move and react; and physics that move and react, such as collisions and
  flowing water. Toward 75, worlds across many domains shown only in part (two
  domains from separate models) lift by 5, and in full but for one stated limit
  (only real physical settings) by 10. What a model learned from does not lift.
- *Access* (steps of 25). Open weights anyone can run, under a licence that bars
  commercial use, are the 75 anchor's commercial license in full but for that limit,
  +10 on the 50 anchor. Open weights under a commercial licence that excludes some
  regions or large users are the 100 anchor in full but for that limit, +10 on the 75
  anchor.

Every company was checked against these on its evidence, with first-party pages read
again where a score depended on them. Twenty-one scores moved. On interactivity,
ABot-World fell from 75 to 50 and Cosmos from 55 to 50, since each reacts live a
little under real time and longer runs do not lift; HY-World 1.5 fell from 70 to 65;
Lucy 2.6, Waypoint-1.5, Genie 4 and Matrix-Game 3.0 fell from 65 to 60, since faster
frames, lower latency and typed events do not lift the 60 anchor; and GigaWorld fell
from 10 to 0, since video that follows the actions it is given is the 0 anchor itself.
On generality, GWM Worlds 2 rose from 85 to 90, level with Genie 4, for characters,
events and physics laws that react; HappyOyster, PixVerse R2 and LingBot-World 2.0
rose from 80 to 85 for characters and events that react; Odyssey-3 rose from 75 to 80
for events; Waypoint-1.5 rose from 40 to 50, since it builds first-person game worlds
from any starting image, as Matrix-Game 3.0 does; HY-World 1.5 fell from 80 to 75,
Cosmos from 65 to 60, GigaWorld from 60 to 55 and V-JEPA 2 from 55 to 50. On access,
HY-World 1.5 fell from 90 to 85, level with FLUX 3 Action, and Muse and
LingBot-World 2.0 fell from 65 to 60.

## Scope of map 03: Agentic Commerce

Infrastructure built for AI agents to pay and buy. A company is included if it
*lets AI agents pay or buy* (moves money, issues credentials or completes checkout
for an agent, paying a payee the agent chooses; a service that holds providers' keys
and resells their calls does not qualify), is *built for agents* (the product exists
because software, not a person, is the buyer), and is *offered to others*.

Axes: **spending autonomy** (completes checkout with each payment approved → agents pay one another
with no person in the loop), **reach** (one merchant → any merchant on any payment
method) and, as the alternative vertical axis, **availability** (announced →
live at scale). Focus groups: payments and wallets, and checkout and catalog.

33 entries, 24 of them US-based. The edition also covers Shopify and Snaplii A2M
(Canada), Alipay (China), Razorpay (India), Adyen (Netherlands), Antom (Singapore),
SolvaPay (Sweden), Nevermined (Switzerland) and Ralio (UK). Added in November 2026: MoonPay
Agents, Amazon's AgentCore Payments, American Express ACE, Cloudflare Pay Per Use,
Antom Agentic Payments, t54 Labs, Sponge, Locus and Alchemy's AgentCard. Nekuda left
the map on December 5, 2026: its site and docs now offer only WebMCP tools for
merchants, with no wallet or payment product. Henry Labs left it on December 8, 2026:
its site and docs name no investor or round, the round a data provider lists could not
be confirmed, and two named app customers are not material traction. Monid left it on
December 15, 2026 under the reseller line (see below). Judged and excluded: Basis Theory,
Lithic, Marqeta, Highnote, Rain, Forter, Checkout.com, Klarna, Google Pay, Tempo and
the Machine Payments Protocol (covered on Stripe's row) and Pliant (built for agents:
Pliant's business cards are open to agents as one more channel, Klarna is a payment
option inside others' agent checkouts, and Google Pay is covered on Google's row),
Payman, and Microsoft's Copilot Checkout and ChatGPT's Instant Checkout, and Causa Prima
(offered to others: Causa Prima's agents pay a company's own supplier invoices, and
agent builders cannot use it), ShopAgentic, AgentShop, Azoma, Paymove, Channel3,
Nekuda, AIsa, Orthogonal, Monid, Nava, Lava and Beltic (lets agents pay or buy:
Paymove's agents sell rather than pay, Channel3's checkout is still coming soon, AIsa,
Orthogonal and Monid resell other providers' APIs to agents, Nava checks agents'
onchain trades, Lava now sells an AI assistant for office work, and Beltic verifies
agents arriving at a business's sites rather than letting them pay), Henry Labs and
PayOS (funding: not yet shown), X Pay (funding: $1M), and Prava and Locus (funding: a
grant and an accelerator only).

Changed in December 2026: **Agentcard**, a Y Combinator company that lets agents pay
with their users' own cards or cards it issues (not Alchemy's AgentCard, which the
map now labels Alchemy AgentCard), and **Snaplii A2M**, the agent payments of a
Toronto gift-card app, which lets agents spend a prefunded balance at more than
500,000 North American locations, joined the map. Catena Labs, now branded Catena,
opened self-serve accounts that pay any US bank account by ACH and wire; the OCC
conditionally approved its trust bank on September 18. Prava added Mastercard and
spending budgets for repeat purchases and works with any merchant checkout, though
going live still needs Prava's help. Alchemy's AgentCard dropped its beta label and
is live with no waitlist. **Ralio**, a London company whose agents pay suppliers,
invoices and payroll from a business's own accounts under rules set for each agent,
joined on December 6 after its $2.5M pre-seed (April 2026); it is drawn at
availability 25, pilots with partners, until it shows public sign-up. The map has 35
entries. On December 8 Henry Labs left it, since its outside funding is not yet shown,
leaving 34. The same day Prava's WTFund backing was corrected from a seed round to a
non-dilutive grant, with no equity taken and no amount stated, and SolvaPay's €2.4M
pre-seed, its only reported round, became its total funding. Later on December 8 the
inclusion rule changed (see Editorial policy): Prava and Locus left the map, since a
grant program and an accelerator are not venture investment, leaving 32. Sponge's
May 2026 seed, from 645 Ventures, Founders Future, Leonis Capital, Multimodal
Ventures and Kevin Moore, amount undisclosed, was entered by hand.

Changed on December 15, 2026 (refresh): **the reseller line.** The first criterion now
requires that the agent pay a payee it chooses, through a wallet, card, account or
protocol. A service that holds providers' keys and resells their calls to agents does
not qualify. AIsa was already judged this way; Monid, which sells agents third-party
tools from one workspace balance, left the map (`excluded`, its full row kept on its
entry), and Orthogonal stays off it. **TollBit**, which lets sites charge AI bots and
agents per use for their content (over 10,000 sites), joined at 60, 30 and 75 (reach
held to one category, content, at the owner's call), and
**AgentCash**, Merit Systems' local USDC wallet that agents pay x402 and MPP sellers
from, at 80, 50 and 75. Sapiom now offers only card purchases within a budget the user
sets, so its spending autonomy went from 60 to 40. Ralio's site, now at ralio.co, names
Faster Payments, Bacs and SEPA, so its reach went from 50 to 60, as for Natural and
Catena. The map has 33 entries.

Also on December 6, **spending autonomy moved to six steps** and its 0 was re-anchored. No company on the map only hands off to a person to pay, so 0 is now checkout with each payment approved; 20 pays without approval at one merchant or for one product a person budgeted for, or with any limits left to the app built on it; 40 spends within limits set in advance; 60 also pays per call or from cards or a balance funded in advance; 80 holds its own funded balance or wallet; 100 is unchanged. Razorpay moved from the limits step to 20 alongside Prava, because its UPI Reserve Pay limit is approved for one merchant, and Cloudflare Pay Per Use moved up to 60 with the other per-request payments.

**Between anchors** (December 7, 2026). As on AI Scientists, a score between two
anchors follows written lift criteria. A company sits on the highest anchor one of its
shipped products fully meets and is lifted toward the next one only by evidence of
that next anchor, never as far as reaching it. Each piece of the next anchor lifts by
5; where the next anchor is one capability, it lifts by 5 when shown in part and by 10
when shown in full but for one stated limit. A score is not held below an anchor it
meets, plans do not lift, and more of the anchor already met does not lift.

- *Spending autonomy* (steps of 20). Toward 80, a funded wallet or account for each
  agent, which it pays from by policy, owned by the person or organization rather than
  by the agent, lifts by 10. One balance that all of a user's agents or keys draw on
  does not lift (Snaplii A2M, Ralio), and an account opened for each agent does
  (Catena). Toward 100, agents being paid into their own wallets and needing
  no account, limit or approval from a person each lift by 5.
- *Merchant reach* (steps of 25). Toward 50, an opted-in network, or a set of more
  than 50 merchants or services, not shown to number in the thousands, lifts by 5.
  Toward 75, a network counted in the millions, or bank transfers that reach any
  account without the payee joining, lifts by 10. Toward 100, being live in more than
  one major region, a rail beyond cards (bank transfers or stablecoins) and other agents
  as payees each lift by 5. How agents pay, and which assistants can pay, are not whom
  they reach.
- *Availability* (steps of 25). Toward 75, availability in full but for one stated
  limit, such as a rollout platform by platform, lifts by 10. Toward 100, live use
  inside widely used agents and stores, or at scale, lifts by 10 when the other half is
  not shown.

Every company was checked against these on its evidence, with first-party pages read
again where a score depended on them. Twenty-five scores moved. On autonomy, Skyfire
rose from 70 to 85, since its documentation gives each agent its own wallet and pays
seller agents into theirs; Natural from 80 to 85, since Accept lets an agent take
payments; and Crossmint from 60 to 80 for its agents' own stablecoin wallets. Snaplii
fell from 70 to 60, since its keys share the user's one balance. On reach, Stripe and
Sponge rose from 75 to 85 for stablecoin payments and, respectively, more than one
region and agents as payees; Crossmint rose to 80 for stablecoins; and Amex's kit rose
from 65 to 75, since Amex is accepted at 99% of US places that take cards. Mastercard
fell from 85 to 80, Visa from 55 to 50, and Henry Labs from 70 to 30, since its
documentation now lists the merchants it supports rather than any merchant by URL.
Firmly, Snaplii, Cloudflare, Nevermined, SolvaPay and Skyfire moved to 30, and Locus
rose to it, for opted-in networks or partner sets not shown in the thousands. On
availability, Stripe rose from 60 to 85, since any business can sell through agents
from its Dashboard and it runs inside Muse, Claude Duet and Facebook checkout; Skyfire
(60) and SolvaPay (65) rose to 75 and Mastercard from 70 to 75, since they meet the
anchor; PayPal rose to 60 and Google to 50; and Visa fell from 60 to 50, since Agentic
Ready is a testing program. Coinbase's x402, Kite, Sponge, Catena and Nevermined on
autonomy, Natural, Catena, PayPal, Google, Shopify and Kite on reach, and x402 and
Shopify on availability already followed the criteria and keep their scores.

## Scope of map 04: Robot Training Data

Companies whose product is training data for robot foundation models. A company is
included if it *produces training data for robots* (robot runs, recorded human work
or simulation), *the data is the product* (sold, licensed or released, not only used
for its own robots), and it is *built for physical AI*.

Axes: **real-world grounding** (generated → teleoperated runs on real robots),
**breadth** (one robot and task → many embodiments and settings worldwide) and
**openness** (contract-only → openly licensed). Focus groups: human capture, robot
teleoperation and simulation.

33 entries, 21 US-based; the edition also covers Config (South Korea), microagi
(Germany), Ropedia and Axis Robotics (Singapore), Humyn Labs (India), Lightwheel, GenRobot AI, AgiBot World and Galaxea's
Open-World Dataset (China), Toloka (Netherlands), Appen (Australia) and Encord's data
collection (UK). Added in
November 2026: GenRobot AI, Hub, Cortex AI, Maxinsights, Asimov, Praxis, Axonnic,
6thSense, and the physical-AI data lines of Toloka, Appen, iMerit and AgiBot, and
Galaxea's Open-World Dataset. Judged and excluded: Sunday Robotics, Tacta Systems,
Proception, Avatar Robotics, Genesis AI and X Square Robot (the data is the
product), Centific and CNTXT AI (produces training data), Bifrost (built for physical AI:
synthetic images for perception models), 6thSense (funding: below $2M, with no
established investor) and Asimov (funding: no amount shown, and none of its backers
counts as established).

Changed in December 2026: **Midcentury**, a New York lab that licenses about
2 million hours of first-person video plus gripper, glove and teleoperation data,
**Memories.ai**, whose paid contributors film real work with its LUCI Pin camera,
and **Luel's egocentric video**, a 20,000-task dataset from a data marketplace that
mostly sells speech, joined the map. Hub released HubEgo-100K, 20,113 hours of
first-person video under CC BY 4.0, so its openness rose from 25 to 75, and its
breadth rose from 60 to 75 now that its site lists 680+ tasks in 100+ industries.
Lightwheel's EgoSuite-Open100K, egocentric video with 3D hand pose under a licence
that allows commercial training, lifted its grounding from 30 to 40 and its
openness from 50 to 70. DoorDash now sells custom data collection to outside
buyers, so its openness rose from 10 to 25. The map has 29 entries. On December 8,
under the new inclusion rule, 6thSense left it: its reported pre-seed of about
$0.7M is below $2M, and none of its venture backers counts as established, leaving
28. The same day Midcentury's seed became the $15.2M round entered by hand, led by
Delphi Ventures and Andreessen Horowitz and dated to its September 23 announcement;
Praxis Robotics' $6M round of September 2026, Cortex AI's June 2026 seed and
Axonnic's 2026 round were entered by hand with their investors. On December 9 Asimov
left it: no amount, valuation or material revenue is public, and none of its backers
counts as an established investor, Exitfund included by the owner’s ruling, leaving 27.
On December 10 **Humyn Labs** joined it: a Bengaluru company founded in 2026 that
records people at work and at home with tracked hands, stereo depth and a wearer IMU,
and sells the footage as catalogue datasets and custom programs, after a $47M Series A
($26M of equity led by Accel and $21M of venture debt) and, by its own account, more
than $50M in annualized revenue. It brings India to the map's regions, making 28.
The same day, at the owner's call, **Axis Robotics** joined it: a Singapore company
whose contributors teleoperate robots in a browser simulator, across 11,000+ tasks and
7 robot types, and which also sells first-person video of real work, after a $12M seed
led by Hack VC, making 29. Its profile notes that contributors sign each run on the
Base blockchain and earn points the company plans to count toward a future airdrop.

On December 15, after a full refresh, four more joined at the owner's call, making 33.
**Encord's data collection**, the robot, teleoperation, first-person and handheld-gripper
collection of the London data-platform company (it was excluded while it collected
nothing itself), brings the UK to the map's regions. **Labelbox Terra** records
first-person and robot teleoperation demonstrations on seven capture rigs. **Claru**,
Reka's data business, pays 34,000+ contributors to film real life and work and released
RekaDaily-10k, 10,865 hours under Apache 2.0. **Physicl**, a US company with offices in New York, San Francisco and Paris that
raised a $10M seed led by Inovia Capital, renders synthetic scenes with ground truth on
every frame. X Square Robot stays out: its two 100-hour XRZero previews are research
releases from a corpus it has not released. Centific and CNTXT AI were judged and left
out: neither collects robot data itself. Twenty-one scores moved, each logged with its
evidence. Build AI's openness fell from 100 to 80, since its shop now sells the main
corpus and only Egocentric-10K and 100K stay open. iMerit's grounding fell from 80 to 50,
since its "teleoperation" dataset shows people filmed by cameras, not robots. Cortex AI's
fell from 90 to 85, since its robots are shown on set tasks at real sites rather than
doing the sites' work. Lightwheel and Memories.ai rose from 40 to 80 for handheld
gripper capture; Build AI and micro1 rose from 40 to 50, for camera-tracked hand pose
and touch-sensing gloves; and catalogs that now show more kinds of settings or continents lifted
breadth for Config, Mecka, microagi, Ropedia, Build AI, Human Archive, Lightwheel,
micro1, Toloka, Appen, iMerit and Axonnic. Scale's FineART lifted its openness from 25 to
80 and Appen's licensable catalog from 25 to 50. GenRobot's total funding rose to
$300M+, and Praxis's to the $8M it gives in its own job post.

Also on December 6, **real-world grounding moved to six steps**: 0 is fully simulated data; 20 is simulation built from measured objects and scenes, or real recordings expanded synthetically; 40 is video of people without measured actions; 60 is hand and body motion measured on people by gloves, motion capture or body-worn sensors; 80 is data in a robot's own form, from handheld grippers or teleoperation on set collection tasks; 100 is unchanged. The eight companies that shared 75 now split: the six glove and sensor companies (Mecka, microagi, Human Archive, Praxis, Axonnic and 6thSense) are at 60, GenRobot at 65, and Hub and Config, which add handheld-gripper or robot data to human motion, at 70.

**Between anchors** (December 7, 2026). As on AI Scientists, a score between two
anchors follows written lift criteria. A company sits on the highest anchor one of the
data lines it sells fully meets and is lifted toward the next one only by evidence of
that next anchor, never as far as reaching it. Each piece of the next anchor lifts by
5; where the next anchor is one capability, it lifts by 5 when shown in part and by 10
when shown in full but for one stated limit. Evidence of a later anchor, more of the
anchor already met and plans do not lift, and no score is held below an anchor it
meets, so first-person video sold beside gripper or robot data no longer holds a
company down.

- *Real-world grounding* (steps of 20). Hand and body motion tracked by cameras
  rather than sensors, or gloves that measure touch and force rather than motion, are
  the 60 anchor in full but for that limit, +10. Toward 100, robot runs at real sites
  or in field deployments, not shown doing the sites' own work, lift by 5; robots
  doing real work without described force data, or with force for only some phases,
  lift by 10.
- *Breadth* (steps of 25). Two kinds of settings rather than three are the 75 anchor
  in full but for that limit, +10; programs built to many customers' specifications
  show many tasks in part, +5. Toward 100, four pieces each lift by 5: whole-body data
  as well as manipulation; homes, workplaces and outdoors together; collection on
  several continents; and robot data on more than one kind of robot. A piece that is
  how a company meets 75 (several embodiments from hands to whole body) does not lift
  it again, and many countries do not lift a company that sits below 75.
- *Openness* (steps of 25). A public dataset gated by hand, or small next to the
  catalog, is the 75 anchor in full but for that limit, +10; a marketplace catalog
  for a dataset sold to order is the 50 anchor in full but for that limit, +10. Toward
  100, a large public dataset under a licence that allows commercial use, beside a
  main corpus that is not open, lifts by 5; an open dataset that is the only corpus,
  as for GR00T-Dreams, lifts by 10.

Every company was checked against these on its evidence, with first-party pages read
again where a score depended on them. Twenty-eight scores moved, most of them on
grounding, where companies now sit on their best data line. iMerit, Midcentury and
Toloka rose to 80 (from 55, 55 and 45) for teleoperation datasets, handheld-gripper
data and VR teleoperation; Config rose from 70 to 80 for HABIT's robot demonstrations
and GenRobot from 65 to 80 for its gripper recordings; Hub rose from 70 to 85, since
its robots also collect at real sites, level with Scale and Galaxea; Cortex AI rose
from 85 to 90, since its robots work in real workplaces, level with XDOF and AgiBot
World; Appen rose from 50 to 60 for measured wrist pose; and Lightwheel from 30 to 40
for EgoSuite's video. On breadth, Hub rose from 75 to 90 for whole-body data, several
continents and three kinds of robot; Memories.ai rose from 80 to 85, and Human
Archive, Scale, GenRobot and Praxis from 75 to 85, each for two pieces of the 100
anchor; Lightwheel, Asimov and Luel rose from 75 to 80 for one; Cortex AI rose from
60 to 75 for hand, body, manipulator and humanoid data; micro1 fell from 60 to 50,
since homes are one kind of setting; and Appen fell from 40 to 30. On openness, XDOF,
Config, GenRobot and Hub rose from 75 to 80, since their public datasets allow
commercial use; GR00T-Dreams fell from 90 to 85; Lightwheel fell from 70 to 60, level
with Ropedia, since both public datasets are gated by hand; and Luel fell from 40
to 35.

## Scope of map 05: AI Wearables

Body-worn devices whose main job is a personal AI. A device is included if it is
*worn on the body*, *the AI is the point* (an assistant or memory, not a health
tracker, display or camera with AI added), and it is *for a person's own use, on
sale or open for preorder*.

Axes: **always-on capture** (press to record → always-on audio and camera),
**agency** (records only → runs errands and transactions) and **availability**
(announced → mainstream retail in many countries). Focus groups: pendants, bands
and rings, and AI glasses.

23 entries, 8 US-based; the edition also covers Even Realities, Rokid, RayNeo,
Memoket, INMO, Xiaomi, Alibaba, Baidu, SwitchBot and Anker (China), Samsung (South Korea), NeoSapien (India), Looki (Canada), and Brilliant Labs and Halliday (Singapore). Added in November
2026: Brilliant Labs, Halliday, Baidu's Xiaodu AI Glasses, RayNeo iO and Looktech.
Judged and excluded: the OpenAI and Hark devices, Limitless Pendant, Humane Ai Pin,
Nirva and Lingverse's iKairos (on sale or open for preorder), Rabbit r1 and Meta's
Muse Charm (worn on the body), Mentra (for a person's own use), XREAL, Legato,
RayNeo X3 Pro, Snap Specs and NIMO (the AI is the point), Pebble Index 01 (funding:
no investors, and its 13,000 preorders at $75 come to under $1M), Solos AirGo
(funding: no outside funding or sales figures shown), and Looktech (funding:
Kickstarter preorders only).

Changed in December 2026: **Samsung Intelligent Eyewear**, camera glasses with Gemini
built in, sold in Gentle Monster and Warby Parker frames and on preorder in the US
before its December 10 release, **Memoket Gem**, an 11-gram recorder worn on the
wrist, from Shenzhen and on sale in the US since September, and **NeoSapien Neo 1**,
an always-listening pendant from Bengaluru, joined the map; Samsung's glasses left
the judged list. Plaud's agency rose from 30 to 75: Plaud Agent, relaunched in
November, posts to Slack, Notion, Linear and Google Calendar after you confirm.
Persona's wristband is now the **Agent Band**, shipping in early January 2027. The
map has 20 entries. On December 8, under the new inclusion rule, Looktech left it,
since Kickstarter preorders are not investment, leaving 19. The same day Halliday's
funding was corrected: the $45M valuation and $26M total it showed belonged to a
different Halliday, a blockchain company. It now shows Gyges Labs' own rounds, a
Pre-A of tens of millions of yuan from GSR Ventures (November 2024) and a Pre-A+
from Granite Asia and Bright Capital (announced November 2025), neither with a
disclosed amount. Friend's figures were entered by hand: a $5.31M seed in October
2024 at a $29.31M post-money valuation, and $9.71M raised in total.
On December 9, Halliday moved from Shenzhen to Singapore, the headquarters 36Kr gives
for Gyges Labs (its software and AI teams are in Silicon Valley), and Brilliant Labs’
latest round became the new funding from Goodwater Capital announced with Halo on
October 29, 2026, amount not disclosed.

Also on December 6, **always-on capture moved to six steps**: 0 listens or sees only while you press or
hold it; 20 wakes on a word, tap or gesture for short exchanges; 40 watches or listens continuously through a
live session you start, without recording it; 60 records whole conversations or meetings when you switch it
on; 80 listens all day by default; 100 is unchanged. Meta's and Samsung's glasses, whose live AI sessions you
start, are at 40. Five glasses that record and transcribe meetings when you start them (Even G2, Rokid,
Xiaomi, Qwen and Xiaodu) had been scored only on their wake words; they are now at 60 with Plaud, Halliday
and Memoket. RayNeo iO is at 70 for Lifelog, which captures audio all day once you turn it on.

**Between anchors** (December 7, 2026). As on AI Scientists, a score between two
anchors follows written lift criteria: a company sits on the highest anchor it fully
meets in a shipped product and is lifted toward the next one only by evidence of that
next anchor, never as far as reaching it. Each piece of the next anchor lifts by 5;
where the next anchor is one capability, it lifts by 5 when shown in part and by 10
when shown in full but for one stated limit. Plans do not lift, and neither does more
of the anchor already met.

- *Always-on capture* (steps of 20). Toward 20, a press that starts a recording
  running until the next press, rather than a hold, lifts by 5. Toward 80, listening
  all day once you switch it on, rather than by default, lifts by 10.
- *Agency* (steps of 25). The 50 anchor is met by pushing reminders, to-dos or
  insights to you unasked. Toward 25, talking with you about what it hears, without
  summarizing it or answering questions about it, lifts by 5. Memory, translation,
  visual answers and teleprompting are more of the 25 anchor and do not lift it.
  Acting in apps ranks above pushing reminders: each kind of action a product takes in
  a connected app, with approval, lifts 50 by 5, and filing its own notes, to-dos or
  events into other apps does not count. Toward 100, completing errands and
  transactions, such as bookings and purchases, while asking before each, lifts by 10.
- *Availability* (steps of 25). A shipping window is a plan and does not lift. Toward
  100, being in shops (its own, an optician's or a retailer's) and not only online lifts
  by 5, and sales in many countries lift by 5.

Every company was checked against these on its evidence, with first-party pages read
again where a score depended on them. Thirteen scores moved. On agency, Persona's
Agent and Qwen Glasses rose from 80 to 85, since they complete bookings and purchases
and only ask before each; Even G2 rose
from 35 to 50, since its AI Cues show context for a name or reference unasked during a
conversation, as Halliday's glasses do; Rokid, Brilliant Labs' Halo and Looktech fell
from 40 to 25, since their lifts came from translation, visual answers and memory,
which are more of the 25 anchor; and Friend fell from 10 to 5, since it talks about
what it hears without summarizing it or answering questions about it. On availability,
Omi, Halliday and Memoket rose from 75 to 80 for sales in many countries, and Xiaomi's
and Alibaba's Qwen Glasses for being in shops; Sandbar fell from 35 to 25, since its
shop gives a shipping window rather than saying its rings have shipped. The agency of
Xiaomi and TAYA, the capture of TAYA and RayNeo iO, and the
availability of Even Realities and Rokid already followed the criteria and keep their
scores.

**December 15 refresh** (approved by the owner). Four rows joined, taking the map to
23: **Looki L1**, a clip-on camera wearable from Toronto backed by a Series A of more
than $20M led by Ant Group; **INMO GO3**, translation and meeting glasses from Chengdu,
whose C rounds came to nearly RMB 1 billion in 2026; and two platform products,
**SwitchBot AI MindClip** (OneRobotics, HKEX: 6600) and **Anker soundcore Work**
(Anker Innovations, SZSE: 300866), clip recorders like Plaud's NotePin. Looki is at
65 for capture: one press records video, and Auto Mode samples clips all day once
switched on, all-day capture shown in part. NIMO's display glasses were judged and
excluded, and Meta's Muse Charm is carried, not worn. Six scores moved: Samsung's
availability rose from 25 to 80 (on sale since December 10, online and in shops),
Sandbar's from 25 to 50 (shipping in the US only) and RayNeo iO's from 75 to 80
(official stores in seven markets); Rokid's agency rose from 25 to 85, since its China
app pays, buys movie tickets, hails rides and shops on JD.com, the same evidence as
Qwen's; Xiaomi's rose from 55 to 60 for voice control of Xiaomi devices; and Bee's
capture fell from 80 to 70, since a press turns it on. Plaud, RayNeo and Rokid now show
valuations of at least $1B (Plaud's CEO to the WSJ; RayNeo's unicorn announcement;
Conant Optical's HKEX filing), the Agent Band's $100M became reported with TBPN
Digest's interview, Friend's $5.31M seed amount was entered by hand, and the
pendants group's description no longer says "without a camera".

**December 16** (approved by the owner). The leads left after the refresh were read.
Xiaodu's agency rose from 25 to 55: Baidu's own store page shows its glasses reminding
you of what you asked them to keep and switching home devices and cameras by voice,
the 50 anchor and one kind of action, as for Xiaomi. Persona's 85 stays: Agent's calls
and bookings already run in its iMessage beta, before the band ships. Plaud's founding
year (2021) and co-founder Charles Liu, Rokid's 2026 strategic investors, and Brilliant
Labs' seed date (June 27, 2023) and fourth co-lead were added or corrected.

## Scope of map 06: AI Scientists

Companies building AI that conducts research itself. A company is included if its
system *runs research steps itself* (the AI chooses the next experiment, computational
or physical, from the last results, whoever runs it), is *aimed at discovery*, and is
a company or product line rather than a one-off paper.

Axes: **research autonomy** (runs one cycle for people to review → runs
open-ended research programmes on its own, in software or in a lab), **scientific range** (one assay → any science) and
**access** (in-house only → open source). Focus groups: lab in the loop, and
computational.

34 entries, 19 US-based; the edition also covers Chemify, Hiverge, LabGenius and
Orbital Industries (UK), ChemLex and Drylab (Singapore), Sakana AI (Japan), Atinary (Switzerland), Altrove, Iktos
and Owkin (France), Dunia Innovations (Germany) and XtalPi, DP Technology and Insilico Medicine's LabClaw (China).
Added in November 2026: Atinary, Chemix, Orbital Industries, Altrove, Owkin, XtalPi,
Google's Computational Discovery, Iktos, Synfini, LabGenius, ChemLex, Insilico's
LabClaw, Synthetic Sciences, ChemPilot, Autopoiesis, Aemon and DP Technology.
Judged and excluded: CuspAI, Harmonic, Tetsuwan Scientific, Arctoris, Entalpic,
Helical, Warp Sciences and Leash Biosciences (runs research steps itself), Google's AI co-scientist (runs research
steps itself: it proposes hypotheses but runs no experiments), NanoForge AI, Tacit Labs,
Mirendil, Polaron, Ginkgo Cloud Lab, Inherent and Discovered Materials (runs research
steps itself, all judged December 15), C5R (funding: outside funding not yet shown),
FutureHouse (a company: a non-profit lab
whose AI scientist work moved to Edison Scientific), Kebotix (a company: it is still
filing with the SEC but has shown no product, customer or result since 2022), Chemix (a company: its site is parked and its team now points to
a data-center software company), Elicit and NeoCognition (aimed at discovery).

Changed in December 2026: **Chemix** left the map, since chemix.ai now redirects to a
parked page and its team's profiles point to Teserac, which sells data-center
software. Autoscience's Mira, introduced in January and missed in November, opens
through an email sign-up, so its access rose from 25 to 50. Autolab now starts with a
call and works alongside each customer's engineers instead of offering an early-access
sign-up, so its access fell from 50 to 25; Orbital Industries opened a waitlist for
CurieOS, so its access rose from 25 to 50. Sakana's scores now rest on The Agentic
Scientist (AI Scientist-v3), released under the Apache 2.0 licence in October; on
December 7 the row was renamed **The Agentic Scientist (Sakana AI)** to match, with its
scores unchanged and the old name kept as a search alias. The same day **Intology**
came to be scored on Locus throughout, the system its site leads with, instead of Zochi
for autonomy and Locus for range: Locus runs a loop that changes its own methods toward
a metric people set, so its autonomy falls from 80 to 60, while range (35) and access
(20) hold.

Also on December 6 the **autonomy scale was re-anchored**. Its old 0 and 25 steps
described tools that help with research steps, which the inclusion rule leaves off,
so no company could score below 50 and 18 of 29 sat at 75. Now 0 is one full research
cycle for people to review; 25 is cycle after cycle with people directing each round;
50 is a closed loop toward a target or evaluation people set; 75 is an investigation in
which the AI forms and revises its own hypotheses, chooses its experiments and reports
what it found; 100 is unchanged. Every company was rescored on its evidence. Edison's
Kosmos, Intology's Zochi and Autopoiesis' Columbus-1 run investigations (75). Sakana's
Agentic Scientist (65) and Phylo's Biomni Swarm (55) sit between. Most self-driving
labs and machine-learning research agents, Lila, Mira and Medra among them, run closed
loops (50). Periodic Labs, whose AI does not yet choose its experiments, Iktos, Potato
and ChemPilot run cycles that people direct (25), and seven companies run one cycle at
a time (0).

Also on December 6, **Hiverge** and **Discovery Loop** joined the map. Hiverge,
founded in Cambridge by the DeepMind researchers behind AlphaTensor and FunSearch,
sells the Hive, which evolves algorithms against a customer's own metric (autonomy
60, range 50, access 25); it raised a $40M Series A led by Plural with NVIDIA.
Discovery Loop, Jeff Dean's public benefit corporation, raised a $1.2B seed led by
Radical Ventures and Khosla Ventures and has shipped nothing publicly; it is scored on
what it has shown of its in-house system, more than 5,000 automated improvement loops
on its own machine-learning work (autonomy 50, range 25, access 10). The map has 31
entries. On December 9 Synthetic Sciences stayed, since Pioneer Fund, in its seed, counts
as an established investor; that $1.4M seed was entered by hand from a source that is
not public.

Later on December 6, **research autonomy moved to six steps**: 0 is one full research cycle for people
to review; 20 is cycle after cycle with people directing each round; 40 is a closed loop toward a target or
evaluation people set; 60 is such a loop in which the AI also chooses its own approach, changing the
methods, code or protocols it tries; 80 is an investigation in which it forms and revises its own
hypotheses and reports what it found; 100 is unchanged. The thirteen closed loops split: Lila, Radical AI,
Chemify, Autolab, Atinary, LabGenius, ChemLex and DP Technology choose the next test toward a set target
(40), while Medra, which revises its own protocols, and Mira, Ascent, Aemon and Computational Discovery,
which change their own code or methods, are at 60. Phylo's Biomni Swarm is at 65, Sakana's Agentic
Scientist at 70, and Kosmos, Zochi and Columbus-1 at 80 (Intology moved to 60 on
December 7, when its row came to score Locus).

**Between anchors** (December 7, 2026). On this map a score between two anchors
follows written lift criteria. A company sits on the highest anchor it fully meets in
a shipped product and is lifted toward the next one only by evidence of that next
anchor, never as far as reaching it. Plans, aims and uses named without results do
not lift.

- *Research autonomy* (steps of 20). Each piece of the next anchor that the product
  shows lifts it by 5: toward 20, proposing the next round from the results; toward
  40, rounds that run without a person approving them; toward 60, changing its own
  methods, code or protocols; toward 80, forming and revising hypotheses that explain
  its results, choosing which kinds of experiment or analysis to run, and reporting
  what it found and why; toward 100, choosing its own questions, and discoveries
  confirmed outside the company. A piece counts only inside the product's own loop,
  not in a separate single-cycle mode. Where the next anchor is one capability, it
  lifts by 5 when shown on part of the work and by 10 when the company states it for
  the whole loop without describing how it works.
- *Scientific range* (steps of 25). Fields count when the product has published
  results or named customer work in them. A further subfield or science lifts the
  anchor met by 5 for a single result or case and by 10 for sustained work there
  (several results, a product line or a dedicated lab); from 0, each further problem
  type lifts by 5.
- *Access* (steps of 25). From own use, work with outside organizations lifts by 10,
  a named partner by 5 more and published results from that work by 5 more. From
  partnerships, invitation-only accounts on the product itself lift by 10. From 50, a
  free tier open to anyone lifts by 5, and software that companies set up and run
  themselves, sold by quote, lifts by 10. A lab or service the company runs for its
  clients by contract counts as partnerships (25), however many clients pay for it;
  invited accounts where clients use the system themselves lift it by 10; 50 needs a
  product researchers can apply for and use themselves (December 15, 2026).

Every company was checked against these on its evidence, with first-party pages read
again where a lift depended on them. Ten scores moved. Insilico's LabClaw rose from 0
to 5 on autonomy, since it proposes the next round from its results; Medra from 60 to
65, since AI Experimentalist chooses the kinds of experiment in a campaign; and
Autopoiesis from 80 to 85, since Xchg Labs confirmed Columbus-1's Bluetooth findings.
Autopoiesis' range fell from 75 to 30: Columbus-1 has two published results, in
computer security and rocket design, and the interpretability work once counted as a
third is the team's study of its own model. Edison's range fell from 60 to 55 (one case
outside biology and medicine) and Synthetic Sciences' rose from 25 to 30 (one
protein-binder screen). On access, Potato fell from 55 to 50, since its free tools now
go to select users on request; Periodic Labs fell from 15 to 10 (one unnamed industry
partner); Altrove rose from 10 to 25, since it now offers partnerships; and Hiverge rose
from 25 to 35 for invited accounts on the Hive. Radical AI's range and the access of
Intology, Autopoiesis, ChemPilot, Discovery Loop, XtalPi Science and Atinary hold, with
rationales reworded to the criteria. The companies still on anchors match an anchor's
description exactly; most self-driving labs, for instance, choose the next test toward a
set target and nothing more, so they stay at 40. On December 7 the owner asked for the
same practice on the other five maps; each scope section sets out its criteria.

**December 15, 2026 refresh.** The inclusion rule now reads "the AI chooses the next
experiment from the last results, whoever runs it": Potato stays, since in closed-loop
mode it picks each next round and people run it, and Entalpic and Helical stay off,
since each ranks candidates once and people decide what to test. Three entries joined:
**Dunia Innovations** (Berlin, a closed-loop electrocatalyst lab with an $11.5M seed;
40, 25, 25), **Microsoft Discovery** (a platform, generally available on Azure since
June 2, 2026; 50, 60, 75) and Anthropic's **Claude Science** (a platform, on the same
footing as Drylab; 0, 50, 75). Five scores moved under the criteria above: Phylo's
autonomy fell from 65 to 60, since its hypothesis tournaments run outside Biomni
Swarm's loop; Autolab's range fell from 15 to 0, since working on any of a customer's
workloads is still one problem type; Discovery Loop's access fell from 10 to 0, since
sharing results privately is neither outside work nor published results; and Synfini
and ChemLex fell from 50 to 25 on access under the service rule. Discovery Loop's
autonomy stays at 50: its code changes are stated for the whole loop without being
described, which lifts it by 10. Radical AI's $10M round is now a pre-seed dated March
2024, as AIM Media House reports, with the July 10, 2024 date kept as its closing day.
The map has 34 entries.

## Scope of map 07: Robot Foundation Models

Companies building general-purpose AI that turns what a robot senses and is told into
what it does. A company is included if it *builds a robot foundation model* (a learned
model whose output is the robot's actions), the model is *general-purpose* (trained for
many tasks or several kinds of robot, not one fixed job), and it is a company or product
line *showing it on real robots*, not a one-off paper. Robot makers whose robots run
another company's model, single-application autonomy, world models that do not choose
actions (see World Models), training-data sellers (see Robot Training Data) and
academic models with no company behind them are left off.

Axes: **embodiment range** (one robot → any robot body, including ones it never saw),
**task autonomy** (short skills on command → whole shifts of paid work, unattended) and
**access** (lab only → open weights for commercial use). Focus groups: models for any
robot, built for other makers' robots, and robot makers' models, which run the maker's
own robots.

Embodiment range counts kinds of robot body a model runs: single arms; two-armed
stations and semi-humanoids on a fixed base; mobile manipulators (arms on a wheeled
base, wheeled humanoids included); humanoids on legs; legged robots; wheeled or tracked
bases; drones; and vehicles and heavy machines. Hands and grippers are end effectors,
not kinds. A model *runs* a kind when its maker shows it controlling one; training data
from a robot does not count.

31 entries, 16 US-based; the edition also covers AgiBot, Galbot, Galaxea, X Square Robot,
Spirit AI, Astribot, Sharpa, Delta Intelligence, Ant Group's LingBot-VLA and Xiaomi-Robotics-1
(China), Sereact and Black Forest Labs' FLUX 3 Action (Germany), Genesis AI (France),
RLWRLD (South Korea) and Machenta (UK). Eight are platform products: Google DeepMind's Gemini Robotics, NVIDIA's
Isaac GR00T, LingBot-VLA, Hugging Face's SmolVLA, Xiaomi-Robotics-1, FLUX 3 Action, the
Toyota Research Institute's Large Behavior Models and Tesla's Optimus. Black Forest Labs is
a private company whose main business is image and video models, so its robotics model is
drawn as a product line, as Toloka is on Robot Training Data. Judged and excluded: Apptronik
and Boston Dynamics (builds a robot foundation model: their robots run Gemini Robotics,
FieldAI's models and TRI's Large Behavior Models), CarbonSix (general-purpose: SigmaKit
trains a separate model for each factory task), Huawei CloudRobo-WM1.2 (shown on real
robots: its open-weight model, released November 30, has only simulator results so far),
Mind Robotics and Archon Robotics (shown on real robots: no demonstration of either one's
model yet), Agile Robots (builds a robot foundation model: its humanoid runs NVIDIA's
GR00T) and Covariant (a company building it: Amazon hired its co-founders and licensed its
models in August 2024, and nothing has been shown since). The map was built on December 10,
2026, with every row read that day, and had its first full refresh on December 23, 2026,
when Eka Robotics, Astribot, Tutor Intelligence, Machenta and Sharpa joined.

**Between anchors.** As on the other maps, a company sits on the highest anchor one of
its shipped models fully meets and is lifted toward the next only by evidence of that
next anchor, never as far as reaching it. Each piece of the next anchor lifts by 5; where
the next anchor is one capability, it lifts by 5 when shown in part and by 10 when shown
in full but for one stated limit. Evidence of a later anchor, more of the anchor already
met and plans do not lift.

- *Embodiment range* (steps of 20). Each step up to 80 is one more kind of body, so a
  kind the company names but does not show (LeKiwi for SmolVLA, mobile manipulators for
  Sereact) lifts by 5, and a kind shown only in simulation (GR00T N1.7's mobile
  manipulator) lifts by 10. Toward 100, control of robots never seen in training without
  new data, shown only in simulation, lifts by 10 (Skild AI), as does such control shown
  in the real world on a few robots that the maker says is not yet consistent on complex
  tasks (π1). Zero-shot control of new
  robots of a kind already counted (Dream-1) is evidence of the 100 anchor and does not
  lift a company below 80.
- *Task autonomy* (steps of 25). Toward 75, three pieces each lift by 5: long multi-step
  jobs of several minutes or more; doing them end to end in settings never seen; and
  recovering from its own mistakes. A long job counts when its maker publishes its length,
  in words or as a full video (Spirit v1.8's salad), so long tasks named without one do not
  lift (WALL-OSS-1.0, Gemini Robotics 2.5, Lumo-2). Toward 100, three pieces each lift by 5: whole shifts
  unattended; at customer sites; doing paid work. A company that has not met 75 is not
  lifted by shifts of paid work (Dyna-1's 24-hour runs, Figure's BMW shifts, Sereact's
  24/7 cells), and tests in settings a company calls new without saying what was new
  show the 50 anchor in part (LingBot-VLA, Galaxea's G0.7), as do new tasks shown only in
  simulation (RLWRLD's RLDX-1.1) and new tasks done with help from remote staff (Tutor
  Intelligence).
- *Access* (steps of 25). An API described on a company's site but not offered
  self-serve shows the 75 anchor in part, +5 (Skild AI); downloadable weights whose
  licence is not stated, beside code under a licence that allows commercial use, are the
  100 anchor in full but for that limit, +10 (AgiBot's EgoCraft). Weights under a company's
  own licence whose terms sit behind a sign-up gate are self-serve but not shown to allow
  commercial use, so they stay at 75 (FLUX 3 Action). Waitlists, promised open releases
  and plans to license do not lift.

## Known gaps

As of December 13, 2026: every map is dated December 13. That date comes from the
fixes of the ChatGPT audit,
which re-read only the pages behind those fixes; every other company keeps the date
it was last read, and `npm run validate` warns where that is more than a week old.

- **Figures entered by hand.** 24 valuations across five maps were entered by hand
  from sources that are not public: twelve on AI Scientists, six on Personal AI
  Agents, three on Agentic Commerce, two on AI Wearables and one on World Models.
  Six of them are carried valuations, the last known valuation plus the money raised
  since (Owkin, LabGenius, DP Technology, Hiverge, Crossmint and Ohai.ai). 21
  funding totals were entered by hand too, and five latest rounds carry the owner's
  figures (Crossmint, Autoscience, Synthetic Sciences, Ohai.ai and Intology).
  Duckbill's, Midcentury's and SpAItial's rounds show the amounts their linked pages
  report ($33M, $15M and $13M) instead of the owner's $32.7M, $15.2M and $14.38M;
  Duckbill's and SpAItial's valuations and Midcentury's investors are still the owner's.
  Figures are marked `manual`, everything entered by hand is locked,
  and each profile labels them "Entered manually".
- **Old figures still size some bubbles.** Duckbill's latest public round is from
  2023, Iktos's from March 2023 and Friend's from October 2024. Owkin is drawn at a
  carried $1.65B built on its 2022 round, because its December 2024 round has no
  known figures. Rye, bought by Jolly at an undisclosed price, and bootstrapped
  companies such as Plaud have no figure and are drawn hollow. World Labs is drawn
  at the $8.2B value of AMD's all-stock purchase, which closed on November 16, 2026,
  beside companies drawn at round valuations.
- **Figures that disagree with the company's own.** Chemify says it has secured more
  than £110M (about $150M) including grants; the manual total is $140.65M. It is
  left as entered. Sapiom gives its total as $50M, while the rounds on file add up
  to $50.75M because SiliconANGLE reported its seed as $15.75M. GigaAI's valuation is
  carried from its April 2026 Series B1, since no price was given for its June round.
- **Genspark's** June 2026 round is cited from its Business Wire release as
  republished by 01net, because Business Wire and Dealroom refused automated reading
  when it was entered.
- **Non-US coverage** was researched for Agentic Commerce in November 2026, and
  Xiaomi's and Alibaba's glasses joined AI Wearables then; Samsung's glasses,
  Memoket (China) and NeoSapien (India) joined it in December, and Humyn Labs
  (India) and Axis Robotics (Singapore) joined Robot Training Data on December 10. The November candidate review
  added companies from China, Singapore, France, Switzerland, the UK, the Netherlands
  and Australia to the other worldwide maps; they may still miss non-US players.
  Personal AI Agents covers US companies only.
- **Totals that are lower bounds.** For PixVerse, GigaAI, GenRobot AI, Iktos, RayNeo,
  Ralio, XDOF and Lightwheel, earlier rounds are not itemised, so total funding shows what is public
  and is drawn as a lower bound ("$50M+"). Lila Sciences' Series B and Brilliant
  Labs' Goodwater round have no disclosed amount. Wabi, Humyn Labs, Hello Haven,
  Axis Robotics and Maple show their one public round. Hub's total is the "more than" figure the company
  states, Natural's the "over $40M" it states, RayNeo's the "more than 1 billion yuan"
  it announced in January 2026 (its December Series C gave no amount), and
  Genspark's total is Dealroom's "more than $645M". Rokid's total is the more than
  RMB 2 billion (about $286M) it has raised since 2014, as reported on 36Kr, and its
  latest round shows only Conant Optical's RMB 180M part.
- **Details not public.** Hub's total is the more than $20M the company states on
  its Y Combinator page; Loyal's (formerly Underdog's) headquarters city is not
  stated. Sponge, ChemPilot, Aemon, Cortex AI and Axonnic, whose rounds were entered
  by hand without an amount, are drawn hollow; Synthetic Sciences' $1.4M seed was
  entered by hand from a source that is not public. Memoket's and Halliday's rounds
  were reported only as tens of millions of yuan, so they are drawn hollow too, as
  are Loyal (a first round led by a16z, amount not disclosed) and Plaud (no funding
  disclosed; it qualifies on revenue). Autolab's investors were entered by hand from
  a source that is not public. A Series A of about $60M for Radical AI has been
  reported by R&D World but not confirmed, so its latest round is still the July 2025
  Seed+. Insilico Medicine names no headquarters: its site lists offices in
  Cambridge (Massachusetts), Hong Kong, Abu Dhabi and Shanghai, and LabClaw is filed
  under China, where Insilico is listed in Hong Kong.
- **Founders and LinkedIn links are incomplete.** Two independent companies
  (AgentCash and Autolab) list no founders. On December 23, 2026, 64 of the
  276 founders had no LinkedIn link: each was searched for that day
  (`linkedinSearched`) and no profile could be confirmed. A link is added only where the
  profile names the same person, company and role. Of the 93 links added that day, 45
  were read on the profile itself while signed in (the last 12 on December 24), 37 came
  from the company's own site or the founder's homepage, and 11 rest on LinkedIn's search
  listing, which itself names the company and the founding role; the ledger says which.
- Map 02's platform research models (Cosmos, Muse, V-JEPA 2) are updated less
  often than the startups. Microsoft has published nothing new on Muse since
  April 2025.
- Axis scores are editorial judgments against a published rubric.

---

Educational use only. Figures are compiled from public reporting and may be inaccurate or out of date. Not investment advice.
