/**
 * Testing report R67. The critical axe rules the report found on six pages, checked
 * without axe (it is not a dependency): ARIA attribute values (aria-valid-attr-value),
 * buttons and links with no accessible name (button-name, link-name), form fields with
 * no label (label), and a visible label the accessible name does not contain
 * (label-content-name-mismatch). Each finding names the element so a failure says
 * where to look.
 */

const IDREF_ATTRS = ['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-owns', 'aria-activedescendant', 'aria-errormessage', 'aria-details'];
const TRISTATE = new Set(['true', 'false', 'mixed']);
const BOOLEAN_ATTRS: Record<string, Set<string>> = {
  'aria-expanded': new Set(['true', 'false', 'undefined']),
  'aria-selected': new Set(['true', 'false', 'undefined']),
  'aria-hidden': new Set(['true', 'false', 'undefined']),
  'aria-disabled': new Set(['true', 'false']),
  'aria-busy': new Set(['true', 'false']),
  'aria-modal': new Set(['true', 'false']),
  'aria-multiselectable': new Set(['true', 'false']),
  'aria-readonly': new Set(['true', 'false']),
  'aria-required': new Set(['true', 'false']),
  'aria-atomic': new Set(['true', 'false']),
  'aria-invalid': new Set(['true', 'false', 'grammar', 'spelling']),
  'aria-checked': new Set([...TRISTATE, 'undefined']),
  'aria-pressed': new Set([...TRISTATE, 'undefined']),
  'aria-current': new Set(['page', 'step', 'location', 'date', 'time', 'true', 'false']),
  'aria-sort': new Set(['ascending', 'descending', 'none', 'other']),
  'aria-orientation': new Set(['horizontal', 'vertical', 'undefined']),
  'aria-live': new Set(['off', 'polite', 'assertive']),
  'aria-haspopup': new Set(['true', 'false', 'menu', 'listbox', 'tree', 'grid', 'dialog']),
  'aria-autocomplete': new Set(['inline', 'list', 'both', 'none']),
};
const NUMBER_ATTRS = ['aria-valuenow', 'aria-valuemin', 'aria-valuemax'];
const INTEGER_ATTRS = ['aria-level', 'aria-posinset', 'aria-setsize', 'aria-colcount', 'aria-rowcount', 'aria-colindex', 'aria-rowindex', 'aria-colspan', 'aria-rowspan'];

export interface AriaFinding {
  rule: string;
  element: string;
  detail: string;
}

const describe = (el: Element): string => {
  const id = el.id ? `#${el.id}` : '';
  const role = el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : '';
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return `<${el.tagName.toLowerCase()}${id}${role}> "${text}"`;
};

const isHidden = (el: Element): boolean => el.closest('[hidden], [aria-hidden="true"]') !== null;

