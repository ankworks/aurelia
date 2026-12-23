// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  activeTab,
  addTab,
  closeTab,
  createShell,
  navigate,
  selectTab,
  titleFor,
} from '../../packages/ui-lab/src/shell-model.js';
import '../../packages/ui-lab/src/shell-preview.js';

describe('shell model', () => {
  it('starts with one blank, active tab', () => {
    const state = createShell();
    expect(state.tabs).toHaveLength(1);
    expect(activeTab(state)).toEqual({ id: 1, url: '', title: 'New Tab' });
  });

  it('opens a new tab right after the active one and selects it', () => {
    let state = addTab(addTab(createShell())); // 1, 2, 3 - active 3
    state = addTab(selectTab(state, 1)); // new tab 4 goes after 1
    expect(state.tabs.map((tab) => tab.id)).toEqual([1, 4, 2, 3]);
    expect(state.activeId).toBe(4);
  });

  it('does not mutate the state it is given', () => {
    const state = Object.freeze({
      ...createShell(),
      tabs: Object.freeze([...createShell().tabs]),
    });
    expect(() => navigate(addTab(state), 'example.org')).not.toThrow();
    expect(state.tabs).toHaveLength(1);
  });

  it('selects the right neighbour when the active tab closes, else the left', () => {
    const three = addTab(addTab(createShell())); // 1, 2, 3
    expect(closeTab(selectTab(three, 2), 2).activeId).toBe(3);
    expect(closeTab(three, 3).activeId).toBe(2);
  });

  it('keeps the active tab when another tab closes', () => {
    const three = addTab(addTab(createShell()));
    expect(closeTab(three, 1).activeId).toBe(3);
  });

  it('replaces the last tab with a blank one instead of leaving none', () => {
    const state = closeTab(navigate(createShell(), 'example.org'), 1);
    expect(state.tabs).toEqual([{ id: 2, url: '', title: 'New Tab' }]);
    expect(state.activeId).toBe(2);
  });

  it('ignores unknown tab ids and empty input', () => {
    const state = createShell();
    expect(selectTab(state, 99)).toBe(state);
    expect(closeTab(state, 99)).toBe(state);
    expect(navigate(state, '   ')).toBe(state);
  });

  it('titles an address by its host and a search by its text', () => {
    expect(titleFor('https://www.example.org/a?b=1')).toBe('example.org');
    expect(titleFor('example.org/path')).toBe('example.org');
    expect(titleFor('pawnio la gi')).toBe('pawnio la gi');
    expect(titleFor('  ')).toBe('New Tab');
  });

  it('records typed text on the active tab only', () => {
    const state = navigate(addTab(createShell()), ' example.org ');
    expect(state.tabs.map((tab) => tab.url)).toEqual(['', 'example.org']);
  });
});

describe('<aurelia-shell-preview>', () => {
  const mount = () => {
    const element = document.createElement('aurelia-shell-preview');
    document.body.replaceChildren(element);
    return element;
  };
  const q = (element, selector) => element.shadowRoot.querySelector(selector);

  it('renders an address field, a tab button and no agent entry point', () => {
    const element = mount();
    expect(q(element, '.address').getAttribute('aria-label')).toBe('Address');
    expect(q(element, '.tabs-button').textContent).toBe('1');
    expect(q(element, '.overview').hidden).toBe(true);
    expect(element.shadowRoot.textContent).not.toMatch(
      /agent|assistant|\bAI\b/i,
    );
  });

  it('opens the overview, adds a tab and closes the overview again', () => {
    const element = mount();
    q(element, '.tabs-button').click();
    expect(q(element, '.overview').hidden).toBe(false);
    expect(q(element, '.tabs-button').getAttribute('aria-expanded')).toBe(
      'true',
    );
    q(element, '.new').click();
    expect(element.state.tabs).toHaveLength(2);
    expect(q(element, '.tabs-button').textContent).toBe('2');
    expect(q(element, '.overview').hidden).toBe(true);
  });

  it('records the typed address on Enter without loading anything', () => {
    const element = mount();
    const address = q(element, '.address');
    address.value = 'example.org';
    address.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(activeTab(element.state).title).toBe('example.org');
    expect(q(element, '.page').textContent).toBe('Would open: example.org');
    expect(q(element, 'iframe')).toBeNull();
  });

  it('writes typed text as text, never as markup', () => {
    const element = mount();
    const address = q(element, '.address');
    address.value = '<img src=x onerror=alert(1)>';
    address.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(q(element, 'img')).toBeNull();
  });
});
