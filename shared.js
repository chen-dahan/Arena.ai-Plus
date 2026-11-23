/*
 * Arena.ai Plus - Adds extra columns to Arena.ai's leaderboards.
 * Copyright (C) 2025 Arena.ai Plus
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * Shared definitions used by both content.js (leaderboard) and popup.js.
 */

// Arena's own leaderboard columns, by their position in each row (1-based).
// Position 1 is the model / lab name and can't be hidden.
const ARENA_COLUMNS = [
    { key: 'arena-score', position: 2, label: 'Score' },
    { key: 'arena-cost', position: 3, label: 'Cost per task' },
    { key: 'arena-blended', position: 4, label: 'Blended price' }
];

// Columns added by Arena.ai Plus, in display order.
const PLUS_COLUMNS = [
    { key: 'pricing', label: 'Price (in / out)', header: 'Price $/M in / out' },
    { key: 'context', label: 'Context Length', header: 'Context' },
    { key: 'bang-for-buck', label: 'Bang for Buck', header: 'Bang for Buck' },
    { key: 'model-age', label: 'Model Age', header: 'Model Age' },
    { key: 'modalities', label: 'Modalities', header: 'Modalities' }
];

const COLUMN_VISIBILITY_KEY = 'aplus-column-visibility';
const LEGACY_COLUMN_VISIBILITY_KEY = 'lmarena-column-visibility';
const BATTLE_NOTIFICATION_KEY = 'lmarena-battle-notification';

// Every column is visible by default.
const DEFAULT_COLUMN_VISIBILITY = Object.fromEntries(
    [...ARENA_COLUMNS, ...PLUS_COLUMNS].map(c => [c.key, true])
);

/** Merge stored preferences over the defaults (legacy key first, so new settings win). */
function resolveColumnVisibility(stored, legacy) {
    return { ...DEFAULT_COLUMN_VISIBILITY, ...(legacy || {}), ...(stored || {}) };
}

const COLUMN_TOOLTIPS = {
    pricing: {
        title: 'Price (in / out)',
        description: 'API price as listed by Arena.ai: per 1M input tokens / 1M output tokens, or per image / per second on image and video leaderboards.'
    },
    context: {
        title: 'Context Length',
        description: 'The most tokens the model can take in at once (its context window), as listed by Arena.ai, or by OpenRouter when Arena has none.'
    },
    'bang-for-buck': {
        title: 'Bang for Buck',
        description: 'How much quality you get per dollar, using Arena\'s measured median cost per task (or per image / video). Quality = how close a model is to #1 compared with the median model; value = quality² ÷ cost^0.3, so near-top models that cost less win. 100 = best value on this leaderboard.'
    },
    'model-age': {
        title: 'Model Age',
        description: 'Days since the model first appeared: released on OpenRouter or added to Arena\'s leaderboards, whichever came first. Hover a cell for the dates.'
    },
    modalities: {
        title: 'Modalities',
        description: 'Data types the model can handle. Top row: inputs. Bottom row: outputs.'
    },
    notification: {
        title: 'Generation Complete Alerts',
        description: 'Get a desktop notification when models finish generating while you are in another tab.<br>Allow notifications on arena.ai when prompted!'
    }
};