/** The accessible name, as far as these rules need it. */
function nameOf(el: Element): string {
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby) {
    const text = labelledby
      .split(/\s+/)
      .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    if (text) return text;
  }
  const label = el.getAttribute('aria-label')?.trim();
  if (label) return label;
  const labelled = (el as Partial<HTMLButtonElement>).labels;
  const labels = labelled ? [...labelled].map((l) => l.textContent ?? '').join(' ').trim() : '';
  if (labels) return labels;
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
    return el.getAttribute('title')?.trim() || el.getAttribute('placeholder')?.trim() || '';
  }
  /* ARIA takes no name from content for these roles: a combobox showing "Pick a
     record" is still unnamed. */
  if (['combobox', 'textbox', 'searchbox', 'listbox', 'slider', 'spinbutton'].includes(el.getAttribute('role') ?? '')) {
    return el.getAttribute('title')?.trim() || '';
  }
  const text = [...el.childNodes]
    .map((node) => {
      if (node.nodeType === 3) return node.textContent ?? '';
      if (node instanceof Element) {
        if (node.getAttribute('aria-hidden') === 'true') return '';
        if (node instanceof SVGElement) return node.querySelector('title')?.textContent ?? '';
        if (node instanceof HTMLImageElement) return node.alt;
        return nameOf(node) || (node.textContent ?? '');
      }
      return '';
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || el.getAttribute('title')?.trim() || '';
}

const visibleText = (el: Element): string =>
  [...el.childNodes]
    .map((node) => {
      if (node.nodeType === 3) return node.textContent ?? '';
      if (node instanceof Element && node.getAttribute('aria-hidden') !== 'true' && !node.classList.contains('sr-only')) return visibleText(node);
      return '';
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

const normal = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function ariaFindings(root: ParentNode = document): AriaFinding[] {
  const findings: AriaFinding[] = [];
  const doc = root instanceof Document ? root : (root as Element).ownerDocument;
  const all = [...root.querySelectorAll('*')];

  for (const el of all) {
    for (const attr of IDREF_ATTRS) {
      const value = el.getAttribute(attr);
      if (value === null) continue;
      const ids = value.split(/\s+/).filter(Boolean);
      if (ids.length === 0) {
        findings.push({ rule: 'aria-valid-attr-value', element: describe(el), detail: `${attr} is empty` });
        continue;
      }
      /* axe allows a control's popup to be absent while it is collapsed, and a tab's
         panel while the tab is not selected. */
      if (attr === 'aria-controls' && (el.getAttribute('aria-expanded') === 'false' || el.getAttribute('aria-selected') === 'false')) continue;
      const missing = ids.filter((id) => !doc.getElementById(id));
      if (missing.length === ids.length) {
        findings.push({ rule: 'aria-valid-attr-value', element: describe(el), detail: `${attr} names no element (${missing.join(', ')})` });
      }
    }
    for (const [attr, allowed] of Object.entries(BOOLEAN_ATTRS)) {
      const value = el.getAttribute(attr);
      if (value !== null && !allowed.has(value)) {
        findings.push({ rule: 'aria-valid-attr-value', element: describe(el), detail: `${attr}="${value}"` });
      }
    }
    for (const attr of NUMBER_ATTRS) {
      const value = el.getAttribute(attr);
      if (value !== null && (value.trim() === '' || !Number.isFinite(Number(value)))) {
        findings.push({ rule: 'aria-valid-attr-value', element: describe(el), detail: `${attr}="${value}"` });
      }
    }
    for (const attr of INTEGER_ATTRS) {
      const value = el.getAttribute(attr);
      if (value !== null && !/^-?\d+$/.test(value.trim())) {
        findings.push({ rule: 'aria-valid-attr-value', element: describe(el), detail: `${attr}="${value}"` });
      }
    }
  }

  const controls = all.filter(
    (el) => !isHidden(el) && (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || (el.tagName === 'A' && el.hasAttribute('href'))),
  );
  for (const el of controls) {
    const name = nameOf(el);
    if (!name) {
      findings.push({ rule: el.tagName === 'A' ? 'link-name' : 'button-name', element: describe(el), detail: 'no accessible name' });
      continue;
    }
    const label = el.getAttribute('aria-label');
    const shown = visibleText(el);
    if (el.getAttribute('role') !== 'combobox' && label && shown && /\p{L}/u.test(shown) && !normal(label).includes(normal(shown))) {
      findings.push({ rule: 'label-content-name-mismatch', element: describe(el), detail: `name "${label}" does not contain visible "${shown}"` });
    }
  }

  const fields = all.filter(
    (el) =>
      !isHidden(el) &&
      ((el instanceof HTMLInputElement && !['hidden', 'submit', 'button', 'reset'].includes(el.type)) ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement ||
        ['combobox', 'textbox', 'slider', 'spinbutton', 'searchbox', 'switch', 'checkbox', 'radio'].includes(el.getAttribute('role') ?? '')),
  );
  for (const el of fields) {
    /* A Radix select keeps a native select for forms, hidden from the tree. */
    if (el instanceof HTMLSelectElement && el.getAttribute('aria-hidden') === 'true') continue;
    if (!nameOf(el)) findings.push({ rule: 'label', element: describe(el), detail: 'form field with no label' });
  }
  return findings;
}
