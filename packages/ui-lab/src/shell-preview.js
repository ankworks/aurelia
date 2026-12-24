// Copyright 2026 The Aurelia Authors
// Use of this source code is governed by the Mozilla Public License, v. 2.0,
// that can be found in the LICENSE file at the repository root.

/**
 * <aurelia-shell-preview> - a UI Lab sketch of the browser window: a vertical
 * tab rail on the left (hide it, search it, add and close tabs), and a
 * toolbar with back, forward, reload and a plain-text address field that
 * suggests addresses typed earlier. There is no assistant or agent entry
 * point, by decision.
 *
 * This is a harness preview, not Chromium UI: it loads no pages and changes
 * nothing in the native tab strip.
 */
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
} from './shell-model.js';

const STYLE = `
  :host { display: block; color: var(--aurelia-color-text, #14161c);
    font: 13px/1.4 var(--aurelia-type-family, system-ui, sans-serif); }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  button, input { font: inherit; color: inherit; border: 0; background: none; padding: 0; margin: 0; }
  button { cursor: pointer; }
  button:disabled { cursor: default; opacity: .35; }
  :focus-visible { outline: 2px solid var(--aurelia-color-accent, #4f5bd5); outline-offset: -2px; }
  svg { display: block; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6;
    stroke-linecap: round; stroke-linejoin: round; }

  .frame { display: flex; height: 480px; overflow: hidden; border-radius: 10px;
    border: 1px solid var(--aurelia-color-border, rgba(20, 22, 28, .12));
    background: var(--aurelia-color-background, #f6f7fb); }

  .rail { flex: none; width: 184px; display: flex; flex-direction: column; gap: 4px; padding: 8px; }
  .rail-head { display: flex; align-items: center; justify-content: space-between; height: 28px; padding: 0 2px; }
  .filter { height: 30px; padding: 0 10px; border-radius: 8px; background: var(--aurelia-color-background-elevated, #fff); }
  .tabs { display: flex; flex-direction: column; gap: 2px; min-height: 0; overflow-y: auto; }
  .tab { flex: none; display: flex; align-items: center; height: 36px; border-radius: 18px; }
  .tab:hover { background: var(--aurelia-color-border, rgba(20, 22, 28, .12)); }
  .tab[data-active] { background: var(--aurelia-color-background-elevated, #fff);
    box-shadow: var(--aurelia-effect-shadow-sm, 0 1px 2px rgba(20, 22, 28, .1)); }
  .pick { flex: 1; min-width: 0; height: 100%; display: flex; align-items: center; gap: 10px;
    padding: 0 4px 0 12px; border-radius: 18px; text-align: left; }
  .mark { flex: none; width: 16px; text-align: center; font-weight: 600; text-transform: uppercase;
    color: var(--aurelia-color-text-muted, #5a6072); }
  .title { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .close { visibility: hidden; margin-right: 4px; }
  .tab[data-active] .close, .tab:hover .close, .tab:focus-within .close { visibility: visible; }
  .none { margin: 8px 12px; color: var(--aurelia-color-text-muted, #5a6072); overflow-wrap: anywhere; }
  .new { flex: none; display: grid; place-items: center; height: 36px; margin-top: 6px; border-radius: 18px;
    border: 1px solid var(--aurelia-color-border, rgba(20, 22, 28, .12)); }
  .new:hover { background: var(--aurelia-color-background-elevated, #fff); }

  .icon { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 14px;
    color: var(--aurelia-color-text-muted, #5a6072); }
  .icon:hover:not(:disabled) { background: var(--aurelia-color-border, rgba(20, 22, 28, .12));
    color: var(--aurelia-color-text, #14161c); }

  .main { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column;
    background: var(--aurelia-color-background-elevated, #fff); }
  .bar { flex: none; display: flex; align-items: center; gap: 2px; height: 44px; padding: 0 8px; }
  .address { position: relative; flex: 1; min-width: 0; height: 30px; margin-left: 6px; }
  .address input { width: 100%; height: 100%; padding: 0 10px; border-radius: 8px; }
  .address[data-url] input:not(:focus) { color: transparent; }
  .shown { position: absolute; inset: 0; display: flex; align-items: center; padding: 0 10px;
    overflow: hidden; white-space: nowrap; pointer-events: none; }
  .address:focus-within .shown { display: none; }
  .host { font-weight: 600; }
  .rest { color: var(--aurelia-color-text-muted, #5a6072); }

  .suggest { position: absolute; z-index: 1; top: 42px; left: 100px; right: 12px; max-height: 300px; overflow-y: auto;
    padding: 6px; border-radius: 12px; background: var(--aurelia-color-background-elevated, #fff);
    border: 1px solid var(--aurelia-color-border, rgba(20, 22, 28, .12));
    box-shadow: var(--aurelia-effect-shadow-lg, 0 8px 24px rgba(20, 22, 28, .2)); }
  .option { width: 100%; height: 36px; display: flex; align-items: center; gap: 14px; padding: 0 10px;
    border-radius: 8px; text-align: left; }
  .option svg { flex: none; color: var(--aurelia-color-text-muted, #5a6072); }
  .option:hover, .option[aria-selected='true'] { background: var(--aurelia-color-background, #f6f7fb); }

  .page { flex: 1; min-height: 0; display: grid; place-content: center; gap: 4px; padding: 24px; text-align: center;
    border-top: 1px solid var(--aurelia-color-border, rgba(20, 22, 28, .12)); }
  .page strong { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  .page p { margin: 0; color: var(--aurelia-color-text-muted, #5a6072); }
`;

