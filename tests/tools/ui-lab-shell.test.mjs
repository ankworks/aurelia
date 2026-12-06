// @vitest-environment jsdom
// The browser-shell layout preview: the pure state model and the custom
// element that renders it. Both are UI Lab code, not the browser.
import { beforeEach, describe, expect, it } from 'vitest';

import {
  NEW_TAB_TITLE,
  WORKSPACE_TONES,
  activeTab,
  activeWorkspace,
  addTab,
  addWorkspace,
  closeTab,
  commitAddress,
  createShellState,
  selectTab,
  switchWorkspace,
} from '../../packages/ui-lab/src/shell-model.js';
import '../../packages/ui-lab/src/shell-preview.js';

describe('shell state model', () => {
  it('starts with three workspaces of one empty tab each', () => {
    const state = createShellState();
    expect(state.workspaces.map((ws) => ws.name)).toEqual([
      'Personal',
      'Work',
      'Study',
    ]);
    expect(state.workspaces.map((ws) => ws.tone)).toEqual([...WORKSPACE_TONES]);
    expect(activeWorkspace(state).name).toBe('Personal');
    for (const workspace of state.workspaces) {
      expect(workspace.tabs).toHaveLength(1);
      expect(workspace.tabs[0].title).toBe(NEW_TAB_TITLE);
    }
    const ids = state.workspaces.flatMap((ws) => ws.tabs.map((tab) => tab.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('never mutates the state it is given', () => {
    const state = createShellState();
    const snapshot = JSON.stringify(state);
    addTab(state);
    addWorkspace(state, 'Travel');
    commitAddress(state, 'example.com');
    closeTab(state, activeTab(state).id);
    switchWorkspace(state, 'ws-2');
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('keeps tabs separate per workspace', () => {
    let state = commitAddress(createShellState(), 'example.com');
    state = addTab(state);
    expect(activeWorkspace(state).tabs).toHaveLength(2);

    state = switchWorkspace(state, 'ws-2');
    expect(activeWorkspace(state).tabs).toHaveLength(1);
    expect(activeTab(state).url).toBe('');

    state = switchWorkspace(state, 'ws-1');
    expect(activeWorkspace(state).tabs.map((tab) => tab.url)).toEqual([
      'example.com',
      '',
    ]);
  });

  it('ignores unknown workspace and tab ids', () => {
    const state = createShellState();
    expect(switchWorkspace(state, 'ws-99')).toBe(state);
    expect(selectTab(state, 'tab-99')).toBe(state);
    expect(closeTab(state, 'tab-99')).toBe(state);
    // A tab of another workspace is not reachable from the active one.
    expect(selectTab(state, 'tab-2')).toBe(state);
    expect(closeTab(state, 'tab-2')).toBe(state);
  });

  it('selects the right-hand neighbour when the selected tab closes', () => {
    let state = addTab(addTab(createShellState()));
    const [first, second, third] = activeWorkspace(state).tabs;

    state = selectTab(state, second.id);
    state = closeTab(state, second.id);
    expect(activeTab(state).id).toBe(third.id);

    state = closeTab(state, third.id);
    expect(activeTab(state).id).toBe(first.id);
  });

  it('keeps the selection when another tab closes', () => {
    let state = addTab(createShellState());
    const [first, second] = activeWorkspace(state).tabs;
    state = closeTab(state, first.id);
    expect(activeTab(state).id).toBe(second.id);
    expect(activeWorkspace(state).tabs).toHaveLength(1);
  });

  it('replaces the last tab instead of leaving a workspace empty', () => {
    let state = commitAddress(createShellState(), 'example.com');
    const closed = activeTab(state).id;
    state = closeTab(state, closed);
    expect(activeWorkspace(state).tabs).toHaveLength(1);
    expect(activeTab(state).id).not.toBe(closed);
    expect(activeTab(state).title).toBe(NEW_TAB_TITLE);
  });

  it('adds a workspace, selects it and cycles the tones', () => {
    let state = addWorkspace(createShellState(), '  Travel  ');
    expect(activeWorkspace(state).name).toBe('Travel');
    expect(activeWorkspace(state).tone).toBe(WORKSPACE_TONES[0]);
    expect(activeWorkspace(state).tabs).toHaveLength(1);
    state = addWorkspace(state, 'Side project');
    expect(activeWorkspace(state).tone).toBe(WORKSPACE_TONES[1]);
    const ids = state.workspaces.map((ws) => ws.id);
    expect(new Set(ids).size).toBe(5);
  });

  it('rejects blank workspace names and blank addresses', () => {
    const state = createShellState();
    expect(addWorkspace(state, '   ')).toBe(state);
    expect(addWorkspace(state, undefined)).toBe(state);
    expect(commitAddress(state, '  ')).toBe(state);
    expect(commitAddress(state, null)).toBe(state);
  });

  it('records the typed address on the selected tab only', () => {
    let state = addTab(createShellState());
    state = commitAddress(state, '  example.com/path ');
    const [first, second] = activeWorkspace(state).tabs;
    expect(first.url).toBe('');
    expect(second).toMatchObject({
      title: 'example.com/path',
      url: 'example.com/path',
    });
  });
});

describe('<aurelia-shell-preview>', () => {
  let shell;

  const tabs = () => [...shell.querySelectorAll('.shell-tab')];
  const workspaces = () => [...shell.querySelectorAll('.shell-workspace')];
  const pressed = () =>
    workspaces().find((b) => b.getAttribute('aria-pressed') === 'true');

  beforeEach(() => {
    document.body.replaceChildren();
    document.documentElement.removeAttribute('data-aurelia-theme');
    shell = document.createElement('aurelia-shell-preview');
    document.body.appendChild(shell);
  });

  it('puts the workspace switcher last in the sidebar, after the tabs', () => {
    const order = [...shell.querySelector('.shell-sidebar').children].map(
      (node) => node.className,
    );
    expect(order).toEqual([
      'shell-row',
      'shell-address',
      'shell-row',
      'shell-tabs',
      'shell-new-tab',
      'shell-workspaces',
    ]);
  });

  it('renders one selected tab and the three default workspaces', () => {
    expect(tabs()).toHaveLength(1);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(workspaces().map((b) => b.title)).toEqual([
      'Personal',
      'Work',
      'Study',
    ]);
    expect(pressed().title).toBe('Personal');
    expect(shell.dataset.tone).toBe('accent');
  });

  it('opens, selects and closes tabs', () => {
    shell.querySelector('.shell-new-tab').click();
    expect(tabs()).toHaveLength(2);
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true');

    tabs()[0].click();
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');

    tabs()[0].querySelector('.shell-tab-close').click();
    expect(tabs()).toHaveLength(1);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
  });

  it('records a submitted address without navigating', () => {
    shell.querySelector('.shell-address-input').value = 'example.com';
    shell
      .querySelector('.shell-address')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(tabs()[0].textContent).toBe('example.com');
    expect(shell.querySelector('.shell-page-title').textContent).toBe(
      'example.com',
    );
    expect(shell.querySelector('.shell-page-note').textContent).toContain(
      'does not load pages',
    );
  });

  it('switches workspace, tone and tab list together', () => {
    shell.querySelector('.shell-new-tab').click();
    workspaces()[1].click();
    expect(pressed().title).toBe('Work');
    expect(shell.dataset.tone).toBe('success');
    expect(tabs()).toHaveLength(1);

    workspaces()[0].click();
    expect(tabs()).toHaveLength(2);
  });

  it('adds a workspace from the switcher', () => {
    shell.querySelector('[data-action="new-workspace"]').click();
    expect(workspaces()).toHaveLength(4);
    expect(pressed().title).toBe('Workspace 4');
  });

  it('toggles the placeholder panels and labels them as scaffolded', () => {
    expect(shell.querySelector('.shell-panel')).toBeNull();

    shell.querySelector('[data-action="extensions"]').click();
    expect(shell.querySelector('.shell-panel').textContent).toContain(
      'SCAFFOLDED',
    );
    expect(
      shell
        .querySelector('[data-action="extensions"]')
        .getAttribute('aria-pressed'),
    ).toBe('true');

    shell.querySelector('[data-action="privacy"]').click();
    expect(shell.querySelector('.shell-panel h3').textContent).toBe(
      'Privacy protections',
    );

    shell.querySelector('[data-action="privacy"]').click();
    expect(shell.querySelector('.shell-panel')).toBeNull();
  });

  it('toggles the document theme and announces the change', () => {
    let announced = 0;
    const listener = () => {
      announced += 1;
    };
    document.addEventListener('aurelia-theme-change', listener);
    shell.querySelector('[data-action="theme"]').click();
    expect(document.documentElement.getAttribute('data-aurelia-theme')).toBe(
      'dark',
    );
    shell.querySelector('[data-action="theme"]').click();
    expect(document.documentElement.getAttribute('data-aurelia-theme')).toBe(
      'light',
    );
    document.removeEventListener('aurelia-theme-change', listener);
    expect(announced).toBe(2);
  });

  it('disables the navigation buttons the harness cannot honour', () => {
    const disabled = [...shell.querySelectorAll('.shell-button:disabled')];
    expect(disabled.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Back (not available in the harness)',
      'Reload (not available in the harness)',
    ]);
  });
});
