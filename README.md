# Arena.ai Plus <img src="icons/arenaaiplus-icon.svg" width="36" align="top">

*Formerly known as LMArena Plus*

[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fgoblinon%2FArena.ai-Plus%2Fmain%2Fmanifest.json&query=%24.version&label=version&color=blue)](manifest.json)
[![Manifest](https://img.shields.io/badge/manifest-v3-green.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![License](https://img.shields.io/badge/license-GPLv3-orange.svg)](LICENSE)

**Arena.ai Plus** is a Chrome Extension that enriches the [Arena.ai](https://arena.ai/leaderboard) leaderboards with the real API price per input and output token, context length, a "Bang for Buck" value score, model age and modalities - plus a **Columns** menu to show or hide any column, and **desktop notifications** when a generation finishes (something Arena.ai doesn't do in the browser) - helping you **save on API expenses** by picking the smartest model at the right price.

![Arena.ai Plus on the WebDev leaderboard](store-assets/output/01-hero.png)

> **Note:** Arena.ai's leaderboards only show a blended price (3:1) and an estimated cost per task. Arena.ai Plus adds the separate input / output prices and context lengths that Arena already knows about but doesn't show in the list, alongside the Plus-exclusive columns.

## What's new in 4.0

Arena.ai redesigned its leaderboards, so 4.0 is a full rebuild:
- Works on **all 20 leaderboards** again, including the new Agent indexes.
- A smarter **Bang for Buck**, built on Arena's measured cost per task - quality first.
- Real **input / output prices** and a new **Context Length** column.
- A **Columns** button next to Filters: show or hide any column, Arena's own included.
- Better **model ages** for image and video models, from Arena's leaderboard changelog.
- **Fewer permissions** - no more "Read your browsing history" install warning.
- **Generation alerts** are still here: Arena.ai still doesn't send browser notifications.

---

## Key Features

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> Price (in / out)
The actual API price per 1M input tokens and per 1M output tokens, straight from Arena.ai's own data - right in the leaderboard. (Hidden on image and video leaderboards, where Arena already shows the cost per image / video.)

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> Context Length
Each model's context window (e.g. 1M, 200K) - Arena.ai has it but only uses it as a filter. Sortable, with OpenRouter filling the gaps. (Hidden on image and video leaderboards.)

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> "Bang for Buck" Index
The core value metric - designed to surface the **smartest models for the lowest price**.
- Built on Arena's **measured median cost per task** (or per image / video), so it reflects how many tokens a model really uses, not just its list price.
- **Quality first:** near-top models that cost less win - never cheap mid-table filler.
- Works on every leaderboard, including the Agent indexes, image and video. Hover a score for the breakdown.
- 🥇🥈🥉 medals mark the top 3 value picks on each leaderboard. See [the logic](#the-bang-for-buck-logic) below.

![Bang for Buck](store-assets/output/02-bang-for-buck.png)

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> Deep Model Insights
- **Model Age** - See how many days since each model first appeared (released on OpenRouter or added to Arena's leaderboards, whichever came first), so you can spot the newest contenders at a glance.
- **Modalities** - Visual icons indicating support for Text, Image, Audio, or Video (both Input and Output). (Hidden on image and video leaderboards.)

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> Columns Menu
A **Columns** button next to Arena's Filters lets you show or hide every column - Arena's Score, Cost per task and Blended price, and all Plus columns. Your choice is remembered and also available from the extension popup.

![Columns menu and popup](store-assets/output/03-columns.png)

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> Sorting
Click the Price, Context, Bang for Buck or Model Age header to sort the full leaderboard.

### <img src="icons/arenaaiplus-icon.svg" width="16" align="center"> Generation Alerts - not in Arena.ai
Get a **desktop notification** (and a flashing tab title) the moment a generation completes while you're in another tab:
- **Battle / Side-by-side mode** - Both models finish and voting is ready.
- **Direct chat** - Your model finishes generating.

Arena.ai on its own only shows an in-page toast in the browser - you'd only see it once you're back on the tab (its desktop pushes are limited to Arena's desktop app). Perfect for long code generations where you've switched away. Toggle it in the extension popup.

![Generation alerts](store-assets/output/04-notifications.png)

---

## Installation

### Chrome Web Store (Recommended)

[**Install Arena.ai Plus from the Chrome Web Store**](https://chromewebstore.google.com/detail/gialbmebogmajkfhacmigiiljejkjflm)

### Manual Installation

1. **Download** or clone this repository to your local machine.
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **"Developer mode"** in the top-right corner.
4. Click **"Load unpacked"** and select the folder containing this project.
5. Visit [Arena](https://arena.ai/leaderboard) and enjoy!

---

## The "Bang for Buck" Logic

We believe that intelligence shouldn't always come at a premium. Bang for Buck uses Arena.ai's own data:
1. **Real cost, not list price** - Arena's measured median cost per task (or per image / video) for each model, which includes how many tokens a model actually uses. Models without a measurement get an estimate from their list price × the leaderboard's typical usage.
2. **Quality relative to the leaderboard** - `quality = 1 − (#1 score − score) / (#1 score − median score)`: 1 for the #1 model, 0 for the median model. Measuring against each board's own spread keeps it fair: 50 points is a small gap on WebDev but a big one on Text.
3. **Quality first** - `value = quality² ÷ cost^0.3`. Halving the cost lifts value by ~23%, while dropping halfway toward the median costs 75% - so the winners are near-top models that cost noticeably less, not cheap mid-table ones.
4. **Savings cap** - Savings beyond 10× cheaper than the leaderboard's #1 stop counting.
5. **0-100 scale** - 100 is the best value on the leaderboard; medals mark the top 3.

It works on every leaderboard with an Elo-style score (text, code, vision, search, document, agent indexes, image and video) and is hidden where it doesn't apply (e.g. the Alignment Index).

---

## Privacy

No accounts, no tracking, no data collection. The extension only reads the public Arena.ai leaderboard page you're viewing and public model data from OpenRouter; your settings stay in your browser. See [PRIVACY.md](PRIVACY.md).

## Support

Arena.ai Plus is a free, one-person side project. If it saves you money on API bills, [a coffee on Ko-fi](https://ko-fi.com/arenaaiplus) keeps it working every time Arena changes its site. ☕

## Store assets

Chrome Web Store screenshots, promo tiles and listing copy live in [`store-assets/`](store-assets/LISTING.md). The images are HTML compositions of real captures, rendered at the exact store sizes with headless Chrome (`store-assets/render.ps1`). The folder is not part of the extension - leave it out of the upload zip.

## Contributing

Feel free to open issues or submit pull requests if you have ideas for new features or data sources!

## License

Distributed under the GPLv3 License. See `LICENSE` for more information.

---

*Note: This extension is not affiliated with Arena.ai. Prices, costs, context lengths, scores and ranks come from Arena.ai's public leaderboards; model age comes from the [OpenRouter](https://openrouter.ai) public API and Arena's leaderboard changelog; modalities (and missing context lengths) come from OpenRouter.*
