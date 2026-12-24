// Copyright 2026 The Aurelia Authors
// Use of this source code is governed by the Mozilla Public License, v. 2.0,
// that can be found in the LICENSE file at the repository root.

/**
 * Pure window state for the UI Lab shell preview: tabs, each with its own
 * back/forward history, and the list of addresses typed so far.
 *
 * Every function returns a new state and never mutates its input, so the
 * preview element can render from the state alone and the rules below can be
 * tested without a DOM. Nothing here loads a page: `navigate` only records
 * what was typed.
 */

const BLANK_TITLE = 'New Tab';
const MAX_VISITED = 8;
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

// index -1 is the blank page every tab starts on; entries[0] is the first
// address typed in it.
const blankTab = (id) => ({ id, entries: [], index: -1, loads: 0 });

export function createShell() {
  return { tabs: [blankTab(1)], activeId: 1, nextId: 2, visited: [] };
}

export function activeTab(state) {
  return state.tabs.find((tab) => tab.id === state.activeId);
}

export function tabUrl(tab) {
  return tab.entries[tab.index] ?? '';
}

/**
 * Splits typed text into the host and what follows it, the way the address
 * field shows them. Text that is not an address comes back whole as `host`.
 */
export function splitAddress(input) {
  const text = input.trim();
  const whole = { host: text, rest: '' };
  if (!text || /\s/.test(text)) return whole;
  if (!SCHEME.test(text) && !text.includes('.')) return whole;
  try {
    const url = new URL(SCHEME.test(text) ? text : `https://${text}`);
    const host = url.hostname.replace(/^www\./, '');
    if (!host) return whole;
    const rest = url.pathname + url.search + url.hash;
    return { host, rest: rest === '/' ? '' : rest };
  } catch {
    return whole;
  }
}

export function tabTitle(tab) {
  return splitAddress(tabUrl(tab)).host || BLANK_TITLE;
}

/** Opens a blank tab at the end of the list and selects it. */
export function addTab(state) {
  const tab = blankTab(state.nextId);
  return {
    ...state,
    tabs: [...state.tabs, tab],
    activeId: tab.id,
    nextId: state.nextId + 1,
  };
}

export function selectTab(state, id) {
  return state.tabs.some((tab) => tab.id === id)
    ? { ...state, activeId: id }
    : state;
}

/**
 * Closes a tab. Closing the active tab selects the one below it, or the one
 * above when it was last. A window never has zero tabs: closing the only tab
 * replaces it with a blank one.
 */
export function closeTab(state, id) {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (tabs.length === 0) {
    return {
      ...state,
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

const changeActive = (state, change) => ({
  ...state,
  tabs: state.tabs.map((tab) =>
    tab.id === state.activeId ? change(tab) : tab,
  ),
});

/**
 * Records typed text as the active tab's next history entry, dropping any
 * forward entries, and moves it to the front of the visited list.
 */
export function navigate(state, input) {
  const text = input.trim();
  if (!text) return state;
  const next = changeActive(state, (tab) => ({
    ...tab,
    entries: [...tab.entries.slice(0, tab.index + 1), text],
    index: tab.index + 1,
    loads: 0,
  }));
  const visited = [text, ...state.visited.filter((item) => item !== text)];
  return { ...next, visited: visited.slice(0, MAX_VISITED) };
}

export const canGoBack = (tab) => tab.index >= 0;
export const canGoForward = (tab) => tab.index < tab.entries.length - 1;

export function goBack(state) {
  if (!canGoBack(activeTab(state))) return state;
  return changeActive(state, (tab) => ({
    ...tab,
    index: tab.index - 1,
    loads: 0,
  }));
}

export function goForward(state) {
  if (!canGoForward(activeTab(state))) return state;
  return changeActive(state, (tab) => ({
    ...tab,
    index: tab.index + 1,
    loads: 0,
  }));
}

/** Counts a reload of the active tab. A blank tab has nothing to reload. */
export function reload(state) {
  if (!tabUrl(activeTab(state))) return state;
  return changeActive(state, (tab) => ({ ...tab, loads: tab.loads + 1 }));
}

const matches = (text, query) =>
  text.toLowerCase().includes(query.trim().toLowerCase());

/** Visited addresses containing the query, most recent first. */
export function suggestions(state, query) {
  return state.visited.filter((item) => matches(item, query));
}

/** Tabs whose title or address contains the query, in tab order. */
export function filterTabs(state, query) {
  return state.tabs.filter((tab) =>
    matches(`${tabTitle(tab)} ${tabUrl(tab)}`, query),
  );
}
