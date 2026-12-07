/**
 * The sweeps prove nothing if they read a page before it renders. A first visit to a
 * lazy route takes seconds in jsdom, and the shell alone holds no leak to find, so a
 * sweep that read too early would pass having seen nothing. This keeps them honest.
 */

import { beforeAll, describe, expect, it } from 'vitest';

import { installDomStubs, loadApp, mountRoute } from './sweep/harness';

describe('the sweep harness', () => {
  let app: Awaited<ReturnType<typeof loadApp>>;

  beforeAll(async () => {
    installDomStubs();
    app = await loadApp('default');
  }, 60_000);

  it('waits for a lazy page on its first visit', async () => {
    localStorage.clear();
    localStorage.setItem('marcomm-role', 'CMO');
    const { texts } = await mountRoute(app.App, '/performance', false);
    expect(texts[0].text).toContain('Estimated ROI');
  }, 45_000);
});
