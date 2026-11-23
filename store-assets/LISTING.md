# Chrome Web Store listing — Arena.ai Plus v4.0.0

Everything needed to update the store listing. Images are in [`output/`](output/) (regenerate with `render.ps1`).

> `store-assets/` is not part of the extension — leave it out of the upload zip.

---

## Summary (short description, max 132 characters)

```
Real API prices, context length, Bang for Buck, model age and generation alerts for Arena.ai leaderboards. Show or hide any column.
```

(Same text as the `description` in `manifest.json` — 131 characters.)

---

## Description

```
See what every model really costs — right inside Arena.ai's leaderboards.

Arena.ai tells you which models are best. Arena.ai Plus tells you which ones are worth it. It adds the columns Arena leaves out, a value score built on Arena's own cost data, and alerts so you never sit staring at a generation again.

★ BANG FOR BUCK
One score for how much quality you get per dollar.
• Built on Arena's measured median cost per task (or per image / video) — the real cost, including how many tokens a model actually uses, not just its list price.
• Quality first: near-top models that cost less win, never cheap mid-table filler.
• 🥇🥈🥉 medals mark the three best-value picks on every leaderboard.
• Hover any score to see the model's score, cost and value.

★ REAL API PRICES
The actual price per 1M input tokens and per 1M output tokens for every model, straight from Arena's own data. Arena's list only shows a blended price and an estimated cost per task.

★ CONTEXT LENGTH
Every model's context window (1M, 200K…), sortable. Arena knows it but only uses it as a filter.

★ MODEL AGE & MODALITIES
How many days since each model first appeared, and icons for what it takes in and puts out (text, image, audio, video).

★ GENERATION ALERTS — NOT IN ARENA.AI
Waiting on a long code generation? Switch tabs. When a battle, side-by-side or direct chat finishes, Arena.ai Plus sends a desktop notification and flashes the tab title. Arena.ai on its own only shows an in-page toast, which you only see once you're back on the tab.

★ YOUR COLUMNS
A Columns button sits right next to Arena's Filters. Show or hide any column — Arena's own Score, Cost per task and Blended price included — and your choice is remembered. The same switches are in the extension popup.

★ EVERY LEADERBOARD
Built for all 20 Arena leaderboards: Text, WebDev, Image-to-WebDev, Vision, Search, Document, every Agent index (Overall, Coding, Work, Chat, Task Outcome, Steering, Tool Use, Alignment), Text-to-Image, Image Edit, and all three video arenas. Image and video boards show only what's useful there.

★ PRIVATE BY DESIGN
No accounts, no tracking, no data collection. Arena.ai Plus only reads the public leaderboard page you're viewing and public model data from OpenRouter. Settings are stored in your browser.

Not affiliated with Arena.ai. Prices, scores and costs come from Arena.ai's public leaderboards; model age and modalities from OpenRouter and Arena's leaderboard changelog.
```

---

## What's new in 4.0.0 (for release notes / the store's update text)

```
Rebuilt for Arena.ai's new leaderboard design.
• New Bang for Buck: based on Arena's measured cost per task, quality-first, on every leaderboard (incl. agents, image and video).
• Real input/output API prices and a new Context Length column, from Arena's own data.
• Columns menu next to Filters: show or hide any column, including Arena's.
• Works on all 20 leaderboards, including the Agent indexes.
• Model age now also uses Arena's changelog (much better image/video coverage).
• Fewer permissions: no more "Read your browsing history" warning.
• Generation alerts kept — Arena.ai still doesn't send browser notifications.
```

---

## Images (upload in this order)

| # | File | Size | Alt text / caption |
|---|---|---|---|
| 1 | `output/01-hero.png` | 1280×800 | Arena.ai Plus adds real API prices, context length, Bang for Buck, model age and modalities to Arena's leaderboard |
| 2 | `output/02-bang-for-buck.png` | 1280×800 | Bang for Buck scores each model's quality against Arena's measured cost per task |
| 3 | `output/03-columns.png` | 1280×800 | Show or hide any column from the Columns menu or the extension popup |
| 4 | `output/04-notifications.png` | 1280×800 | Get a desktop notification when a battle or chat finishes in a background tab |
| 5 | `output/05-every-board.png` | 1280×800 | Works on all 20 Arena leaderboards, including the Agent indexes |
| — | `output/promo-small.png` | 440×280 | Small promo tile |
| — | `output/promo-marquee.png` | 1400×560 | Marquee promo tile |

Store icon: `icons/icon128.png` (unchanged).

---

## Privacy practices tab

**Single purpose:** Adds pricing, value and model-detail columns plus generation-complete alerts to Arena.ai's leaderboards and chat.

**Permission justifications**

| Permission | Why |
|---|---|
| `storage` | Remembers which columns are shown and whether alerts are on (synced via `chrome.storage.sync`), and caches Arena's public changelog for a day (`chrome.storage.local`). |
| Host: `https://openrouter.ai/*` | Fetches OpenRouter's public model list for model release dates, context windows and modalities. |
| Content script on `https://arena.ai/*` | Adds the columns to the leaderboard pages, reads the public leaderboard data those pages already contain, and detects when a generation finishes to send the alert. |

**Data usage:** Does not collect or transmit any user data. Remote code: none.

The `tabs` permission was removed in 4.0.0 — this also removes the "Read your browsing history" install warning.
