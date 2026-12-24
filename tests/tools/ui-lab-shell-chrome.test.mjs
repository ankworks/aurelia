// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  activeTab,
  addSpace,
  addTab,
  closeTab,
  createShell,
  filterTabs,
  navigate,
  selectProfile,
  selectSpace,
  selectTab,
  spaceTabs,
  tabTitle,
  togglePinned,
} from '../../packages/ui-lab/src/shell-model.js';
import '../../packages/ui-lab/src/shell-preview.js';

describe('shell model: spaces, profiles, extensions', () => {
  it('keeps a separate tab list and selection per space', () => {
    let state = navigate(createShell(), 'a.example');
    state = navigate(addTab(state), 'b.example');
    state = addSpace(selectTab(state, 1));
    expect(state.spaces.map((space) => space.name)).toEqual([
      'Home',
      'Space 2',
    ]);
    expect(spaceTabs(state).map(tabTitle)).toEqual(['New Tab']);

    state = navigate(state, 'c.example');
    expect(filterTabs(state, 'example').map(tabTitle)).toEqual(['c.example']);

    state = selectSpace(state, 1);
    expect(spaceTabs(state).map(tabTitle)).toEqual(['a.example', 'b.example']);
    expect(tabTitle(activeTab(state))).toBe('a.example');

    state = selectSpace(state, state.spaces[1].id);
    expect(tabTitle(activeTab(state))).toBe('c.example');
  });

  it('touches only tabs of the space on screen, and refills that space', () => {
    const state = addSpace(navigate(createShell(), 'a.example'));
    expect(closeTab(state, 1)).toBe(state);
    expect(selectTab(state, 1)).toBe(state);

    const closed = closeTab(state, state.activeId);
    expect(spaceTabs(closed).map(tabTitle)).toEqual(['New Tab']);
    expect(closed.tabs).toHaveLength(2);
    expect(tabTitle(activeTab(selectSpace(closed, 1)))).toBe('a.example');
  });

  it('switches profile, pins extensions, and ignores unknown names', () => {
    const state = createShell();
    const pinned = (shell) =>
      shell.extensions.filter((item) => item.pinned).map((item) => item.name);
    expect(selectProfile(state, 'Work').profile).toBe('Work');
    expect(selectProfile(state, 'Nobody')).toBe(state);
    expect(selectSpace(state, 99)).toBe(state);
    expect(selectSpace(state, 1)).toBe(state);
    expect(pinned(togglePinned(state, 'Notes'))).toEqual([
      'Translate',
      'Blocker',
      'Notes',
    ]);
    expect(pinned(togglePinned(state, 'Translate'))).toEqual(['Blocker']);
    expect(pinned(state)).toEqual(['Translate', 'Blocker']);
  });
});

describe('<aurelia-shell-preview>: extensions, profile, spaces', () => {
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
  const menuItems = (element) => all(element, '.menu button');
  const pinned = (element) =>
    all(element, '.pinned button').map((node) =>
      node.getAttribute('aria-label'),
    );
  const rowTitles = (element) =>
    all(element, '.tab .title').map((node) => node.textContent);
  const open = (element, text) => {
    const input = q(element, '.address input');
    input.focus();
    input.value = text;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  };

  it('pins an extension from the Extensions menu and keeps the menu open', () => {
    const element = mount();
    expect(pinned(element)).toEqual(['Translate', 'Blocker']);
    expect(q(element, '.menu').hidden).toBe(true);

    button(element, 'Extensions').click();
    expect(q(element, '.menu').hidden).toBe(false);
    expect(button(element, 'Extensions').getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(
      menuItems(element).map((node) => node.getAttribute('aria-checked')),
    ).toEqual(['true', 'true', 'false']);

    menuItems(element)[2].click();
    expect(pinned(element)).toEqual(['Translate', 'Blocker', 'Notes']);
    expect(element.shadowRoot.activeElement).toBe(menuItems(element)[2]);
  });

  it('removes an extension from the toolbar through its own button', () => {
    const element = mount();
    button(element, 'Translate').click();
    expect(button(element, 'Translate').getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(menuItems(element).map((node) => node.textContent)).toEqual([
      'Remove from toolbar',
    ]);

    menuItems(element)[0].click();
    expect(pinned(element)).toEqual(['Blocker']);
    expect(q(element, '.menu').hidden).toBe(true);
    expect(element.shadowRoot.activeElement).toBe(
      button(element, 'Extensions'),
    );
  });

  it('switches profile from the profile menu', () => {
    const element = mount();
    const profile = button(element, 'Profile: Personal');
    profile.click();
    const items = menuItems(element);
    expect(
      items.map(
        (node) => `${node.textContent}:${node.getAttribute('aria-checked')}`,
      ),
    ).toEqual(['Personal:true', 'Work:false']);

    items[1].click();
    expect(profile.getAttribute('aria-label')).toBe('Profile: Work');
    expect(profile.textContent).toBe('W');
    expect(q(element, '.menu').hidden).toBe(true);
    expect(element.shadowRoot.activeElement).toBe(profile);
  });

  it('closes a menu on Escape, on its own button, and on a click elsewhere', () => {
    const element = mount();
    const extensions = button(element, 'Extensions');
    extensions.click();
    menuItems(element)[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(q(element, '.menu').hidden).toBe(true);
    expect(element.shadowRoot.activeElement).toBe(extensions);
    expect(extensions.getAttribute('aria-expanded')).toBe('false');

    extensions.click();
    extensions.click();
    expect(q(element, '.menu').hidden).toBe(true);

    extensions.click();
    q(element, '.page').click();
    expect(q(element, '.menu').hidden).toBe(true);
  });

  it('adds a space with its own tabs and switches back', () => {
    const element = mount();
    const spaces = () => all(element, '.space');
    open(element, 'a.example');
    button(element, 'New space').click();
    expect(spaces().map((node) => node.textContent)).toEqual([
      'Home',
      'Space 2',
    ]);
    expect(spaces()[1].getAttribute('aria-pressed')).toBe('true');
    expect(element.shadowRoot.activeElement).toBe(spaces()[1]);
    expect(rowTitles(element)).toEqual(['New Tab']);

    spaces()[0].click();
    expect(rowTitles(element)).toEqual(['a.example']);
    expect(q(element, '.address input').value).toBe('a.example');
  });

  it('draws window buttons that are not controls', () => {
    const element = mount();
    expect(q(element, '.window').getAttribute('aria-hidden')).toBe('true');
    expect(q(element, '.window button')).toBeNull();
    expect(element.shadowRoot.textContent).not.toMatch(
      /agent|assistant|\bAI\b/i,
    );
  });
});
