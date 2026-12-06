// Copyright 2026 The Aurelia Authors
// Use of this source code is governed by the Mozilla Public License, v. 2.0,
// that can be found in the LICENSE file at the repository root.

/**
 * `<aurelia-shell-preview>` - layout preview of the browser shell: a vertical
 * sidebar holding the navigation buttons, the address field, the tab list and,
 * at the bottom, the workspace switcher.
 *
 * UI Lab version - for development harness only.
 * This is NOT the browser - it's a preview harness.
 *
 * STATUS: SCAFFOLDED - layout and state model only. Nothing is loaded, the
 * privacy and extension panels are placeholders, and Chromium's real tab
 * strip (C++ Views) is untouched.
 */
import {
  activeTab,
  activeWorkspace,
  addTab,
  addWorkspace,
  closeTab,
  commitAddress,
  createShellState,
  selectTab,
  switchWorkspace,
} from './shell-model.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  reload: 'M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5',
  theme: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  shield: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z',
  palette: 'M4 7h16M4 12h10M4 17h13',
  extensions:
    'M9 4h4v3a2 2 0 1 0 4 0h3v5h-3a2 2 0 1 0 0 4h3v4H9v-3a2 2 0 1 0-4 0H4V9h5z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5L21 21',
};

const PANELS = {
  privacy: {
    title: 'Privacy protections',
    body: 'SCAFFOLDED: the policy logic lives in packages/core; this panel has no settings UI yet.',
  },
  extensions: {
    title: 'Extensions',
    body: 'SCAFFOLDED: the harness cannot install or run extensions.',
  },
};

