// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  activeTab,
  addTab,
  canGoBack,
  canGoForward,
  closeTab,
  createShell,
  filterTabs,
  goBack,
  goForward,
  navigate,
  reload,
  selectTab,
  splitAddress,
  suggestions,
  tabTitle,
  tabUrl,
} from '../../packages/ui-lab/src/shell-model.js';
import '../../packages/ui-lab/src/shell-preview.js';

const titles = (state) => state.tabs.map(tabTitle);

describe('shell model', () => {
  it('starts with one blank, active tab', () => {
    const state = createShell();
    expect(titles(state)).toEqual(['New Tab']);
    expect(tabUrl(activeTab(state))).toBe('');
    expect(state.visited).toEqual([]);
  });

  it('opens a new tab at the end of the list and selects it', () => {
    const state = addTab(selectTab(addTab(addTab(createShell())), 1));
    expect(state.tabs.map((tab) => tab.id)).toEqual([1, 2, 3, 4]);
    expect(state.activeId).toBe(4);
  });

  it('does not mutate the state it is given', () => {
    const start = createShell();
    const frozen = Object.freeze({
      ...start,
      tabs: Object.freeze(start.tabs.map((tab) => Object.freeze({ ...tab }))),
      visited: Object.freeze([]),
    });
    expect(() =>
      reload(goBack(navigate(addTab(frozen), 'example.org'))),
    ).not.toThrow();
    expect(frozen.tabs).toHaveLength(1);
  });

  it('selects the tab below when the active tab closes, else the one above', () => {
    const three = addTab(addTab(createShell()));
    expect(closeTab(selectTab(three, 2), 2).activeId).toBe(3);
    expect(closeTab(three, 3).activeId).toBe(2);
    expect(closeTab(three, 1).activeId).toBe(3);
  });

  it('replaces the last tab with a blank one and keeps what was visited', () => {
    const state = closeTab(navigate(createShell(), 'example.org'), 1);
    expect(titles(state)).toEqual(['New Tab']);
    expect(state.activeId).toBe(2);
    expect(state.visited).toEqual(['example.org']);
  });

  it('ignores unknown tab ids and empty input', () => {
    const state = createShell();
    expect(selectTab(state, 99)).toBe(state);
    expect(closeTab(state, 99)).toBe(state);
    expect(navigate(state, '   ')).toBe(state);
    expect(reload(state)).toBe(state);
    expect(goBack(state)).toBe(state);
    expect(goForward(state)).toBe(state);
  });

  it('splits an address into host and the rest, and leaves a search whole', () => {
    expect(splitAddress('https://www.example.org/a?b=1#c')).toEqual({
      host: 'example.org',
      rest: '/a?b=1#c',
    });
    expect(splitAddress('example.org')).toEqual({
      host: 'example.org',
      rest: '',
    });
    expect(splitAddress('pawnio la gi')).toEqual({
      host: 'pawnio la gi',
      rest: '',
    });
    expect(splitAddress('kernel')).toEqual({ host: 'kernel', rest: '' });
  });

  it('walks back to the blank page and forward again, per tab', () => {
    let state = navigate(navigate(createShell(), 'a.example'), 'b.example');
    state = navigate(addTab(state), 'c.example');
    state = selectTab(state, 1);
    expect(canGoForward(activeTab(state))).toBe(false);
    state = goBack(state);
    expect(titles(state)).toEqual(['a.example', 'c.example']);
    state = goBack(state);
    expect(titles(state)).toEqual(['New Tab', 'c.example']);
    expect(canGoBack(activeTab(state))).toBe(false);
    state = goForward(goForward(state));
    expect(titles(state)).toEqual(['b.example', 'c.example']);
  });

  it('drops forward entries when a new address is typed after going back', () => {
    const state = navigate(
      goBack(navigate(navigate(createShell(), 'a.example'), 'b.example')),
      'c.example',
    );
    expect(activeTab(state).entries).toEqual(['a.example', 'c.example']);
    expect(canGoForward(activeTab(state))).toBe(false);
  });

  it('counts reloads until the tab goes somewhere else', () => {
    const state = reload(reload(navigate(createShell(), 'a.example')));
    expect(activeTab(state).loads).toBe(2);
    expect(activeTab(navigate(state, 'b.example')).loads).toBe(0);
  });

  it('suggests what was typed, most recent first, once each, at most eight', () => {
    let state = createShell();
    for (const text of ['a.example', 'kernel', 'a.example'])
      state = navigate(state, text);
    expect(suggestions(state, '')).toEqual(['a.example', 'kernel']);
    expect(suggestions(state, ' KER ')).toEqual(['kernel']);
    for (let i = 0; i < 10; i += 1) state = navigate(state, `site${i}.example`);
    expect(suggestions(state, '')).toHaveLength(8);
    expect(suggestions(state, '')[0]).toBe('site9.example');
  });

  it('filters tabs by title or address', () => {
    let state = navigate(createShell(), 'https://example.org/kernel-notes');
    state = navigate(addTab(state), 'messenger.example');
    expect(filterTabs(state, 'kernel').map(tabTitle)).toEqual(['example.org']);
    expect(filterTabs(state, 'EXAMPLE')).toHaveLength(2);
    expect(filterTabs(state, 'nope')).toEqual([]);
  });
});

