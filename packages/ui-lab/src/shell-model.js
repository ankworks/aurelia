// Copyright 2026 The Aurelia Authors
// Use of this source code is governed by the Mozilla Public License, v. 2.0,
// that can be found in the LICENSE file at the repository root.

/**
 * Pure tab state for the UI Lab shell preview.
 *
 * Every function returns a new state and never mutates its input, so the
 * preview element can re-render from the state alone and the rules below can
 * be tested without a DOM. Nothing here loads a page: `navigate` only records
 * what was typed.
 */

const BLANK_TITLE = 'New Tab';

const blankTab = (id) => ({ id, url: '', title: BLANK_TITLE });

export function createShell() {
  return { tabs: [blankTab(1)], activeId: 1, nextId: 2 };
}

export function activeTab(state) {
  return state.tabs.find((tab) => tab.id === state.activeId);
}

/** Opens a blank tab right after the active one and selects it. */
export function addTab(state) {
  const tab = blankTab(state.nextId);
  const at = state.tabs.findIndex((item) => item.id === state.activeId) + 1;
  const tabs = [...state.tabs.slice(0, at), tab, ...state.tabs.slice(at)];
  return { tabs, activeId: tab.id, nextId: state.nextId + 1 };
}

export function selectTab(state, id) {
  return state.tabs.some((tab) => tab.id === id)
    ? { ...state, activeId: id }
    : state;
}

/**
 * Closes a tab. Closing the active tab selects its right neighbour, or the
 * left one when it was last. A window never has zero tabs: closing the only
 * tab replaces it with a blank one.
 */
export function closeTab(state, id) {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (tabs.length === 0) {
    return {
      tabs: [blankTab(state.nextId)],
      activeId: state.nextId,
      nextId: state.nextId + 1,
    };
  }
  const activeId =
    state.activeId === id
      ? tabs[Math.min(index, tabs.length - 1)].id
      : state.activeId;
  return { ...state, tabs, activeId };
}

/** A host name for something that looks like an address, else the text itself. */
export function titleFor(input) {
  const text = input.trim();
  if (!text) return BLANK_TITLE;
  if (/\s/.test(text) || !/^[a-z][a-z0-9+.-]*:\/\/|\./i.test(text)) return text;
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`,
    );
    return url.hostname.replace(/^www\./, '') || text;
  } catch {
    return text;
  }
}

/** Records what was typed in the address field on the active tab. */
export function navigate(state, input) {
  const text = input.trim();
  if (!text) return state;
  const tabs = state.tabs.map((tab) =>
    tab.id === state.activeId
      ? { ...tab, url: text, title: titleFor(text) }
      : tab,
  );
  return { ...state, tabs };
}
