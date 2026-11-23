/*
 * Arena.ai Plus - Adds extra columns to Arena.ai's leaderboards.
 * Copyright (C) 2025 Arena.ai Plus
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

(function () {
  'use strict';

  // ============================================
  // Configuration & state
  // ============================================
  const OPENROUTER_URL = 'https://openrouter.ai/api/v1/models';
  const ICON_URL = chrome.runtime.getURL('icons/arenaaiplus-icon.svg');

  let columnVisibility = { ...DEFAULT_COLUMN_VISIBILITY };
  let notificationsEnabled = true;

  // ============================================
  // Helpers
  // ============================================
  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeDisplayName(name) {
    return String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function formatPrice(value) {
    if (value == null || isNaN(value)) return null;
    if (value === 0) return '$0';
    if (value >= 100) return `$${Math.round(value)}`;
    if (value >= 10) return `$${parseFloat(value.toFixed(1))}`;
    if (value >= 0.1) return `$${parseFloat(value.toFixed(2))}`;
    return `$${parseFloat(value.toFixed(3))}`;
  }

  // ============================================
  // Bang for Buck: quality² per cost^0.3
  // ============================================
  // Quality counts more than price: value = quality^2 ÷ cost^0.3, so halving the cost
  // lifts value by ~23%, while dropping halfway from #1 toward the median model costs 75%.
  const QUALITY_WEIGHT = 2;
  const COST_WEIGHT = 0.3;
  // Savings beyond this many times cheaper than the leaderboard's #1 stop counting
  // (once a task costs a fraction of a cent, quality should decide).
  const MAX_SAVINGS_FACTOR = 10;

  function median(values) {
    const sorted = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  // The list price in the board's unit, used only to estimate a cost when Arena hasn't measured one
  function unitPrice(model) {
    if (model.unit === 'image') return model.pricePerImage > 0 ? model.pricePerImage : null;
    if (model.unit === 'second') return model.pricePerSecond > 0 ? model.pricePerSecond : null;
    if (model.inputPrice == null || model.outputPrice == null) return null;
    const blended = (3 * model.inputPrice + model.outputPrice) / 4; // Arena's own 3:1 blend
    return blended > 0 ? blended : null;
  }

  /**
   * Scores every model on a board (0-100, 100 = best value on this leaderboard):
   *   quality = 1 − (#1's score − score) / (#1's score − median score)   [1 for #1, 0 at the median]
   *   value   = quality² ÷ cost^0.3,  cost floored at (#1's cost ÷ 10)
   * Measuring quality against the board's own spread keeps it fair across boards: 50 points is
   * a small gap on WebDev (#1 vs #4) but a big one on Text (#1 vs #30).
   */
  function scoreBangForBuck(models) {
    // Only meaningful on Elo-style scales (Arena scores, agent indexes) - not 0-100 indexes like Alignment
    if (!models.some(m => m.score > 500)) return;

    // Models without a measured cost: estimate from list price × the board's typical usage
    const usage = median(models.map(m => {
      const price = unitPrice(m);
      return m.measuredCost > 0 && price ? m.measuredCost / price : NaN;
    }));
    for (const m of models) {
      const price = unitPrice(m);
      m.cost = m.measuredCost > 0 ? m.measuredCost : (usage && price ? price * usage : null);
      m.costEstimated = !(m.measuredCost > 0) && m.cost != null;
    }

    const priced = models.filter(m => m.cost > 0 && Number.isFinite(m.score));
    if (priced.length < 3) return;
    const leader = priced.reduce((a, b) => (b.score > a.score ? b : a));
    // The spread comes from models Arena actually measured (current, actively used ones); the long
    // tail of old models with only a list price would drag the median down and flatten every gap.
    const measured = priced.filter(m => !m.costEstimated);
    const spread = leader.score - median((measured.length >= 10 ? measured : priced).map(m => m.score));
    if (!(spread > 0)) return;
    const floor = leader.cost / MAX_SAVINGS_FACTOR;
    for (const m of priced) {
      m.quality = Math.max(0.01, 1 - (leader.score - m.score) / spread);
      m.logValue = QUALITY_WEIGHT * Math.log(m.quality) - COST_WEIGHT * Math.log(Math.max(m.cost, floor));
    }
    const best = Math.max(...priced.map(m => m.logValue));
    for (const m of priced) m.bfb = 100 * Math.exp(m.logValue - best);
  }

  // ============================================
  // Arena data (embedded in each leaderboard page)
  // ============================================
  // Arena's pages carry their data as a React Server Components payload
  // (self.__next_f.push([1,"..."]) scripts). A page embeds several leaderboard lists at once
  // (the one on screen plus summaries of others), in two shapes:
  //   arena boards: {"rank":1,"modelKey":"...","modelDisplayName":"...","rating":1822.3,
  //                  "inputPricePerMillion":8,"outputPricePerMillion":40,...}
  //   agent boards: {"key":"...","rank":1,"model":"...","score":1486.5,"costPerTask":19.1,...}
  // Prices are per model, so they're collected from whichever entry has them; the list that
  // matches the rows on screen provides score and rank (see boardFor()).
  function modelKeyOf(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const key = item.modelKey ?? item.contenderName ?? item.key;
    return typeof key === 'string' && key ? key : null;
  }

  function scoreOf(item) {
    const score = item.rating ?? item.score ?? item.avgScore?.value ?? item.index?.value;
    return typeof score === 'number' ? score : null;
  }

  // Arena model keys end in a random 4-character id ("claude-fable-5.2-max-n8f7");
  // some boards (Alignment) use the key without it.
  // The id can't be told apart from a real word by shape alone ("xafu" vs "luna"), so only strip it
  // when it contains a digit or follows an effort level ("gpt-6.1-sol-max-xafu").
  function baseModelKey(key) {
    const m = key.match(/^(.*)-([a-z0-9]{4})$/);
    if (!m) return key;
    const [, rest, id] = m;
    return /\d/.test(id) || /-(max|xhigh|high|medium|low|minimal|none)$/.test(rest) ? rest : key;
  }

  // "Gemini 4 Neon (High)" -> "gemini 4 neon"
  function familyName(name) {
    return normalizeDisplayName(String(name || '').replace(/\s*\([^)]*\)/g, ''));
  }

  // Same model regardless of reasoning-effort setting ("gpt-6-astra" ~ "gpt-6-astra-max-ubcg")
  function familyModelKey(key) {
    return baseModelKey(key).replace(/-(max|xhigh|high|medium|low|minimal|none)$/, '');
  }

  function priceFor(data, key, name) {
    // Token prices don't change with effort level, but per-image prices do change with quality,
    // so the effort-level and name fallbacks only borrow token prices.
    const tokensOnly = p => p && p.inputPrice != null
      ? { inputPrice: p.inputPrice, outputPrice: p.outputPrice, pricePerImage: null, pricePerSecond: null }
      : null;
    const candidates = [
      data.prices.get(key),
      data.pricesByBase.get(key),
      data.pricesByBase.get(baseModelKey(key)),
      tokensOnly(data.pricesByFamily.get(familyModelKey(key))),
      // Some boards use internal codenames as keys ("cobalt-c-ksh7"), so fall back to the name
      tokensOnly(data.pricesByName.get(familyName(name)))
    ];
    return candidates.find(p => p && Object.values(p).some(v => v != null)) || {};
  }

  // Prices are per model, so take them from whichever entry carries them
  function recordPrice(prices, key, item) {
    if (!('inputPricePerMillion' in item || 'pricePerImage' in item || 'pricePerSecond' in item)) return;
    const price = {
      inputPrice: item.inputPricePerMillion ?? null,
      outputPrice: item.outputPricePerMillion ?? null,
      // Image / video leaderboards price per unit instead of per token
      pricePerImage: item.pricePerImage ?? null,
      pricePerSecond: item.pricePerSecond ?? null
    };
    const hasAny = p => p && Object.values(p).some(v => v != null);
    const known = prices.get(key);
    if (!hasAny(known) && (hasAny(price) || !known)) prices.set(key, price);
  }

  // If a list's raw scores aren't what Arena displays (agent boards show a rescaled "Index"),
  // fit displayed = a × raw + b from the visible rows. Returns null when no rescaling is needed.
  function fitScale(pairs) {
    if (pairs.length < 2) return null;
    if (pairs.every(([raw, shown]) => Math.abs(raw - shown) <= 0.51)) return null;
    const n = pairs.length;
    const mx = pairs.reduce((s, [x]) => s + x, 0) / n;
    const my = pairs.reduce((s, [, y]) => s + y, 0) / n;
    const sxx = pairs.reduce((s, [x]) => s + (x - mx) ** 2, 0);
    if (sxx === 0) return null;
    const a = pairs.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / sxx;
    return { a, b: my - a * mx };
  }

  const ArenaData = {
    cache: new Map(),
    initialKey: null,

    currentKey() {
      return window.location.pathname + window.location.search;
    },

    decodePayload(texts) {
      let payload = '';
      const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
      for (const text of texts) {
        let m;
        while ((m = re.exec(text))) {
          try { payload += JSON.parse(m[1]); } catch (e) { /* skip malformed chunk */ }
        }
      }
      return payload;
    },

    parse(texts) {
      const payload = this.decodePayload(texts);
      const groups = [];
      const prices = new Map();
      const names = new Map();
      const costs = new Map();
      const contexts = new Map();

      // Walk every JSON value in the payload; any array of model objects is a candidate list.
      const visit = (node) => {
        if (Array.isArray(node)) {
          const entries = [];
          for (const item of node) {
            const key = modelKeyOf(item);
            const score = key ? scoreOf(item) : null;
            if (key && score != null) {
              entries.push({ key, name: item.modelDisplayName ?? item.model ?? item.modelName ?? key, rank: item.rank, score });
            }
            visit(item);
          }
          if (entries.length >= 3) groups.push(entries);
        } else if (node && typeof node === 'object') {
          const key = modelKeyOf(node);
          if (key) {
            recordPrice(prices, key, node);
            const name = node.modelDisplayName ?? node.model ?? node.modelName;
            if (typeof name === 'string' && !names.has(key)) names.set(key, name);
            // Arena's measured median cost per task / image / video ("Cost per … (P50)").
            // Skip it when most samples weren't priced - Arena shows those as N/A too.
            const mostlyPriced = !(node.totalSampleCount > 0) || node.pricedSampleCount / node.totalSampleCount >= 0.5;
            if (typeof node.medianUsd === 'number' && mostlyPriced && !costs.has(key)) costs.set(key, node.medianUsd);
            if (node.contextLength > 0 && !contexts.has(key)) contexts.set(key, node.contextLength);
          }
          for (const value of Object.values(node)) visit(value);
        }
      };

      // RSC rows look like `6c:[...]` / `7d:{...}`; other row types (modules, text) are skipped
      for (const line of payload.split('\n')) {
        const m = line.match(/^[0-9a-f]+:([[{].*)$/);
        if (!m) continue;
        try { visit(JSON.parse(m[1])); } catch (e) { /* not a JSON row */ }
      }
      const pricesByBase = new Map();
      const pricesByFamily = new Map();
      const pricesByName = new Map();
      const hasAny = p => p && Object.values(p).some(v => v != null);
      for (const [key, price] of prices) {
        const base = baseModelKey(key);
        if (!hasAny(pricesByBase.get(base))) pricesByBase.set(base, price);
        if (price.inputPrice == null) continue;
        const family = familyModelKey(key);
        if (!pricesByFamily.has(family)) pricesByFamily.set(family, price);
        const name = familyName(names.get(key));
        if (name && !pricesByName.has(name)) pricesByName.set(name, price);
      }
      const costsByBase = new Map();
      for (const [key, cost] of costs) {
        if (!costsByBase.has(baseModelKey(key))) costsByBase.set(baseModelKey(key), cost);
      }
      // Context window is a property of the model, the same at every effort level ("gpt-6-astra" ~ "gpt-6-astra-max-ubcg")
      const contextsByFamily = new Map();
      const contextsByName = new Map();
      for (const [key, tokens] of contexts) {
        if (!contextsByFamily.has(familyModelKey(key))) contextsByFamily.set(familyModelKey(key), tokens);
        const name = familyName(names.get(key));
        if (name && !contextsByName.has(name)) contextsByName.set(name, tokens);
      }
      return {
        groups, prices, pricesByBase, pricesByFamily, pricesByName, costs, costsByBase,
        contexts, contextsByFamily, contextsByName, boards: new Map()
      };
    },

    // Build the model table for one leaderboard list (cached per list).
    // `scale` maps raw scores onto the scale Arena displays (agent boards show an "Index").
    buildBoard(data, groupIndex, scale) {
      if (data.boards.has(groupIndex)) return data.boards.get(groupIndex);
      const byKey = new Map();
      const byName = new Map();
      for (const entry of data.groups[groupIndex]) {
        if (byKey.has(entry.key)) continue;
        const price = priceFor(data, entry.key, entry.name);
        const model = {
          key: entry.key,
          name: entry.name,
          rank: entry.rank,
          score: scale ? scale.a * entry.score + scale.b : entry.score,
          inputPrice: price.inputPrice ?? null,
          outputPrice: price.outputPrice ?? null,
          pricePerImage: price.pricePerImage ?? null,
          pricePerSecond: price.pricePerSecond ?? null,
          measuredCost: data.costs.get(entry.key) ?? data.costsByBase.get(baseModelKey(entry.key)) ?? null,
          contextLength: data.contexts.get(entry.key) ?? data.contextsByFamily.get(familyModelKey(entry.key)) ??
            data.contextsByName.get(familyName(entry.name)) ?? null
        };
        byKey.set(model.key, model);
        const nameKey = normalizeDisplayName(model.name);
        if (!byName.has(nameKey)) byName.set(nameKey, model);
      }
      const models = [...byKey.values()];

      // Each leaderboard has one main price unit (tokens for text, per image / per second
      // for image and video boards). Show only that unit so the column stays comparable.
      const counts = {
        token: models.filter(m => tokenPriceSum(m) != null).length,
        image: models.filter(m => m.pricePerImage > 0).length,
        second: models.filter(m => m.pricePerSecond > 0).length
      };
      const unit = counts.image > counts.token && counts.image >= counts.second ? 'image'
        : counts.second > counts.token ? 'second' : 'token';
      for (const model of models) {
        model.unit = unit;
        model.bfb = null;
      }
      scoreBangForBuck(models);

      // Medals for the top 3 Bang for Buck models on this leaderboard
      const medals = new Map();
      [...byKey.values()]
        .filter(m => m.bfb != null)
        .sort((a, b) => b.bfb - a.bfb)
        .slice(0, 3)
        .forEach((m, i) => medals.set(m.key, ['🥇', '🥈', '🥉'][i]));

      const taskNoun = unit === 'image' ? 'image' : unit === 'second' ? 'video' : 'task';
      const board = { byKey, byName, medals, unit, taskNoun };
      data.boards.set(groupIndex, board);
      return board;
    },

    // Pick the list in the payload that matches the rows on screen (same models, same scores)
    boardFor(data, ol) {
      if (ol._aplusData === data && ol._aplusGroup != null) {
        return this.buildBoard(data, ol._aplusGroup, ol._aplusScale);
      }
      const rows = [...ol.children].filter(li => li.tagName === 'LI').map(li => ({
        key: rowLinkKey(li),
        names: rowLeafTexts(li).map(normalizeDisplayName),
        score: rowScore(li),
        rank: rowRank(li)
      }));
      let best = -1;
      let bestHits = 0;
      let bestPairs = [];
      data.groups.forEach((group, index) => {
        const byKey = new Map();
        const byName = new Map();
        for (const entry of group) {
          if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
          const name = normalizeDisplayName(entry.name);
          if (!byName.has(name)) byName.set(name, entry);
        }
        let hits = 0;
        const pairs = [];
        for (const row of rows) {
          const entry = (row.key && byKey.get(row.key)) || row.names.map(n => byName.get(n)).find(Boolean);
          if (!entry) continue;
          hits += 1;
          if (row.score != null && Math.abs(entry.score - row.score) <= 0.51) hits += 10;
          if (row.rank != null && entry.rank === row.rank) hits += 5;
          if (row.score != null) pairs.push([entry.score, row.score]);
        }
        if (hits > bestHits) {
          bestHits = hits;
          best = index;
          bestPairs = pairs;
        }
      });
      if (best < 0) return null;
      ol._aplusData = data;
      ol._aplusGroup = best;
      ol._aplusScale = fitScale(bestPairs);
      return this.buildBoard(data, best, ol._aplusScale);
    },

    async load() {
      const key = this.currentKey();
      if (!this.cache.has(key)) {
        this.cache.set(key, this._fetch(key).catch(error => {
          console.warn('[Arena.ai Plus] Failed to load leaderboard data:', error);
          this.cache.delete(key);
          return null;
        }));
      }
      return this.cache.get(key);
    },

    async _fetch(key) {
      // The page we were loaded on already has its data inline.
      if (key === this.initialKey) {
        const inline = this.parse([...document.scripts].filter(s => !s.src).map(s => s.textContent));
        if (inline.groups.length > 0) return inline;
      }
      // After client-side navigation, fetch the server-rendered page for the new URL.
      const response = await fetch(key, { credentials: 'same-origin' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return this.parse([await response.text()]);
    }
  };

  // ============================================
  // OpenRouter data (model age + modalities)
  // ============================================
  const ModelMatcher = {
    normalizeModelName(name) {
      if (!name) return '';
      return name
        .toLowerCase()
        .replace(/%3a/gi, ':')
        // Normalize versions: 4-5 -> 4.5, 3_5 -> 3.5 (only between single digits)
        .replace(/(^|[^0-9])(\d)[-_](\d)(?![0-9])/g, '$1$2.$3')
        .replace(/\s+/g, '-')
        .trim();
    },

    // Prevents gpt-4 from matching gpt-4.5
    _isVersionContinuation(str, pos, key) {
      const charAfter = str[pos];
      const charAfterPlus1 = str[pos + 1];
      return (charAfter === '.' || charAfter === '-') &&
        charAfterPlus1 >= '0' && charAfterPlus1 <= '9' &&
        key[key.length - 1] >= '0' && key[key.length - 1] <= '9';
    },

    _variants(name) {
      const variants = [];
      const add = (v) => { if (v && !variants.includes(v)) variants.push(v); };
      // Arena appends effort levels like "(High)", "(Max)", "(xHigh)" - strip them first
      const withoutParens = name.replace(/\s*\([^)]*\)/g, ' ').trim();
      for (const base of [withoutParens, name]) {
        const n = this.normalizeModelName(base);
        add(n);
        add(n.replace(/[.-](preview|beta|latest|v\d+)(\b|$)/gi, '').replace(/[.-]\d{8}(\b|$)/g, ''));
        add(n.replace(/[.-]20\d{6}(?=[.-]|$)/g, '').replace(/--+/g, '-').replace(/[.-]$/, ''));
        add(n.replace(/[.-]thinking(-[a-z0-9]+)*$/i, '').replace(/--+/g, '-').replace(/[.-]$/, ''));
      }
      return variants;
    },

    _findInMap(map, term) {
      if (map.has(term)) return map.get(term);

      // Prefix: search term starts with a known key
      let best = null;
      let bestLength = 0;
      for (const [key, entry] of map) {
        if (!term.startsWith(key)) continue;
        const next = term[key.length];
        if ((next === '-' || next === '.' || next === '/' || next === ':') &&
          !this._isVersionContinuation(term, key.length, key) && key.length > bestLength) {
          best = entry;
          bestLength = key.length;
        }
      }
      if (best) return best;

      // Suffix: a known key starts with the search term
      let shortest = null;
      let shortestLength = Infinity;
      for (const [key, entry] of map) {
        if (!key.startsWith(term)) continue;
        const next = key[term.length];
        if ((next === '-' || next === '.' || next === '/' || next === ':') && key.length < shortestLength) {
          shortest = entry;
          shortestLength = key.length;
        }
      }
      return shortest;
    },

    findMatch(map, name, compactMap) {
      const variants = this._variants(name);
      for (const variant of variants) {
        const match = this._findInMap(map, variant);
        if (match) return match;
      }
      // Last resort: ignore punctuation entirely ("Solar Pro 4" vs "solar-pro4")
      if (compactMap) {
        for (const variant of variants) {
          const match = compactMap.get(compactKey(variant));
          if (match) return match;
        }
      }
      return null;
    }
  };

  function compactKey(name) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  // ============================================
  // Arena leaderboard changelog (when each model was added to Arena)
  // ============================================
  // Image and video models are rarely on OpenRouter, but Arena's changelog announces every model
  // it adds ("November 20, 2026 — Recraft V4.1 Flash has been added to the Text to Image Arena…").
  // Parsed once and cached for a day.
  const CHANGELOG_URL = '/company/leaderboard-changelog';
  const CHANGELOG_CACHE_KEY = 'aplus-changelog-cache';
  const CHANGELOG_TTL_MS = 24 * 60 * 60 * 1000;

  // keepQualifiers: "Veo 3.1 (Audio, 1080p)" -> "veo 3.1 audio 1080p" instead of "veo 3.1"
  function changelogKey(name, keepQualifiers = false) {
    return String(name || '')
      .toLowerCase()
      .replace(/\(([^)]*)\)/g, keepQualifiers ? ' $1 ' : ' ')
      .replace(/[^a-z0-9.]+/g, ' ')
      .replace(/\.(?![0-9])/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const ArenaChangelog = {
    map: new Map(), // changelogKey(name) -> Date first added
    done: false,
    lookups: new Map(),

    async load() {
      try {
        const cached = (await chrome.storage.local.get(CHANGELOG_CACHE_KEY))[CHANGELOG_CACHE_KEY];
        if (cached && Date.now() - cached.fetchedAt < CHANGELOG_TTL_MS && Array.isArray(cached.entries)) {
          this._fill(cached.entries);
        } else {
          const response = await fetch(CHANGELOG_URL, { credentials: 'same-origin' });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const entries = this.parse(await response.text());
          this._fill(entries);
          await chrome.storage.local.set({ [CHANGELOG_CACHE_KEY]: { fetchedAt: Date.now(), entries } });
        }
      } catch (error) {
        console.warn('[Arena.ai Plus] Failed to load the Arena changelog:', error);
      } finally {
        this.done = true;
      }
    },

    // Returns [[key, isoDate], ...] with the earliest date per model
    parse(html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const dateRe = /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}$/;
      const earliest = new Map();
      for (const p of doc.querySelectorAll('p')) {
        const dateText = p.textContent.trim();
        if (!dateRe.test(dateText)) continue;
        const date = new Date(dateText);
        if (isNaN(date)) continue;
        const text = [...p.parentElement.children].filter(el => el !== p).map(el => el.textContent).join(' ');
        // Split into sentences without breaking version numbers like "4.1"
        for (const sentence of text.split(/\.(?=\s|[A-Z]|$)/)) {
          const m = sentence.trim().match(/^(?:New model announcements?:\s*)?(.+?)\s+(?:has|have|as)\s+(?:been\s+)+(?:has been\s+)?(?:added|to)\b/i);
          if (!m) continue;
          for (const part of m[1].split(/,\s*|\s+and\s+|\s*&\s*/)) {
            const key = changelogKey(part.replace(/\bversions?\b/i, ''));
            if (key.length < 2) continue;
            const known = earliest.get(key);
            if (!known || date < known) earliest.set(key, date);
          }
        }
      }
      return [...earliest].map(([key, date]) => [key, date.toISOString()]);
    },

    _fill(entries) {
      this.map = new Map(entries.map(([key, iso]) => [key, new Date(iso)]));
      this.lookups.clear();
    },

    // Exact name (with or without its qualifiers), then a family match on a word boundary:
    // "FLUX.2 [max]" -> "flux.2", and "Dreamina Seedance 2.5 (720p)" -> "dreamina seedance 2.5 720p"
    get(name) {
      if (!this.map.size) return null;
      const full = changelogKey(name, true);
      const key = changelogKey(name);
      if (this.lookups.has(full)) return this.lookups.get(full);
      let result = this.map.get(full) || this.map.get(key) || null;
      if (!result) {
        // The changelog names the family ("FLUX.2" for "FLUX.2 [max]") - longest such prefix wins
        let bestLength = 0;
        for (const [known, date] of this.map) {
          if (known.length > bestLength && known.length >= 4 && key.startsWith(`${known} `)) {
            result = date;
            bestLength = known.length;
          }
        }
      }
      if (!result && key.includes(' ')) {
        // The changelog adds a qualifier ("FLUX 3 Video 20260811" for "FLUX 3 Video") - closest wins
        let bestLength = Infinity;
        for (const [known, date] of this.map) {
          if (known.length < bestLength && known.startsWith(`${key} `)) {
            result = date;
            bestLength = known.length;
          }
        }
      }
      this.lookups.set(full, result);
      return result;
    }
  };

  const OpenRouterData = {
    map: new Map(),
    ready: null,

    load() {
      if (!this.ready) {
        this.ready = fetch(OPENROUTER_URL, { cache: 'no-store' })
          .then(r => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
          })
          .then(json => this._build(json.data || []))
          .catch(error => console.warn('[Arena.ai Plus] Failed to load OpenRouter data:', error))
          .finally(() => { this.done = true; });
      }
      return this.ready;
    },

    done: false,

    _build(models) {
      for (const model of models) {
        // Skip ":free", ":batch" etc. duplicates of the same model
        if (!model.id || model.id.includes(':')) continue;
        const entry = {
          created: model.created || null,
          contextLength: model.context_length || null,
          inputModalities: model.architecture?.input_modalities || null,
          outputModalities: model.architecture?.output_modalities || null,
          sourceName: model.id
        };
        const key = ModelMatcher.normalizeModelName(model.id);
        if (!this.map.has(key)) this.map.set(key, entry);
        const shortKey = key.split('/').pop();
        if (shortKey !== key && !this.map.has(shortKey)) this.map.set(shortKey, entry);
        const compact = compactKey(shortKey);
        if (!this.compact.has(compact)) this.compact.set(compact, entry);
      }
    },

    compact: new Map(),
    lookups: new Map(),

    get(name) {
      if (!this.map.size) return null;
      if (!this.lookups.has(name)) this.lookups.set(name, ModelMatcher.findMatch(this.map, name, this.compact));
      return this.lookups.get(name);
    }
  };

  // ============================================
  // Tooltip
  // ============================================
  const Tooltip = {
    el: null,
    showTimer: null,
    hideTimer: null,

    _ensure() {
      if (this.el && this.el.isConnected) return;
      this.el = document.createElement('div');
      this.el.className = 'lmarena-price-tooltip';
      document.body.appendChild(this.el);
    },

    _header(title) {
      return `
        <div class="lmarena-price-tooltip__header">
          <span class="lmarena-price-tooltip__header-title">${escapeHtml(title)}</span>
          <span class="lmarena-price-tooltip__header-brand">
            <span class="lmarena-price-tooltip__header-brand-text"><em>Arena</em>.ai Plus</span>
            <img src="${ICON_URL}" class="lmarena-price-tooltip__header-icon" alt="">
          </span>
        </div>`;
    },

    show(anchor, html) {
      this._ensure();
      clearTimeout(this.hideTimer);
      clearTimeout(this.showTimer);
      this.showTimer = setTimeout(() => {
        this.el.innerHTML = html;
        this.el.classList.add('lmarena-price-tooltip--visible');
        requestAnimationFrame(() => this._position(anchor));
      }, 60);
    },

    hide() {
      clearTimeout(this.showTimer);
      this.hideTimer = setTimeout(() => {
        if (this.el) this.el.classList.remove('lmarena-price-tooltip--visible');
      }, 100);
    },

    _position(anchor) {
      if (!anchor.isConnected) return;
      const rect = anchor.getBoundingClientRect();
      const tip = this.el.getBoundingClientRect();
      const pad = 10;
      let left = rect.left + rect.width / 2 - tip.width / 2;
      let top = rect.top - tip.height - 8;
      left = Math.max(pad, Math.min(left, window.innerWidth - tip.width - pad));
      if (top < pad) top = rect.bottom + 8;
      this.el.style.left = `${left}px`;
      this.el.style.top = `${top}px`;
    },

    columnInfo(anchor, key) {
      const info = COLUMN_TOOLTIPS[key];
      if (!info) return;
      this.show(anchor, `${this._header(info.title)}
        <div class="lmarena-price-tooltip__explanation">${info.description}</div>
        ${SORT_VALUE[key] ? '<div class="lmarena-price-tooltip__source">Click to sort</div>' : ''}`);
    },

    pricing(anchor, model) {
      const row = (label, value) => `
          <div class="lmarena-price-tooltip__row">
            <span class="lmarena-price-tooltip__label">${label}</span>
            <span class="lmarena-price-tooltip__value">${formatPrice(value)}</span>
          </div>`;
      let rows;
      if (model.unit === 'image') {
        rows = row('Per image:', model.pricePerImage);
      } else if (model.unit === 'second') {
        rows = row('Per second:', model.pricePerSecond);
      } else {
        rows = row('Input, per 1M tokens:', model.inputPrice) + row('Output, per 1M tokens:', model.outputPrice);
      }
      this.show(anchor, `${this._header(model.name)}
        <div class="lmarena-price-tooltip__breakdown">${rows}</div>
        <div class="lmarena-price-tooltip__source">Source: Arena.ai</div>`);
    },

    bangForBuck(anchor, model, noun = 'task') {
      const cost = model.cost < 0.1 ? `$${parseFloat(model.cost.toFixed(4))}` : `$${model.cost.toFixed(2)}`;
      const row = (label, value) => `
          <div class="lmarena-price-tooltip__row">
            <span class="lmarena-price-tooltip__label">${label}</span>
            <span class="lmarena-price-tooltip__value">${value}</span>
          </div>`;
      this.show(anchor, `${this._header(model.name)}
        <div class="lmarena-price-tooltip__breakdown">
          ${row('Score:', Math.round(model.score).toLocaleString())}
          ${row(`Cost per ${noun}:`, `${cost}${model.costEstimated ? ' (estimated)' : ''}`)}
          ${row('Value:', `${Math.max(1, Math.round(model.bfb))} / 100`)}
        </div>
        <div class="lmarena-price-tooltip__explanation">100 = best value on this leaderboard. Quality (how close to #1) counts more than cost.</div>
        <div class="lmarena-price-tooltip__source">Source: Arena.ai ${model.costEstimated ? 'list price × typical usage' : `median cost per ${noun}`}</div>`);
    },

    modalities(anchor, info) {
      const names = { text: 'Text', image: 'Image', audio: 'Audio', video: 'Video', file: 'File' };
      const list = (mods) => mods.map(m => names[m] || m).join(', ') || 'None';
      this.show(anchor, `${this._header('Modalities')}
        <div class="lmarena-price-tooltip__breakdown">
          <div class="lmarena-price-tooltip__row">
            <span class="lmarena-price-tooltip__label">Input:</span>
            <span class="lmarena-price-tooltip__value">${escapeHtml(list(info.inputModalities))}</span>
          </div>
          <div class="lmarena-price-tooltip__row">
            <span class="lmarena-price-tooltip__label">Output:</span>
            <span class="lmarena-price-tooltip__value">${escapeHtml(list(info.outputModalities))}</span>
          </div>
        </div>
        <div class="lmarena-price-tooltip__source">Source: OpenRouter (${escapeHtml(info.sourceName)})</div>`);
    }
  };

  // ============================================
  // Sorting (via CSS order, so React's DOM stays untouched)
  // ============================================
  const SORT_ICONS = {
    none: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/></svg>',
    asc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>',
    desc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>'
  };

  const SORT_VALUE = {
    pricing: li => li._aplusModel ? priceSortValue(li._aplusModel) : null,
    context: li => li._aplusContext ?? null,
    'bang-for-buck': li => li._aplusModel?.bfb ?? null,
    'model-age': li => li._aplusAge ?? null
  };

  // First click sorts the useful way round: cheapest / newest first, but biggest context / best value first
  const FIRST_SORT_DIRECTION = { context: 'desc', 'bang-for-buck': 'desc' };

  function tokenPriceSum(model) {
    if (model.inputPrice == null || model.outputPrice == null) return null;
    return model.inputPrice + model.outputPrice;
  }

  // The model's price in its leaderboard's main unit (see ArenaData.parse), or null
  function priceSortValue(model) {
    if (model.unit === 'image') return model.pricePerImage > 0 ? model.pricePerImage : null;
    if (model.unit === 'second') return model.pricePerSecond > 0 ? model.pricePerSecond : null;
    return tokenPriceSum(model);
  }

  function priceHeader(data) {
    if (data.unit === 'image') return 'Price per image';
    if (data.unit === 'second') return 'Price per second';
    return 'Price $/M in / out';
  }

  const Sorter = {
    column: null,
    direction: null, // 'desc' | 'asc' | null

    toggle(column) {
      const first = FIRST_SORT_DIRECTION[column] || 'asc';
      if (this.column !== column) {
        this.column = column;
        this.direction = first;
      } else if (this.direction === first) {
        this.direction = this.direction === 'desc' ? 'asc' : 'desc';
      } else {
        this.column = null;
        this.direction = null;
      }
      if (this.column) this.expandLists();
      this.applyAll();
    },

    // Arena only renders the top 15 until "View all" is clicked - sorting just those would hide the real winners.
    expandLists() {
      for (const board of findBoards()) {
        const scope = board.container.closest('section') || board.container.parentElement;
        const viewAll = [...(scope?.querySelectorAll('button') || [])].find(b => b.textContent.trim() === 'View all');
        if (viewAll) viewAll.click();
      }
    },

    reset() {
      this.column = null;
      this.direction = null;
    },

    applyAll() {
      for (const board of findBoards()) this.apply(board);
    },

    apply(board) {
      const rows = [...board.ol.children].filter(li => li.tagName === 'LI');
      if (!this.column) {
        if (board.ol.classList.contains('aplus-sorted')) {
          board.ol.classList.remove('aplus-sorted');
          rows.forEach(li => li.style.removeProperty('order'));
        }
      } else {
        const getValue = SORT_VALUE[this.column];
        const sign = this.direction === 'asc' ? 1 : -1;
        const sorted = rows
          .map((li, index) => ({ li, index, value: getValue(li) }))
          .sort((a, b) => {
            if (a.value == null && b.value == null) return a.index - b.index;
            if (a.value == null) return 1;
            if (b.value == null) return -1;
            return (a.value - b.value) * sign || a.index - b.index;
          });
        board.ol.classList.add('aplus-sorted');
        sorted.forEach(({ li }, order) => li.style.setProperty('order', String(order)));
      }
      board.header.querySelectorAll('.aplus-sort').forEach(button => {
        const state = button.dataset.column === this.column ? this.direction : 'none';
        if (button.dataset.state === state) return; // avoid DOM churn (it would retrigger the observer)
        button.dataset.state = state;
        button.classList.toggle('aplus-sort--active', state !== 'none');
        button.querySelector('.aplus-sort__icon').innerHTML = SORT_ICONS[state];
      });
    }
  };

  // ============================================
  // Leaderboard list injection
  // ============================================
  // Arena renders each leaderboard as: <div class="flex flex-col"> <div>header spans</div> <ol><li>row spans</li>…</ol> </div>
  function findBoards() {
    const boards = [];
    for (const ol of document.querySelectorAll('ol')) {
      const header = ol.previousElementSibling;
      if (!header || header.tagName !== 'DIV') continue;
      const first = header.firstElementChild;
      if (!first || !/^(model|lab)\s+ranking$/i.test(first.textContent.trim())) continue;
      boards.push({ ol, header, container: ol.parentElement });
    }
    return boards;
  }

  function applyVisibility(board) {
    const hidden = Object.keys(columnVisibility).filter(key => columnVisibility[key] === false).join(' ');
    if (board.container.getAttribute('data-aplus-hidden') !== hidden) {
      board.container.setAttribute('data-aplus-hidden', hidden);
    }
  }

  function headerTextClasses(header) {
    // Reuse the typography of Arena's own column headers
    const native = header.children[2] || header.children[1];
    if (!native) return '';
    return [...native.classList]
      .filter(c => !/^(hidden|block|flex|shrink|grow|min-w|max-w|w-)/.test(c) && !c.startsWith('@'))
      .join(' ');
  }

  function injectHeader(board) {
    if (board.header.querySelector('.aplus-col')) return;
    const textClasses = headerTextClasses(board.header);
    for (const column of PLUS_COLUMNS) {
      const span = document.createElement('span');
      span.className = `aplus-col aplus-col--${column.key} aplus-head ${textClasses}`;
      if (SORT_VALUE[column.key]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'aplus-sort';
        button.dataset.column = column.key;
        button.innerHTML = `<span class="aplus-sort__label"></span><span class="aplus-sort__icon">${SORT_ICONS.none}</span>`;
        button.querySelector('.aplus-sort__label').textContent = column.header;
        button.addEventListener('click', () => Sorter.toggle(column.key));
        span.appendChild(button);
      } else {
        span.textContent = column.header;
      }
      span.addEventListener('mouseenter', () => Tooltip.columnInfo(span, column.key));
      span.addEventListener('mouseleave', () => Tooltip.hide());
      board.header.appendChild(span);
    }
  }

  // Model key from the row's "/models/<key>" link (absent in Labs view)
  function rowLinkKey(li) {
    const link = li.querySelector('a[href*="/models/"]');
    return link ? link.getAttribute('href').split(/[?#]/)[0].split('/').filter(Boolean).pop() : null;
  }

  // Text of the row's innermost elements, excluding our own cells
  function rowLeafTexts(li) {
    return [...li.querySelectorAll('a, span')]
      .filter(el => el.children.length === 0 && !el.closest('.aplus-col'))
      .map(el => el.textContent.trim())
      .filter(Boolean);
  }

  // The score Arena shows in the row's second column (e.g. "1,487" or "85.2")
  function rowScore(li) {
    const match = (li.children[1]?.textContent || '').match(/-?\d[\d,]*(\.\d+)?/);
    return match ? parseFloat(match[0].replace(/,/g, '')) : null;
  }

  // The rank badge at the start of the row
  function rowRank(li) {
    const badge = li.querySelector('[data-share-rank]');
    const rank = badge ? parseInt(badge.textContent, 10) : NaN;
    return Number.isNaN(rank) ? null : rank;
  }

  function findRowModel(li, board) {
    const key = rowLinkKey(li);
    if (key && board.byKey.has(key)) return board.byKey.get(key);
    // Labs view has no model links - match the model's display name instead
    for (const text of rowLeafTexts(li)) {
      const model = board.byName.get(normalizeDisplayName(text));
      if (model) return model;
    }
    return null;
  }

  function injectRow(li, data) {
    let cells = li._aplusCells;
    if (!cells || !cells.pricing.isConnected) {
      cells = {};
      for (const column of PLUS_COLUMNS) {
        const span = document.createElement('span');
        span.className = `aplus-col aplus-col--${column.key} aplus-cell`;
        li.appendChild(span);
        cells[column.key] = span;
      }
      cells.pricing.addEventListener('mouseenter', () => {
        if (li._aplusModel && priceSortValue(li._aplusModel) != null) Tooltip.pricing(cells.pricing, li._aplusModel);
      });
      cells.pricing.addEventListener('mouseleave', () => Tooltip.hide());
      cells.modalities.addEventListener('mouseenter', () => {
        if (li._aplusOpenRouter?.inputModalities) Tooltip.modalities(cells.modalities, li._aplusOpenRouter);
      });
      cells.modalities.addEventListener('mouseleave', () => Tooltip.hide());
      cells['bang-for-buck'].addEventListener('mouseenter', () => {
        if (li._aplusModel?.bfb != null) Tooltip.bangForBuck(cells['bang-for-buck'], li._aplusModel, li._aplusTaskNoun);
      });
      cells['bang-for-buck'].addEventListener('mouseleave', () => Tooltip.hide());
      li._aplusCells = cells;
      li._aplusRendered = null;
    }

    const model = findRowModel(li, data);
    const openRouter = model ? OpenRouterData.get(model.name) : null;
    const added = model ? ArenaChangelog.get(model.name) : null;
    const signature = [
      model?.key, model ? data.medals.get(model.key) : '',
      openRouter ? openRouter.sourceName : OpenRouterData.map.size,
      added ? added.getTime() : ArenaChangelog.map.size
    ].join('|');
    if (li._aplusRendered === signature) return;
    li._aplusRendered = signature;
    li._aplusModel = model;
    li._aplusOpenRouter = openRouter;
    li._aplusTaskNoun = data.taskNoun;

    renderPricing(cells.pricing, model);
    renderBangForBuck(cells['bang-for-buck'], model, data);
    li._aplusContext = renderContext(cells.context, model, openRouter);
    li._aplusAge = renderAge(cells['model-age'], openRouter, added);
    renderModalities(cells.modalities, openRouter);
  }

  function setNa(cell, text = '—') {
    cell.textContent = text;
    cell.classList.add('aplus-cell--na');
  }

  function renderPricing(cell, model) {
    cell.classList.remove('aplus-cell--na');
    if (!model || priceSortValue(model) == null) return setNa(cell);
    if (model.unit === 'token') {
      cell.innerHTML = `<span class="aplus-price">${formatPrice(model.inputPrice)}<span class="aplus-price__sep"> / </span>${formatPrice(model.outputPrice)}</span>`;
    } else {
      cell.textContent = formatPrice(priceSortValue(model));
    }
  }

  function renderBangForBuck(cell, model, data) {
    cell.classList.remove('aplus-cell--na');
    if (!model || model.bfb == null) return setNa(cell);
    const medal = data.medals.get(model.key);
    cell.textContent = `${medal ? medal + ' ' : ''}${Math.max(1, Math.round(model.bfb))}`;
  }

  function formatTokens(tokens) {
    if (tokens >= 1e6) return `${parseFloat((tokens / 1e6).toFixed(tokens % 1e6 ? 1 : 0))}M`;
    if (tokens >= 1e3) return `${Math.round(tokens / 1e3)}K`;
    return String(tokens);
  }

  // Context window from Arena's own data, or OpenRouter's when Arena has none
  function renderContext(cell, model, info) {
    cell.classList.remove('aplus-cell--na');
    cell.removeAttribute('title');
    const fromArena = model?.contextLength > 0;
    const tokens = fromArena ? model.contextLength : info?.contextLength;
    if (!(tokens > 0)) {
      setNa(cell, fromArena || OpenRouterData.done ? '—' : '…');
      return null;
    }
    cell.textContent = formatTokens(tokens);
    cell.title = `${tokens.toLocaleString()} tokens · source: ${fromArena ? 'Arena.ai' : 'OpenRouter'}`;
    return tokens;
  }

  // Age from the earliest known date: release on OpenRouter, or being added to Arena's leaderboards
  function renderAge(cell, info, added) {
    cell.classList.remove('aplus-cell--na');
    cell.removeAttribute('title');
    const sources = [];
    if (info?.created) sources.push({ date: new Date(info.created * 1000), label: 'Released on OpenRouter' });
    if (added) sources.push({ date: added, label: 'Added to Arena' });
    if (!sources.length) {
      const loading = !OpenRouterData.done || !ArenaChangelog.done;
      setNa(cell, loading ? '…' : '—');
      return null;
    }
    const earliest = sources.reduce((a, b) => (b.date < a.date ? b : a));
    const days = Math.max(0, Math.floor((Date.now() - earliest.date.getTime()) / 86400000));
    cell.textContent = days === 1 ? '1 day' : `${days} days`;
    cell.title = sources.map(s => `${s.label}: ${s.date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`).join('\n');
    return days;
  }

  const MODALITY_ICONS = ['text', 'image', 'audio', 'video'];

  function renderModalities(cell, info) {
    cell.classList.remove('aplus-cell--na');
    if (!info || !info.inputModalities) return setNa(cell, OpenRouterData.done ? '—' : '…');
    const row = (mods, kind) => MODALITY_ICONS.map(key => {
      const on = mods.includes(key);
      const label = `${key[0].toUpperCase()}${key.slice(1)} ${kind}: ${on ? 'yes' : 'no'}`;
      return `<img src="${chrome.runtime.getURL(`icons/${key}.svg`)}" class="aplus-mod ${on ? 'aplus-mod--on' : 'aplus-mod--off'}" alt="${label}" title="${label}">`;
    }).join('');
    cell.innerHTML = `<span class="aplus-mods"><span class="aplus-mods__row">${row(info.inputModalities, 'input')}</span><span class="aplus-mods__row">${row(info.outputModalities || ['text'], 'output')}</span></span>`;
  }

  // ============================================
  // "Columns" menu next to Arena's Filters button
  // ============================================
  const ColumnsMenu = {
    button: null,
    panel: null,

    ensureButton() {
      if (this.button && this.button.isConnected) return;
      // Sit next to Arena's Filters button; agent leaderboards have no Filters, so use License there
      const buttons = [...document.querySelectorAll('button')];
      const anchor = buttons.find(b => b.textContent.trim() === 'Filters') ||
        buttons.find(b => b.textContent.trim() === 'License');
      if (!anchor || !anchor.parentElement) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `${anchor.className} aplus-columns-button`;
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-expanded', 'false');
      button.innerHTML = `<img src="${ICON_URL}" alt="" class="aplus-columns-button__icon"><span>Columns</span>`;
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        this.panel ? this.close() : this.open();
      });
      anchor.insertAdjacentElement('afterend', button);
      this.button = button;
    },

    removeButton() {
      this.close();
      if (this.button) this.button.remove();
      this.button = null;
    },

    arenaLabels() {
      // Use Arena's live header text (e.g. "Cost per image (P95)"), and only list
      // columns this leaderboard actually has (image boards have no blended price).
      const board = findBoards()[0];
      if (!board) return ARENA_COLUMNS;
      return ARENA_COLUMNS.flatMap(column => {
        const cell = board.header.children[column.position - 1];
        if (!cell || cell.classList.contains('aplus-col')) return [];
        return [{ ...column, label: cell.textContent.trim() || column.label }];
      });
    },

    open() {
      this.close();
      const panel = document.createElement('div');
      panel.className = 'aplus-menu';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Columns');
      panel.innerHTML = `
        <div class="aplus-menu__section">
          <div class="aplus-menu__title">Arena columns</div>
          <div class="aplus-menu__list" data-group="arena"></div>
        </div>
        <div class="aplus-menu__section">
          <div class="aplus-menu__title"><img src="${ICON_URL}" alt=""><span><em>Arena</em>.ai Plus columns</span></div>
          <div class="aplus-menu__list" data-group="plus"></div>
        </div>
        <div class="aplus-menu__footer">
          <button type="button" class="aplus-menu__link" data-action="show-all">Show all</button>
          <button type="button" class="aplus-menu__link" data-action="hide-all">Hide all</button>
        </div>`;
      const addRows = (group, columns) => {
        const list = panel.querySelector(`[data-group="${group}"]`);
        for (const column of columns) {
          const row = document.createElement('label');
          row.className = 'aplus-menu__row';
          row.innerHTML = `<span class="aplus-menu__label"></span><input type="checkbox" class="aplus-switch" role="switch">`;
          row.querySelector('.aplus-menu__label').textContent = column.label;
          const input = row.querySelector('input');
          input.checked = columnVisibility[column.key] !== false;
          input.dataset.column = column.key;
          input.addEventListener('change', () => saveVisibility({ [column.key]: input.checked }));
          list.appendChild(row);
        }
      };
      addRows('arena', this.arenaLabels());
      addRows('plus', PLUS_COLUMNS);
      panel.querySelector('[data-action="show-all"]').addEventListener('click', () => this.setAll(true));
      panel.querySelector('[data-action="hide-all"]').addEventListener('click', () => this.setAll(false));
      panel.addEventListener('mousedown', e => e.stopPropagation());

      document.body.appendChild(panel);
      this.panel = panel;
      this.button.setAttribute('aria-expanded', 'true');
      this.position();
      this._onOutside = () => this.close();
      this._onKey = (e) => { if (e.key === 'Escape') this.close(); };
      this._onMove = () => this.position();
      document.addEventListener('mousedown', this._onOutside);
      document.addEventListener('keydown', this._onKey);
      window.addEventListener('resize', this._onMove);
      window.addEventListener('scroll', this._onMove, true);
    },

    setAll(visible) {
      const update = Object.fromEntries([...ARENA_COLUMNS, ...PLUS_COLUMNS].map(c => [c.key, visible]));
      saveVisibility(update);
      this.sync();
    },

    sync() {
      if (!this.panel) return;
      this.panel.querySelectorAll('input[data-column]').forEach(input => {
        input.checked = columnVisibility[input.dataset.column] !== false;
      });
    },

    position() {
      if (!this.panel || !this.button?.isConnected) return this.close();
      const rect = this.button.getBoundingClientRect();
      const width = this.panel.offsetWidth;
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      this.panel.style.left = `${left}px`;
      this.panel.style.top = `${rect.bottom + 6}px`;
    },

    close() {
      if (!this.panel) return;
      this.panel.remove();
      this.panel = null;
      if (this.button) this.button.setAttribute('aria-expanded', 'false');
      document.removeEventListener('mousedown', this._onOutside);
      document.removeEventListener('keydown', this._onKey);
      window.removeEventListener('resize', this._onMove);
      window.removeEventListener('scroll', this._onMove, true);
    }
  };

  function saveVisibility(update) {
    columnVisibility = { ...columnVisibility, ...update };
    findBoards().forEach(applyVisibility);
    ColumnsMenu.sync();
    chrome.storage.sync.set({ [COLUMN_VISIBILITY_KEY]: columnVisibility });
  }

  // ============================================
  // Main loop
  // ============================================
  let lastUrl = null;
  let running = false;
  let rerun = false;

  async function processPage() {
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    try {
      do {
        rerun = false;
        await processOnce();
      } while (rerun);
    } finally {
      running = false;
    }
  }

  async function processOnce() {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      Sorter.reset();
    }

    const boards = findBoards();
    if (boards.length === 0) {
      ColumnsMenu.removeButton();
      return;
    }
    ColumnsMenu.ensureButton();

    const data = await ArenaData.load();
    if (!data) return;

    for (const board of findBoards()) {
      board.container.classList.add('aplus-board');
      applyVisibility(board);
      injectHeader(board);
      const models = ArenaData.boardFor(data, board.ol);
      if (!models) continue;
      // Bang for Buck needs an Elo-style score (not e.g. Alignment's 0-100 index); hide it where it can't apply
      models.hasBfb ??= [...models.byKey.values()].some(m => m.bfb != null);
      if (board.container.hasAttribute('data-aplus-no-bfb') === models.hasBfb) {
        board.container.toggleAttribute('data-aplus-no-bfb', !models.hasBfb);
      }
      // Image / video boards: Arena already shows the cost per image / video, and modalities
      // are the same for every model there, so neither of those columns adds anything
      const tokenPriced = models.unit === 'token';
      if (board.container.hasAttribute('data-aplus-media') === tokenPriced) {
        board.container.toggleAttribute('data-aplus-media', !tokenPriced);
      }
      models.priceLabel ??= priceHeader(models);
      const priceLabel = board.header.querySelector('.aplus-col--pricing .aplus-sort__label');
      if (priceLabel && priceLabel.textContent !== models.priceLabel) priceLabel.textContent = models.priceLabel;
      for (const li of board.ol.children) {
        if (li.tagName === 'LI') injectRow(li, models);
      }
      Sorter.apply(board);
    }
  }

  let scheduled = null;
  function schedule() {
    if (scheduled) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      processPage();
    }, 80);
  }

  // ============================================
  // Generation-complete notifications
  // ============================================
  // Arena itself only shows an in-page toast (and desktop pushes in its desktop app),
  // so we send a browser notification when voting buttons appear while the tab is hidden.
  const Notifier = {
    observer: null,
    wasReady: false,

    setEnabled(enabled) {
      if (enabled && !this.observer) {
        this.observer = new MutationObserver(() => this.check());
        this.observer.observe(document.body, { childList: true, subtree: true });
        this.check();
      } else if (!enabled && this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
    },

    check() {
      let ready = false;
      for (const button of document.querySelectorAll('button')) {
        const text = button.textContent.toLowerCase();
        const aria = (button.getAttribute('aria-label') || '').toLowerCase();
        if (text.includes('is better') || text.includes('both are good') || text.includes('both are bad') ||
          aria.includes('like this response') || aria.includes('dislike this response')) {
          ready = true;
          break;
        }
      }
      if (ready && !this.wasReady) this.notify();
      this.wasReady = ready;
    },

    async notify() {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'default') {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') return;
      }
      if (Notification.permission !== 'granted') return;

      if (document.visibilityState !== 'visible') {
        const notification = new Notification('Arena.ai Ready! 🏆', {
          body: 'Generation complete - ready to vote!',
          icon: chrome.runtime.getURL('icons/icon128.png'),
          tag: 'lmarena-ready',
          renotify: true
        });
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
      }
      this.flashTitle();
    },

    flashTitle() {
      const original = document.title;
      let on = true;
      let count = 0;
      const timer = setInterval(() => {
        if (count >= 6 || document.visibilityState === 'visible') {
          document.title = original;
          clearInterval(timer);
          return;
        }
        document.title = on ? '🏆 Ready to Vote!' : original;
        on = !on;
        count++;
      }, 1000);
    }
  };

  // ============================================
  // Init
  // ============================================
  async function init() {
    try {
      const stored = await chrome.storage.sync.get([COLUMN_VISIBILITY_KEY, LEGACY_COLUMN_VISIBILITY_KEY, BATTLE_NOTIFICATION_KEY]);
      columnVisibility = resolveColumnVisibility(stored[COLUMN_VISIBILITY_KEY], stored[LEGACY_COLUMN_VISIBILITY_KEY]);
      notificationsEnabled = stored[BATTLE_NOTIFICATION_KEY] ?? true;
    } catch (error) {
      console.warn('[Arena.ai Plus] Failed to load preferences:', error);
    }

    ArenaData.initialKey = ArenaData.currentKey();

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      if (changes[COLUMN_VISIBILITY_KEY]) {
        columnVisibility = resolveColumnVisibility(changes[COLUMN_VISIBILITY_KEY].newValue);
        findBoards().forEach(applyVisibility);
        ColumnsMenu.sync();
      }
      if (changes[BATTLE_NOTIFICATION_KEY]) {
        notificationsEnabled = changes[BATTLE_NOTIFICATION_KEY].newValue ?? true;
        Notifier.setEnabled(notificationsEnabled);
      }
    });

    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    processPage();
    OpenRouterData.load().then(() => processPage());
    ArenaChangelog.load().then(() => processPage());
    Notifier.setEnabled(notificationsEnabled);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