describe('<aurelia-shell-preview>', () => {
  const mount = () => {
    const element = document.createElement('aurelia-shell-preview');
    document.body.replaceChildren(element);
    return element;
  };
  const q = (element, selector) => element.shadowRoot.querySelector(selector);
  const all = (element, selector) => [
    ...element.shadowRoot.querySelectorAll(selector),
  ];
  const button = (element, label) =>
    q(element, `button[aria-label="${label}"]`);
  const address = (element) => q(element, '.address input');
  const type = (element, text) => {
    const input = address(element);
    input.focus();
    input.value = text;
    input.dispatchEvent(new Event('input'));
    return input;
  };
  const key = (input, name) =>
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, cancelable: true }),
    );
  const open = (element, text) => key(type(element, text), 'Enter');
  const rowTitles = (element) =>
    all(element, '.tab .title').map((node) => node.textContent);

  it('shows a tab rail, a toolbar with nothing to go back to, and no agent entry point', () => {
    const element = mount();
    expect(rowTitles(element)).toEqual(['New Tab']);
    expect(q(element, '.pick').getAttribute('aria-current')).toBe('page');
    for (const label of ['Back', 'Forward', 'Reload']) {
      expect(button(element, label).disabled).toBe(true);
    }
    expect(q(element, '.suggest').hidden).toBe(true);
    expect(element.shadowRoot.textContent).not.toMatch(
      /agent|assistant|\bAI\b/i,
    );
    expect(
      all(element, '[aria-label]')
        .map((node) => node.getAttribute('aria-label'))
        .join(),
    ).not.toMatch(/agent|assistant|\bAI\b/i);
  });

  it('adds a tab at the bottom of the rail and puts the cursor in the address field', () => {
    const element = mount();
    open(element, 'example.org');
    button(element, 'New tab').click();
    expect(rowTitles(element)).toEqual(['example.org', 'New Tab']);
    expect(element.shadowRoot.activeElement).toBe(address(element));
  });

  it('records the address on Enter, shows host and rest, and loads nothing', () => {
    const element = mount();
    open(element, 'https://example.org/docs');
    expect(rowTitles(element)).toEqual(['example.org']);
    expect(q(element, '.host').textContent).toBe('example.org');
    expect(q(element, '.rest').textContent).toBe('/docs');
    expect(q(element, '.page').textContent).toContain('Not loaded');
    expect(q(element, 'iframe')).toBeNull();
  });

  it('goes back, forward and reloads with the toolbar buttons', () => {
    const element = mount();
    open(element, 'a.example');
    open(element, 'b.example');
    button(element, 'Back').click();
    expect(address(element).value).toBe('a.example');
    expect(button(element, 'Forward').disabled).toBe(false);
    button(element, 'Forward').click();
    expect(address(element).value).toBe('b.example');
    button(element, 'Reload').click();
    expect(q(element, '.page').dataset.loads).toBe('1');
  });

  it('suggests earlier addresses on focus, filters as you type, and opens the picked one', () => {
    const element = mount();
    open(element, 'a.example');
    open(element, 'kernel');
    const input = address(element);
    input.focus();
    expect(all(element, '.option').map((node) => node.textContent)).toEqual([
      'kernel',
      'a.example',
    ]);
    expect(input.getAttribute('aria-expanded')).toBe('true');

    type(element, 'exam');
    expect(all(element, '.option').map((node) => node.textContent)).toEqual([
      'a.example',
    ]);
    key(input, 'ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toBe('suggest-0');
    key(input, 'Enter');
    expect(address(element).value).toBe('a.example');
    expect(q(element, '.suggest').hidden).toBe(true);
  });

  it('opens a suggestion when it is clicked', () => {
    const element = mount();
    open(element, 'a.example');
    open(element, 'b.example');
    address(element).focus();
    all(element, '.option')[1].click();
    expect(address(element).value).toBe('a.example');
  });

  it('puts the address back and closes the list on Escape', () => {
    const element = mount();
    open(element, 'a.example');
    const input = type(element, 'something else');
    key(input, 'Escape');
    expect(input.value).toBe('a.example');
    expect(q(element, '.suggest').hidden).toBe(true);
    expect(rowTitles(element)).toEqual(['a.example']);
  });

  it('selects and closes tabs from the rail, and never leaves none', () => {
    const element = mount();
    open(element, 'a.example');
    button(element, 'New tab').click();
    open(element, 'b.example');
    all(element, '.pick')[0].click();
    expect(address(element).value).toBe('a.example');
    button(element, 'Close a.example').click();
    expect(rowTitles(element)).toEqual(['b.example']);
    button(element, 'Close b.example').click();
    expect(rowTitles(element)).toEqual(['New Tab']);
  });

  it('searches tabs by name and says so when none match', () => {
    const element = mount();
    open(element, 'a.example');
    button(element, 'New tab').click();
    open(element, 'kernel');
    const find = button(element, 'Search tabs');
    const filter = q(element, '.filter');
    expect(filter.hidden).toBe(true);
    find.click();
    expect(filter.hidden).toBe(false);
    expect(element.shadowRoot.activeElement).toBe(filter);

    filter.value = 'ker';
    filter.dispatchEvent(new Event('input'));
    expect(rowTitles(element)).toEqual(['kernel']);
    filter.value = 'zzz';
    filter.dispatchEvent(new Event('input'));
    expect(q(element, '.none').textContent).toBe('No tab matches "zzz"');

    key(filter, 'Escape');
    expect(filter.hidden).toBe(true);
    expect(rowTitles(element)).toEqual(['a.example', 'kernel']);
  });

  it('hides the rail and brings it back from the toolbar', () => {
    const element = mount();
    expect(button(element, 'Show tabs').hidden).toBe(true);
    button(element, 'Hide tabs').click();
    expect(q(element, '.rail').hidden).toBe(true);
    expect(element.shadowRoot.activeElement).toBe(button(element, 'Show tabs'));
    button(element, 'Show tabs').click();
    expect(q(element, '.rail').hidden).toBe(false);
  });

  it('writes typed text as text, never as markup', () => {
    const element = mount();
    open(element, '<img src=x onerror=alert(1)>');
    address(element).focus();
    expect(q(element, 'img')).toBeNull();
  });
});