function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('shell-icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.appendChild(path);
  return svg;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function iconButton(name, label, action) {
  const button = el('button', 'shell-button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.dataset.action = action;
  button.appendChild(icon(name));
  return button;
}

export class AureliaShellPreviewElement extends HTMLElement {
  static get is() {
    return 'aurelia-shell-preview';
  }

  state = createShellState();
  openPanel = null;

  connectedCallback() {
    if (this.hasAttribute('data-rendered')) {
      return;
    }
    this.setAttribute('data-rendered', 'true');
    this.addEventListener('click', (event) => this.handleClick(event));
    this.addEventListener('submit', (event) => this.handleSubmit(event));
    this.render();
  }

  update(next) {
    if (next !== this.state) {
      this.state = next;
      this.render();
    }
  }

  handleClick(event) {
    const target = event.target.closest('[data-action]');
    if (!target || !this.contains(target)) {
      return;
    }
    const { action, id } = target.dataset;
    switch (action) {
      case 'select-tab':
        this.update(selectTab(this.state, id));
        break;
      case 'close-tab':
        event.stopPropagation();
        this.update(closeTab(this.state, id));
        break;
      case 'new-tab':
        this.update(addTab(this.state));
        break;
      case 'switch-workspace':
        this.update(switchWorkspace(this.state, id));
        break;
      case 'new-workspace':
        this.update(
          addWorkspace(
            this.state,
            `Workspace ${this.state.workspaces.length + 1}`,
          ),
        );
        break;
      case 'theme':
        this.toggleTheme();
        break;
      case 'palette':
        document.querySelector('aurelia-newtab')?.openCommandPalette();
        break;
      case 'privacy':
      case 'extensions':
        this.openPanel = this.openPanel === action ? null : action;
        this.render();
        break;
      default:
        break;
    }
  }

  handleSubmit(event) {
    event.preventDefault();
    const input = this.querySelector('.shell-address-input');
    this.update(commitAddress(this.state, input?.value));
  }

  toggleTheme() {
    const root = document.documentElement;
    const next =
      root.getAttribute('data-aurelia-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-aurelia-theme', next);
    document.dispatchEvent(new CustomEvent('aurelia-theme-change'));
  }

  render() {
    const workspace = activeWorkspace(this.state);
    const tab = activeTab(this.state);
    this.dataset.tone = workspace.tone;

    const sidebar = el('nav', 'shell-sidebar');
    sidebar.setAttribute('aria-label', 'Browser sidebar (preview)');

    const navRow = el('div', 'shell-row');
    const back = iconButton('back', 'Back (not available in the harness)', '');
    back.disabled = true;
    const reload = iconButton(
      'reload',
      'Reload (not available in the harness)',
      '',
    );
    reload.disabled = true;
    navRow.append(back, reload, iconButton('theme', 'Toggle theme', 'theme'));

    const form = el('form', 'shell-address');
    form.setAttribute('role', 'search');
    form.appendChild(icon('search'));
    const input = el('input', 'shell-address-input');
    input.type = 'text';
    input.value = tab.url;
    input.placeholder = 'Search or enter address';
    input.setAttribute('aria-label', 'Search or enter address');
    input.setAttribute('spellcheck', 'false');
    input.setAttribute('autocomplete', 'off');
    form.appendChild(input);

    const toolRow = el('div', 'shell-row');
    const privacy = iconButton('shield', 'Privacy protections', 'privacy');
    const extensions = iconButton('extensions', 'Extensions', 'extensions');
    privacy.setAttribute('aria-pressed', String(this.openPanel === 'privacy'));
    extensions.setAttribute(
      'aria-pressed',
      String(this.openPanel === 'extensions'),
    );
    toolRow.append(
      privacy,
      iconButton('palette', 'Command palette', 'palette'),
      extensions,
    );

    const tabs = el('div', 'shell-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-orientation', 'vertical');
    for (const item of workspace.tabs) {
      const row = el('div', 'shell-tab');
      row.setAttribute('role', 'tab');
      row.setAttribute('aria-selected', String(item.id === tab.id));
      row.tabIndex = item.id === tab.id ? 0 : -1;
      row.dataset.action = 'select-tab';
      row.dataset.id = item.id;
      row.appendChild(el('span', 'shell-tab-title', item.title));
      const close = iconButton('close', `Close ${item.title}`, 'close-tab');
      close.classList.add('shell-tab-close');
      close.dataset.id = item.id;
      row.appendChild(close);
      tabs.appendChild(row);
    }

    const newTabButton = el('button', 'shell-new-tab');
    newTabButton.type = 'button';
    newTabButton.dataset.action = 'new-tab';
    newTabButton.append(icon('plus'), el('span', '', 'New Tab'));

    const switcher = el('div', 'shell-workspaces');
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', 'Workspaces');
    for (const item of this.state.workspaces) {
      const button = el('button', 'shell-workspace');
      button.type = 'button';
      button.dataset.action = 'switch-workspace';
      button.dataset.id = item.id;
      button.dataset.tone = item.tone;
      button.title = item.name;
      button.setAttribute('aria-pressed', String(item.id === workspace.id));
      button.append(
        el('span', 'shell-workspace-dot'),
        el('span', 'shell-workspace-name', item.name),
      );
      switcher.appendChild(button);
    }
    switcher.appendChild(iconButton('plus', 'New workspace', 'new-workspace'));

    sidebar.append(navRow, form, toolRow, tabs, newTabButton, switcher);

    const content = el('div', 'shell-content');
    const page = el('div', 'shell-page');
    page.append(
      el('p', 'shell-page-workspace', workspace.name),
      el('h3', 'shell-page-title', tab.title),
      el(
        'p',
        'shell-page-note',
        tab.url === ''
          ? 'Empty tab. The harness does not load pages.'
          : `Typed: ${tab.url} - the harness does not load pages.`,
      ),
    );
    content.appendChild(page);
    if (this.openPanel) {
      const panel = el('aside', 'shell-panel');
      panel.setAttribute('aria-label', PANELS[this.openPanel].title);
      panel.append(
        el('h3', '', PANELS[this.openPanel].title),
        el('p', '', PANELS[this.openPanel].body),
      );
      content.appendChild(panel);
    }

    this.replaceChildren(sidebar, content);
  }
}

customElements.define(
  AureliaShellPreviewElement.is,
  AureliaShellPreviewElement,
);
