// Copyright 2026 The Aurelia Authors
// Use of this source code is governed by the Mozilla Public License, v. 2.0,
// that can be found in the LICENSE file at the repository root.

/**
 * <aurelia-shell-preview> - a UI Lab sketch of a minimal browser window:
 * one quiet top bar (address text, tab count button) around a page that sits
 * in the frame as a rounded card. Tabs live in an overview panel instead of a
 * tab strip. There is no assistant or agent entry point, by decision.
 *
 * This is a harness preview, not Chromium UI: it loads no pages and changes
 * nothing in the native tab strip.
 */
import {
  activeTab,
  addTab,
  closeTab,
  createShell,
  navigate,
  selectTab,
} from './shell-model.js';

const STYLE = `
  :host { display: block; font: 13px/1.4 system-ui, sans-serif; color: var(--aurelia-color-text, #1c1c1e); }
  .frame { position: relative; display: flex; flex-direction: column; height: 460px; padding: 0 8px 8px;
    background: var(--aurelia-color-background, #ececec); border-radius: 10px; overflow: hidden; }
  .bar { display: flex; align-items: center; gap: 8px; height: 44px; padding: 0 4px; }
  .address { flex: 1; min-width: 0; height: 30px; padding: 0 12px; border: 0; border-radius: 8px;
    background: transparent; color: inherit; font: inherit; }
  .address:hover, .address:focus { background: var(--aurelia-color-background-elevated, #fff); }
  .address:focus-visible, button:focus-visible { outline: 2px solid var(--aurelia-color-accent, #5b63d3); outline-offset: 1px; }
  button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; }
  .tabs-button { min-width: 32px; height: 32px; border-radius: 16px; background: var(--aurelia-color-background-elevated, #fff); font-weight: 600; }
  .page { flex: 1; min-height: 0; display: grid; place-items: center; border-radius: 12px;
    background: var(--aurelia-color-background-elevated, #fff); border: 1px solid var(--aurelia-color-border, #dcdcdc); }
  .page p { margin: 0; max-width: 80%; text-align: center; overflow-wrap: anywhere; opacity: .7; }
  .overview { position: absolute; top: 48px; right: 12px; width: 260px; max-height: 320px; overflow: auto; padding: 6px;
    border-radius: 12px; background: var(--aurelia-color-background-elevated, #fff);
    border: 1px solid var(--aurelia-color-border, #dcdcdc); box-shadow: 0 8px 24px rgba(0, 0, 0, .16); }
  .overview[hidden] { display: none; }
  .row { display: flex; align-items: center; border-radius: 8px; }
  .row[data-active] { background: var(--aurelia-color-accent-subtle, #e8e9fb); }
  .row .pick { flex: 1; min-width: 0; height: 32px; padding: 0 8px; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row .close { width: 28px; height: 28px; border-radius: 6px; }
  .new { width: 100%; height: 32px; margin-top: 4px; border-radius: 8px; text-align: left; padding: 0 8px; }
  .row .close:hover, .new:hover { background: var(--aurelia-color-background, #ececec); }
`;

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export class AureliaShellPreview extends HTMLElement {
  #state = createShell();
  #open = false;

  connectedCallback() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.#render();
  }

  get state() {
    return this.#state;
  }

  #update(next, open = this.#open) {
    this.#state = next;
    this.#open = open;
    this.#render();
  }

  #render() {
    const state = this.#state;
    const tab = activeTab(state);

    const address = el('input', {
      className: 'address',
      type: 'text',
      value: tab.url,
      placeholder: 'Search or enter address',
      spellcheck: false,
    });
    address.setAttribute('aria-label', 'Address');
    address.addEventListener('keydown', (event) => {
      if (event.key === 'Enter')
        this.#update(navigate(this.#state, address.value));
    });

    const tabsButton = el(
      'button',
      { className: 'tabs-button', type: 'button' },
      [String(state.tabs.length)],
    );
    tabsButton.setAttribute('aria-label', `Tabs, ${state.tabs.length} open`);
    tabsButton.setAttribute('aria-expanded', String(this.#open));
    tabsButton.addEventListener('click', () =>
      this.#update(this.#state, !this.#open),
    );

    const rows = state.tabs.map((item) => {
      const pick = el('button', { className: 'pick', type: 'button' }, [
        item.title,
      ]);
      pick.addEventListener('click', () =>
        this.#update(selectTab(this.#state, item.id), false),
      );
      const close = el('button', { className: 'close', type: 'button' }, [
        '\u00d7',
      ]);
      close.setAttribute('aria-label', `Close ${item.title}`);
      close.addEventListener('click', () =>
        this.#update(closeTab(this.#state, item.id)),
      );
      const row = el('div', { className: 'row' }, [pick, close]);
      if (item.id === state.activeId) row.setAttribute('data-active', '');
      return row;
    });
    const add = el('button', { className: 'new', type: 'button' }, [
      '+ New tab',
    ]);
    add.addEventListener('click', () =>
      this.#update(addTab(this.#state), false),
    );
    const overview = el('div', { className: 'overview', hidden: !this.#open }, [
      ...rows,
      add,
    ]);

    const page = el('div', { className: 'page' }, [
      el('p', {}, [
        tab.url
          ? `Would open: ${tab.url}`
          : 'Blank tab. This preview loads no pages.',
      ]),
    ]);

    const frame = el('div', { className: 'frame' }, [
      el('div', { className: 'bar' }, [address, tabsButton]),
      page,
      overview,
    ]);
    this.shadowRoot.replaceChildren(el('style', {}, [STYLE]), frame);
  }
}

if (!customElements.get('aurelia-shell-preview')) {
  customElements.define('aurelia-shell-preview', AureliaShellPreview);
}