const PATHS = {
  rail: 'M4 5h16v14H4zM9.5 5v14',
  find: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20',
  back: 'M19 12H5M11 6l-6 6 6 6',
  forward: 'M5 12h14M13 6l6 6-6 6',
  reload: 'M19 12a7 7 0 1 1-2.05-4.95M19 4.5V9h-4.5',
  close: 'M7 7l10 10M17 7 7 17',
  plus: 'M12 6v12M6 12h12',
  history: 'M12 8v4l3 2M4.6 12a7.4 7.4 0 1 0 2.2-5.3M4 4.5V8h3.5',
};

const SVG = 'http://www.w3.org/2000/svg';

function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function iconButton(name, label, className = 'icon') {
  const button = el('button', { className, type: 'button' }, [icon(name)]);
  button.setAttribute('aria-label', label);
  return button;
}

export class AureliaShellPreview extends HTMLElement {
  #state = createShell();
  #railHidden = false;
  #finding = false;
  #suggesting = false;
  #cursor = -1;
  // What the suggestions are filtered by: empty on focus, so the address
  // already in the field does not hide everything else.
  #query = '';
  #ui = null;

  connectedCallback() {
    if (this.#ui) return;
    this.attachShadow({ mode: 'open' });
    this.#build();
    this.#render();
  }

  get state() {
    return this.#state;
  }

  #build() {
    const ui = {
      hide: iconButton('rail', 'Hide tabs'),
      find: iconButton('find', 'Search tabs'),
      filter: el('input', {
        className: 'filter',
        type: 'search',
        placeholder: 'Search tabs',
      }),
      tabs: el('nav', { className: 'tabs' }),
      add: iconButton('plus', 'New tab', 'new'),
      show: iconButton('rail', 'Show tabs'),
      back: iconButton('back', 'Back'),
      forward: iconButton('forward', 'Forward'),
      reload: iconButton('reload', 'Reload'),
      input: el('input', {
        type: 'text',
        placeholder: 'Search or type a URL',
        spellcheck: false,
      }),
      shown: el('span', { className: 'shown' }),
      suggest: el('div', { className: 'suggest', id: 'suggest' }),
      page: el('div', { className: 'page' }),
    };
    ui.filter.setAttribute('aria-label', 'Search tabs');
    ui.tabs.setAttribute('aria-label', 'Tabs');
    ui.input.setAttribute('aria-label', 'Address');
    ui.input.setAttribute('role', 'combobox');
    ui.input.setAttribute('aria-controls', 'suggest');
    ui.input.setAttribute('aria-autocomplete', 'list');
    ui.input.setAttribute('autocomplete', 'off');
    ui.shown.setAttribute('aria-hidden', 'true');
    ui.suggest.setAttribute('role', 'listbox');
    ui.suggest.setAttribute('aria-label', 'Typed earlier');
    ui.address = el('div', { className: 'address' }, [ui.input, ui.shown]);
    ui.rail = el('aside', { className: 'rail' }, [
      el('div', { className: 'rail-head' }, [ui.hide, ui.find]),
      ui.filter,
      ui.tabs,
      ui.add,
    ]);
    const main = el('div', { className: 'main' }, [
      el('div', { className: 'bar' }, [
        ui.show,
        ui.back,
        ui.forward,
        ui.reload,
        ui.address,
      ]),
      ui.suggest,
      ui.page,
    ]);
    this.shadowRoot.append(
      el('style', {}, [STYLE]),
      el('div', { className: 'frame' }, [ui.rail, main]),
    );
    this.#ui = ui;

    const railToggle = (hidden, focus) => () => {
      this.#railHidden = hidden;
      this.#render();
      focus.focus();
    };
    ui.hide.addEventListener('click', railToggle(true, ui.show));
    ui.show.addEventListener('click', railToggle(false, ui.hide));
    ui.find.addEventListener('click', () => this.#setFinding(!this.#finding));
    ui.filter.addEventListener('input', () => this.#renderTabs());
    ui.filter.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.#setFinding(false);
    });
    ui.add.addEventListener('click', () => {
      this.#finding = false;
      this.#apply(addTab(this.#state));
      ui.input.focus();
    });
    ui.back.addEventListener('click', () => this.#apply(goBack(this.#state)));
    ui.forward.addEventListener('click', () =>
      this.#apply(goForward(this.#state)),
    );
    ui.reload.addEventListener('click', () => this.#apply(reload(this.#state)));

    ui.input.addEventListener('focus', () => {
      ui.input.select();
      this.#setSuggesting(true, '');
    });
    ui.input.addEventListener('blur', () => {
      ui.input.value = tabUrl(activeTab(this.#state));
      this.#setSuggesting(false);
    });
    ui.input.addEventListener('input', () =>
      this.#setSuggesting(true, ui.input.value),
    );
    ui.input.addEventListener('keydown', (event) => this.#onAddressKey(event));
    // Keep focus in the field while a suggestion is pressed, so the blur
    // above does not remove the list before the click lands.
    ui.suggest.addEventListener('mousedown', (event) => event.preventDefault());
  }

  #apply(next) {
    this.#state = next;
    this.#render();
  }

  #go(text) {
    this.#state = navigate(this.#state, text);
    this.#ui.input.blur();
    this.#suggesting = false;
    this.#render();
  }

  #setFinding(finding) {
    this.#finding = finding;
    this.#ui.filter.value = '';
    this.#render();
    (finding ? this.#ui.filter : this.#ui.find).focus();
  }

  #setSuggesting(suggesting, query = '') {
    this.#suggesting = suggesting;
    this.#query = query;
    this.#cursor = -1;
    this.#renderSuggestions();
  }

  #onAddressKey(event) {
    const items = suggestions(this.#state, this.#query);
    if (event.key === 'Enter') {
      this.#go(
        this.#suggesting && items[this.#cursor]
          ? items[this.#cursor]
          : this.#ui.input.value,
      );
    } else if (event.key === 'Escape') {
      this.#ui.input.value = tabUrl(activeTab(this.#state));
      this.#setSuggesting(false);
    } else if (
      (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
      items.length
    ) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // -1 means "what is typed"; the cursor wraps through it.
      this.#cursor =
        ((this.#cursor + 1 + step + items.length + 1) % (items.length + 1)) - 1;
      this.#suggesting = true;
      this.#renderSuggestions();
    }
  }

  #render() {
    const ui = this.#ui;
    const tab = activeTab(this.#state);
    const url = tabUrl(tab);

    ui.rail.hidden = this.#railHidden;
    ui.show.hidden = !this.#railHidden;
    ui.filter.hidden = !this.#finding;
    ui.find.setAttribute('aria-expanded', String(this.#finding));

    ui.back.disabled = !canGoBack(tab);
    ui.forward.disabled = !canGoForward(tab);
    ui.reload.disabled = !url;

    if (this.shadowRoot.activeElement !== ui.input) ui.input.value = url;
    const { host, rest } = splitAddress(url);
    ui.address.toggleAttribute('data-url', Boolean(url));
    ui.shown.replaceChildren(
      el('span', { className: 'host' }, [host]),
      el('span', { className: 'rest' }, [rest]),
    );

    ui.page.dataset.loads = String(tab.loads);
    ui.page.replaceChildren(
      ...(url
        ? [
            el('strong', {}, [url]),
            el('p', {}, ['Not loaded. This preview opens no pages.']),
          ]
        : [el('p', {}, ['Blank tab'])]),
    );

    this.#renderTabs();
    this.#renderSuggestions();
  }

  #renderTabs() {
    const ui = this.#ui;
    const state = this.#state;
    const query = this.#finding ? ui.filter.value : '';
    const hadFocus = ui.tabs.contains(this.shadowRoot.activeElement);

    const rows = filterTabs(state, query).map((tab) => {
      const title = tabTitle(tab);
      const pick = el('button', { className: 'pick', type: 'button' }, [
        el('span', { className: 'mark' }, [tabUrl(tab) ? title[0] : '']),
        el('span', { className: 'title' }, [title]),
      ]);
      pick.addEventListener('click', () =>
        this.#apply(selectTab(this.#state, tab.id)),
      );
      const close = iconButton('close', `Close ${title}`, 'icon close');
      close.addEventListener('click', () =>
        this.#apply(closeTab(this.#state, tab.id)),
      );
      const row = el('div', { className: 'tab' }, [pick, close]);
      if (tab.id === state.activeId) {
        row.setAttribute('data-active', '');
        pick.setAttribute('aria-current', 'page');
      }
      return row;
    });
    ui.tabs.replaceChildren(
      ...(rows.length
        ? rows
        : [
            el('p', { className: 'none' }, [
              `No tab matches "${query.trim()}"`,
            ]),
          ]),
    );
    // The rows were rebuilt; put keyboard focus back on the selected tab.
    if (hadFocus) ui.tabs.querySelector('[aria-current]')?.focus();
  }

  #renderSuggestions() {
    const ui = this.#ui;
    const items = this.#suggesting ? suggestions(this.#state, this.#query) : [];
    const options = items.map((text, index) => {
      const option = el(
        'button',
        { className: 'option', type: 'button', id: `suggest-${index}` },
        [icon('history'), el('span', { className: 'title' }, [text])],
      );
      option.tabIndex = -1;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(index === this.#cursor));
      option.addEventListener('click', () => this.#go(text));
      return option;
    });
    ui.suggest.replaceChildren(...options);
    ui.suggest.hidden = options.length === 0;
    ui.input.setAttribute('aria-expanded', String(options.length > 0));
    if (this.#cursor >= 0 && options[this.#cursor]) {
      ui.input.setAttribute('aria-activedescendant', `suggest-${this.#cursor}`);
    } else {
      ui.input.removeAttribute('aria-activedescendant');
    }
  }
}

if (!customElements.get('aurelia-shell-preview')) {
  customElements.define('aurelia-shell-preview', AureliaShellPreview);
}
