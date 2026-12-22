# The RWA Market Quiz – Twenty Questions

**Twenty questions drawn from published research and dated market readings.**

The [RWA Market Quiz](https://rwaquiz.com/) reads [RWA Research](https://rwaresearch.info/) whenever someone opens the quiz. It adds new questions automatically, replaces corrected answers and removes superseded figures. The cover shows the research edition date, market reading date and question count.

Each answer has an explanation and source. The browser handles the clock, streak multiplier, 50/50 lifeline, scoring and shareable result card.

---

## How it plays

Three toggles on the cover, all independent:

| Setting | Options | Effect |
|---------|---------|--------|
| **Mode** | Random 20 · Daily challenge | Daily seeds the RNG from the date – same draw and option order for the same local date, settings and data snapshot |
| **Topics** | Mixed · Market · Issuers | Mixed draws 10 from each category; a single topic draws all 20 from one |
| **Pace** | Chill 45s · Normal 28s · Blitz 15s | Per-question countdown. Running out reveals the answer and scores zero |

Each round draws 20 distinct prompts. Where available, each topic includes a question from the newest research, a market reading and a historical example.

**Keyboard:** <kbd>1</kbd>–<kbd>4</kbd> to answer, <kbd>Enter</kbd> or <kbd>Space</kbd> to advance.

### Scoring

```
gained = round( (100 + speed) × multiplier )
  speed      = round(120 × timeRemaining / duration)   →  0–120, answer faster to earn more
  multiplier = 1 + 0.1 × min(streak − 1, 10)           →  1.0× to 2.0×, caps at an 11-answer streak
```

A perfect, instant, unbroken 20 tops out at **7,590 points**. Wrong or timed-out answers score nothing and reset the streak to zero. The streak counter bursts confetti at 3, 5, 10 and 15+.

The **50/50 lifeline** is once per run and multiple-choice only – it dims two wrong options and is disabled on the other question types.

### Question types

Four formats, mixed into every run. The draw guarantees a minimum of the non-multiple-choice ones (~30% of each category's slice, floor of 2) so a run never comes out as twenty identical MCQs – see `drawCat()` at [index.html](index.html).

| Type | Archive count | How it works |
|------|-------|--------------|
| **Multiple choice** | 64 | Four options, shuffled at render. Correct answer flashes green, wrong shakes |
| **Higher / Lower** (`hl`) | 6 | Two labelled sides, pick the bigger. Values stay hidden until you commit |
| **Guess the number** (`slider`) | 5 | Drag and lock in. Scored on **relative** error against a per-question tolerance (15–30%), and the reveal tells you how close you got |
| **Order by size** (`order`) | 5 | Tap four items largest-first. All-or-nothing – the reveal ranks and colours each slot |

### Personas

The end screen grades you on the 20:

| Score | Persona |
|-------|---------|
| 18–20 | **The Insider** – could have written the report |
| 15–17 | **The Allocator** – would survive a due-diligence call |
| 11–14 | **Directionally Correct** – right shape, fuzzy decimals |
| 6–10 | **The Skimmer** – you've read the executive summaries |
| 0–5 | **The Tourist** |

If your market and issuer scores diverge by 3 or more, the persona picks up a line naming which side is the gap.

### Sharing

- **Emoji grid** – 🟩/🟥 in rows of five, Wordle-style
- **Share on X** – opens a tweet intent prefilled with score, persona, grid and points
- **Copy result** – same text to the clipboard, with an `execCommand` fallback for older browsers
- **Download card** – renders a 1200×630 PNG on a `<canvas>` (paper background, score, persona, result squares, R3 mark), waiting on `document.fonts.ready` so Fraunces and Inter land in the image rather than the fallbacks. See `makeCard()` at [index.html](index.html)

Best score and play count persist in `localStorage` (`rwaquiz_best_pts`, `rwaquiz_played`, `rwaquiz_sound`). The quiz does not send answers or scores to the research feed.

---

## Publication and refresh

The [Cloudflare Worker](worker.mjs) fetches two published files in parallel and embeds a snapshot in the page. Reloading the page checks both files again. An open tab checks `/questions.json` before a new round if its last check was over a minute ago. The bank stays fixed throughout each round, including the review.

- [data.json](https://rwaresearch.info/data.json) supplies current claims, dated forecasts, published institutional positions, fund redemption ratings and publication credits. Figures link to the individual evidence records. A report without structured claims can generate a publisher question. Add substantive findings to the research dataset to make them quiz questions. Private review queues and unstructured article prose are outside the feed.
- [observations.json](https://rwaresearch.info/observations.json) supplies the latest available date for each supported series. Shares, ordering and comparisons require matching dates. Individual readings carry their own dates.
- A failed request or incompatible feed falls back independently to the last validated questions available at that Cloudflare location. The cache retains responses for up to seven days and can evict them earlier. The cover identifies saved or unavailable data. With neither feed nor cache, the December 2026 archive provides 80 questions, 40 per topic.
- The archive keeps historical examples, including earlier issuer reports. The live bank excludes fixed questions covered by the feeds. New publications need no quiz commit, API key or scheduled job.

## Run and verify

```bash
node --test quiz.test.cjs
npx wrangler dev
```

Open the URL printed by Wrangler. Check the cover, play a round, inspect the explanations and compare the dates with the feeds. Opening `index.html` directly runs only the archive.

## Deploy

Cloudflare Workers Builds deploys `main` using [wrangler.jsonc](wrangler.jsonc). Check the GitHub build, then verify the live [questions endpoint](https://rwaquiz.com/questions.json) and quiz. The Worker bundles the page as text. Static-only hosting disables automatic updates.

---

## Editing the bank

Historical questions live in the `ARCHIVE` array at [index.html](index.html), grouped by comment banner. Every entry needs `c` (`'market'` or `'issuer'`), `q` (the prompt), `e` (the explanation) and `s` (the source line). An optional `ref` links to a section of rwaresearch.info, such as `#funds` or `research#forecast`. The rest depends on type.

**Multiple choice** – no `type` field. **`a[0]` is always the correct answer**; options are shuffled at render, so write them in any order you like as long as the right one is first:

```js
{c:'market', q:'Distributed (free-float) tokenized RWA value in May 2026:',
 a:['$31.4B','$12.8B','$58.9B','$94.2B'],
 e:'Distributed value hit $31.4B – up from ~$21.5B at the start of 2026…',
 s:'Binance Research · May 2026 (RWA.xyz data)'}
```

**Higher / Lower** – `val` is compared numerically and rendered with `fmtB()` (billions, rolling to `$XT` above 1000), so keep both sides in the same unit:

```js
{c:'issuer', type:'hl', q:'Bigger tokenized product by value?',
 left:{label:'Circle USYC', val:2.96}, right:{label:'BlackRock BUIDL', val:2.42}, e:'…', s:'…'}
```

**Slider** – `tol` is *fractional*, not absolute: `0.15` means within 15% of `answer`. `min`/`max`/`step` set the track, `dec` the displayed precision, `prefix` defaults to `$`:

```js
{c:'market', type:'slider', q:'Guess Citi’s 2030 tokenized-securities forecast:',
 answer:5.5, min:0, max:20, step:0.1, dec:1, suffix:'T', tol:0.2, e:'…', s:'…'}
```

**Order** – four items, scored strictly descending by `val`, all-or-nothing:

```js
{c:'market', type:'order', q:'Order these 2030 forecasts, largest first:',
 items:[{label:'BCG', val:14000},{label:'Citi', val:5500},…], e:'…', s:'…'}
```

Mixed rounds draw ten questions from each topic. A single-topic round draws six special questions and fourteen multiple choice questions. The archive has nine special market questions and seven special issuer questions. When fewer are available, the draw fills remaining slots with multiple choice.

**Design tokens** are CSS custom properties in `:root` at [index.html](index.html) – paper `#F2EBDD`, ink `#1A1816`, accent `#C44A36`, green `#4F7A54`, highlight `#F5E69A`, with Fraunces for display and Inter for text. The same palette drives the canvas card, but hard-coded as hex literals in `makeCard()` – change a token and you have to change it there too.

**Sound** is off by default (WebAudio oscillators, no audio files): a rising triad on correct, a low saw on wrong, a tick in the last five seconds, a fanfare above 14/20. The preference persists across sessions.

**Motion** respects `prefers-reduced-motion` – confetti, point floaters and the score count-up all switch off.

---

## Known limits

- **Daily mode uses the local date, not UTC.** `todayKey()` reads `getFullYear/getMonth/getDate` off a local `Date`, so "same 20 for everyone today" holds within a timezone but not across them – players either side of a date line get different sets at the same instant.
- **The answer key is in the page source.** `a[0]` is always correct, and the higher/lower and order values sit in the DOM at `opacity:0` rather than being withheld. The browser scores answers locally, so players can inspect the key in developer tools.
- **No Open Graph or Twitter card tags** – despite the built-in share buttons. A shared link renders bare, and the nicely-rendered PNG card has to be attached by hand. Four `<meta>` tags in `<head>` would fix it.
- **The run length is fixed** at `N_TOTAL = 20` ([index.html](index.html)) and referenced in copy throughout – changing it means touching the strings too.

---

Prepared by [Mike Blank](https://pl.linkedin.com/in/mishablank) · archive dated 22 Dec 2026. Sources cited per answer.
