/*
 * Arena.ai Plus – Popup Script
 * Copyright (C) 2025 Arena.ai Plus
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

(function () {
    'use strict';

    // Content scripts listen to chrome.storage.onChanged, so saving here
    // updates any open arena.ai tab without messaging (no "tabs" permission needed).

    const battleNotificationInput = document.getElementById('battle-notification');
    const notificationToggle = document.getElementById('notification-toggle');
    const notificationHint = document.getElementById('notification-hint');

    let columnVisibility = { ...DEFAULT_COLUMN_VISIBILITY };
    const columnToggles = new Map();

    // ---- Column toggles ----
    function buildColumnList(containerId, columns) {
        const container = document.getElementById(containerId);
        for (const column of columns) {
            const row = document.createElement('div');
            row.className = 'column-row';

            const label = document.createElement('span');
            label.className = 'column-label';
            label.textContent = column.label;

            const toggle = document.createElement('div');
            toggle.className = 'toggle';
            toggle.setAttribute('role', 'switch');
            toggle.setAttribute('tabindex', '0');
            toggle.setAttribute('aria-label', column.label);
            toggle.innerHTML = '<div class="toggle-track"></div><div class="toggle-thumb"></div>';

            const flip = () => {
                columnVisibility[column.key] = !(columnVisibility[column.key] !== false);
                renderColumnToggles();
                chrome.storage.sync.set({ [COLUMN_VISIBILITY_KEY]: columnVisibility });
            };
            toggle.addEventListener('click', flip);
            toggle.addEventListener('keydown', (e) => {
                if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    flip();
                }
            });

            row.appendChild(label);
            row.appendChild(toggle);
            container.appendChild(row);
            columnToggles.set(column.key, toggle);
        }
    }

    function renderColumnToggles() {
        for (const [key, toggle] of columnToggles) {
            const on = columnVisibility[key] !== false;
            toggle.classList.toggle('on', on);
            toggle.setAttribute('aria-checked', String(on));
        }
    }

    // ---- Notification toggle ----
    notificationToggle.addEventListener('click', () => {
        const newState = !battleNotificationInput.checked;
        battleNotificationInput.checked = newState;
        notificationToggle.classList.toggle('on', newState);
        chrome.storage.sync.set({ [BATTLE_NOTIFICATION_KEY]: newState });
        updateNotificationHint();
    });

    function updateNotificationHint() {
        if (!('Notification' in window)) {
            notificationHint.textContent = 'Notifications not supported in this browser';
            notificationHint.className = 'notification-hint notification-hint--error';
            notificationToggle.style.pointerEvents = 'none';
            notificationToggle.style.opacity = '0.5';
        } else if (Notification.permission === 'denied') {
            notificationHint.textContent = 'Notifications blocked. Enable in browser settings.';
            notificationHint.className = 'notification-hint notification-hint--error';
        } else {
            notificationHint.textContent = '';
            notificationHint.className = 'notification-hint';
        }
    }

    // ---- Load saved preferences ----
    async function loadPreferences() {
        try {
            const result = await chrome.storage.sync.get([
                COLUMN_VISIBILITY_KEY, LEGACY_COLUMN_VISIBILITY_KEY, BATTLE_NOTIFICATION_KEY
            ]);
            columnVisibility = resolveColumnVisibility(result[COLUMN_VISIBILITY_KEY], result[LEGACY_COLUMN_VISIBILITY_KEY]);
            renderColumnToggles();

            const notificationEnabled = result[BATTLE_NOTIFICATION_KEY] ?? true;
            battleNotificationInput.checked = notificationEnabled;
            notificationToggle.classList.toggle('on', notificationEnabled);
            updateNotificationHint();
        } catch (error) {
            console.warn('Failed to load preferences:', error);
        }
    }

    // Keep in sync if the Columns menu on the page changes things while the popup is open
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes[COLUMN_VISIBILITY_KEY]) {
            columnVisibility = resolveColumnVisibility(changes[COLUMN_VISIBILITY_KEY].newValue);
            renderColumnToggles();
        }
    });

    // ---- Version display ----
    function displayVersion() {
        const versionSpan = document.getElementById('popup-version');
        if (versionSpan && chrome.runtime.getManifest) {
            versionSpan.textContent = `v${chrome.runtime.getManifest().version}`;
        }
    }

    // ---- Tooltip handler ----
    const tooltip = document.getElementById('popup-tooltip');
    let hideTimeout;

    document.querySelectorAll('[data-tooltip]').forEach(el => {
        el.addEventListener('mouseenter', () => {
            clearTimeout(hideTimeout);
            const info = COLUMN_TOOLTIPS[el.dataset.tooltip];
            if (!info) return;

            tooltip.innerHTML = `
                <div class="lmarena-price-tooltip__header">
                    <span class="lmarena-price-tooltip__header-title">${info.title}</span>
                    <span class="lmarena-price-tooltip__header-brand">
                        <span class="lmarena-price-tooltip__header-brand-text"><em>Arena</em>.ai Plus</span>
                        <img src="icons/arenaaiplus-icon.svg" class="lmarena-price-tooltip__header-icon" alt="">
                    </span>
                </div>
                <div class="lmarena-price-tooltip__explanation">${info.description}</div>
            `;
            tooltip.classList.add('lmarena-price-tooltip--visible');

            const rect = el.getBoundingClientRect();
            tooltip.style.left = `${rect.left}px`;
            tooltip.style.top = '0px';
            const tooltipHeight = tooltip.offsetHeight;
            tooltip.style.top = `${Math.max(4, rect.top - tooltipHeight - 6)}px`;
        });

        el.addEventListener('mouseleave', () => {
            hideTimeout = setTimeout(() => {
                tooltip.classList.remove('lmarena-price-tooltip--visible');
            }, 100);
        });
    });

    // ---- Initialize ----
    buildColumnList('arena-columns', ARENA_COLUMNS);
    buildColumnList('plus-columns', PLUS_COLUMNS);
    renderColumnToggles();
    loadPreferences();
    displayVersion();
})();
