# Market maps

This folder is the live project behind https://shamkhal.vc: seven sourced VC market
maps built by a static Node generator. Data lives in `data/markets/*.json`;
`README.md` is the handbook (`npm run docs` renders it into `docs.html`).

## Publishing

- A push to `main` on github.com/schamkhal/market-maps deploys the site through
  Cloudflare Pages. Ask before every push; an earlier approval does not carry over.
- Before asking, run `npm run validate`, `npm test`, and
  `SITE_URL=https://shamkhal.vc npm run build`, and look at the change locally
  (`npm run preview`).
- Never handle API keys or other secrets; the owner sets them.

## Working with the owner

- A question gets an answer and a recommendation. Change nothing until the owner
  approves.
- There is no scheduled refresh agent. The owner asks for a refresh, about weekly,
  and then for the push.

## Data rules

- **Refresh.** Read first-party sources first: company sites, blogs and newsrooms,
  and the parent's product blog for platform products. Look for news from the last
  90 days. Confirm any aggregator claim against the company or tier-1 reporting
  before changing a figure. Describe a company by its main business as its own
  site shows it.
- **Checks.** Record every page visited to verify a fact in `checks`, dated the day
  it was read. `lastVerified` is the newest check's date (rule 17). A page that refuses
  scripted reading is read another way: in the built-in browser, in the owner's Chrome
  with their subscriptions, or through a syndicated copy, an archived copy or a filing.
- **Research files** (README, Research tooling). Start a refresh with
  `npm run watch -- --map <map>` and `npm run report -- plan <map>`: read the pages it
  lists and every company due its monthly full read, and run the 90-day news search
  for every company. Confirm volatile facts (features, availability, pricing,
  traction, status) every refresh; re-read stable ones (founders, founding year, past
  rounds) only when contradicted. Write each finding to the ledger as it is made,
  confirmations included, with a quote of at most 200 characters
  (`npm run research -- add`). Watch results are never checks.
- **Reassessments** read the evidence for every company scored, from ledger quotes
  or the page. Never skip a company because the watch saw no change.
- **Figures the owner supplies** are their own estimates. Mark them `manual`, lock
  the path and explain them in a note. The map shows them as plain numbers; only the
  profile labels them "Entered manually", in the usual colours, with no link and no
  "source not public". When a public page states the same figure, it becomes
  `reported` with that page's number and link; when the page gives another number,
  flag it to the owner. Do not attribute them to any provider.
- **Figure labels.** Only "Entered manually" and "Rumored" are shown beside a figure.
  A lower bound shows a "+" ($50M+); reported and estimated figures are plain.
- **Profile links.** A round links a page that shows it happened (an amount, a date
  or a confirmation). A valuation links a page that states it; it may be the round's.
  Total funding shows no link.
- **Locked fields** are not changed without the owner's say.
- **Labels after a change** (owner's rule, December 16). When a change to a map moves a
  bubble or adds or removes a company, keep the owner's label pins and move only the
  labels that need moving: unpin those of the changed companies, and any pin that
  `npm run validate` or the label tests now flag, so the placer places them. If the
  placer cannot place a label cleanly, flag the problem to the owner and do not push
  until it is resolved.
- **Inclusion.** An independent company needs disclosed outside funding or material
  traction. Small products that have not raised money are left off. Platform
  products qualify on the map's criteria. Excluded candidates go in
  `market.judgedExcluded` with the criterion they fail. When a company's funding
  cannot be found, say "not yet shown", not "unfunded". A company that shuts
  down leaves the map and goes on that list. Any company that leaves keeps its
  full row on its entry (`record`, `removedOn`, `outcome`); the owner will later
  count startups that went out of business and the money they raised. A company
  whose team moved to another project under a new brand counts as `shut down`; one
  that changed its business under its own name, `pivoted`.
- **Dates.** A round is dated the day it was announced (`date`). A different closing
  day goes in `closedOn`, an earlier press report in `reportedOn`, and the note says
  so too (the site shows neither field).
- **Scores.** Whole numbers in steps of 5, set against the rubric anchors, each with
  a rationale. Never change a score to fix the layout; fix the label placer
  instead. Log every change in `market.scoreLog` with its reason (rule 18).
  - When the evidence matches an anchor's description, the score is that anchor.
    Companies with the same evidence get the same score.
  - A score between anchors names, in its rationale, the anchor the company meets
    and what lifts it above that anchor or holds it below the next.
  - Each rationale names the product and version it scores (Genie 4, not "Genie").
    A score you set or change also records them as `product`, and lists in `evidence`
    the `checks` pages it rests on (rule 8).
  - What counts: shipped features, including invite-only betas and research
    previews. Announced features are mentioned but not scored.

## Reading the handbook

The README is about 29K tokens; don't read it whole. `npm run handbook` lists its
sections with their sizes, and `npm run handbook -- "<title>"` prints one (several
titles print several). Read the sections the task needs:

| Task | Sections |
|---|---|
| Refresh a map | "Refreshing a map" (includes "Research tooling"), "Scope of map <NN>", "Editorial policy" |
| Judge a candidate or an exclusion | "Editorial policy", "Scope of map <NN>" |
| Score or reassess | "Scope of map <NN>", "Editorial policy" |
| Add or edit a round or figure | "The data model", "Validation rules" |
| A validate error or warning | "Validation rules" |
| Labels or the map page | "Exploring the map", "Arranging labels by hand" |
| Site, build or link previews | "The site", "Link previews and the site icon" |
| Before a push | "Seeing it before you push" |
| A new map | "Adding a market", "The data model", "Validation rules" |
| Limits and open problems | "Known gaps" |
