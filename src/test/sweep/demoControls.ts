/**
 * ADMIN-002. Runs one control of Administration > Demo controls, as the Platform Admin
 * would: the button in its page's group, then the confirm.
 */

import { fireEvent, screen, within } from '@testing-library/react';

export async function runDemoControl(page: string, button: string, confirm: string): Promise<void> {
  const group = await screen.findByRole('group', { name: page });
  fireEvent.click(within(group).getByRole('button', { name: button }));
  const dialog = await screen.findByTestId('decision-confirm');
  fireEvent.click(within(dialog).getByRole('button', { name: confirm }));
}

/** Picks an option in a control's picker (a PickList combobox) inside its page's group. */
export async function pickInDemoControl(page: string, label: string, option: string): Promise<void> {
  const group = await screen.findByRole('group', { name: page });
  fireEvent.keyDown(within(group).getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
}
