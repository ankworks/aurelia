// Copyright 2026 The Aurelia Authors
// Use of this source code is governed by the Mozilla Public License, v. 2.0,
// that can be found in the LICENSE file at the repository root.

/**
 * State model for the browser-shell layout preview (sidebar tabs and
 * workspaces).
 *
 * UI Lab only - this is NOT the browser. Chromium's real tab strip is C++
 * Views code and does not consume this module. It exists so the layout the
 * project wants (vertical sidebar, workspaces at the bottom) can be exercised
 * and unit tested before any browser integration is attempted.
 *
 * Every function is pure: it returns a new state and never mutates its input.
 */

/** Token-backed colour tones a workspace can use, in assignment order. */
export const WORKSPACE_TONES = Object.freeze(['accent', 'success', 'warning']);

export const NEW_TAB_TITLE = 'New Tab';

const newTab = (id) => ({ id: `tab-${id}`, title: NEW_TAB_TITLE, url: '' });

const newWorkspace = (id, name, tone, tabId) => {
  const tab = newTab(tabId);
  return { id: `ws-${id}`, name, tone, tabs: [tab], activeTabId: tab.id };
};

/** The initial state: three workspaces, each with one empty tab. */
export function createShellState() {
  const names = ['Personal', 'Work', 'Study'];
  const workspaces = names.map((name, index) =>
    newWorkspace(index + 1, name, WORKSPACE_TONES[index], index + 1),
  );
  return {
    workspaces,
    activeWorkspaceId: workspaces[0].id,
    nextId: names.length + 1,
  };
}

export function activeWorkspace(state) {
  return state.workspaces.find((ws) => ws.id === state.activeWorkspaceId);
}

export function activeTab(state) {
  const workspace = activeWorkspace(state);
  return workspace.tabs.find((tab) => tab.id === workspace.activeTabId);
}

const replaceActiveWorkspace = (state, update) => ({
  ...state,
  workspaces: state.workspaces.map((ws) =>
    ws.id === state.activeWorkspaceId ? update(ws) : ws,
  ),
});

/** Switches workspace; an unknown id leaves the state unchanged. */
export function switchWorkspace(state, workspaceId) {
  if (!state.workspaces.some((ws) => ws.id === workspaceId)) {
    return state;
  }
  return { ...state, activeWorkspaceId: workspaceId };
}

/**
 * Adds a workspace and makes it active. A blank name is rejected (state
 * unchanged) so the switcher can never show an unlabeled entry.
 */
export function addWorkspace(state, name) {
  const trimmed = String(name ?? '').trim();
  if (trimmed === '') {
    return state;
  }
  const tone =
    WORKSPACE_TONES[state.workspaces.length % WORKSPACE_TONES.length];
  const workspace = newWorkspace(state.nextId, trimmed, tone, state.nextId);
  return {
    workspaces: [...state.workspaces, workspace],
    activeWorkspaceId: workspace.id,
    nextId: state.nextId + 1,
  };
}

/** Opens an empty tab in the active workspace and selects it. */
export function addTab(state) {
  const tab = newTab(state.nextId);
  return {
    ...replaceActiveWorkspace(state, (ws) => ({
      ...ws,
      tabs: [...ws.tabs, tab],
      activeTabId: tab.id,
    })),
    nextId: state.nextId + 1,
  };
}

/** Selects a tab of the active workspace; an unknown id is ignored. */
export function selectTab(state, tabId) {
  if (!activeWorkspace(state).tabs.some((tab) => tab.id === tabId)) {
    return state;
  }
  return replaceActiveWorkspace(state, (ws) => ({ ...ws, activeTabId: tabId }));
}

/**
 * Closes a tab of the active workspace. A workspace never ends up with zero
 * tabs: closing the last one replaces it with an empty tab. Closing the
 * selected tab selects its right-hand neighbour, or the new last tab.
 */
export function closeTab(state, tabId) {
  const workspace = activeWorkspace(state);
  const index = workspace.tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) {
    return state;
  }
  if (workspace.tabs.length === 1) {
    const tab = newTab(state.nextId);
    return {
      ...replaceActiveWorkspace(state, (ws) => ({
        ...ws,
        tabs: [tab],
        activeTabId: tab.id,
      })),
      nextId: state.nextId + 1,
    };
  }
  const tabs = workspace.tabs.filter((tab) => tab.id !== tabId);
  const activeTabId =
    workspace.activeTabId === tabId
      ? tabs[Math.min(index, tabs.length - 1)].id
      : workspace.activeTabId;
  return replaceActiveWorkspace(state, (ws) => ({ ...ws, tabs, activeTabId }));
}

/**
 * Records what was typed in the address field on the selected tab. The
 * harness does not navigate anywhere; blank input is ignored.
 */
export function commitAddress(state, input) {
  const text = String(input ?? '').trim();
  if (text === '') {
    return state;
  }
  const selected = activeTab(state);
  return replaceActiveWorkspace(state, (ws) => ({
    ...ws,
    tabs: ws.tabs.map((tab) =>
      tab.id === selected.id ? { ...tab, title: text, url: text } : tab,
    ),
  }));
}
