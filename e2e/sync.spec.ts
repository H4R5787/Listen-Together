import { expect, test } from '@playwright/test';

/**
 * Two-context End-to-End Synchronization Test
 *
 * Preconditions:
 *   1. PostgreSQL & Redis running (docker compose up -d postgres redis)
 *   2. Backend server running at http://localhost:4000
 *   3. Frontend dev server running at http://localhost:5173
 */
test.describe('Listen Together — Two-Client Sync E2E', () => {
  test('host creates room, friend joins via invite link, both sync playback & queue', async ({
    browser,
  }) => {
    // Emulate two independent devices/users with separate browser contexts
    const aliceContext = await browser.newContext();
    const bobContext = await browser.newContext();

    // Stub YouTube search endpoint so test runs deterministically even without a live YOUTUBE_API_KEY
    const mockSearchHandler = async (route: any) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          results: [
            {
              provider: 'YOUTUBE',
              providerTrackId: 'jfKfPfyJRdk',
              title: 'lofi hip hop radio - beats to relax/study to',
              artist: 'Lofi Girl',
              artworkUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
              durationMs: 240_000,
              isEmbeddable: true,
            },
          ],
          providerStatus: {
            provider: 'YOUTUBE',
            searchConfigured: true,
            urlResolveSupported: true,
          },
        }),
      });
    };

    await aliceContext.route('**/api/music/search*', mockSearchHandler);
    await bobContext.route('**/api/music/search*', mockSearchHandler);

    const alicePage = await aliceContext.newPage();
    const bobPage = await bobContext.newPage();

    try {
      // 1. Alice visits landing page and creates a room
      await alicePage.goto('/');
      await alicePage.getByRole('link', { name: /Create Listening Room/i }).click();

      await alicePage.getByLabel('Your Display Name').fill('Alice');
      await alicePage.getByLabel('Room Name').fill('E2E Sync Session');
      await alicePage.getByRole('button', { name: /Create Room & Enter/i }).click();

      await alicePage.waitForURL(/\/room\/[0-9a-f-]+/);
      await expect(alicePage.getByRole('heading', { name: 'E2E Sync Session' })).toBeVisible();

      // 2. Alice opens Invite modal and grabs the invite link
      await alicePage.getByRole('button', { name: /Invite/i }).click();
      const inviteLinkInput = alicePage.locator('input[readonly]').first();
      const inviteLink = await inviteLinkInput.inputValue();
      expect(inviteLink).toContain('/join/');
      await alicePage.getByRole('button', { name: 'Close' }).click();

      // 3. Bob opens the invite link in an independent browser context
      await bobPage.goto(inviteLink);
      await bobPage.getByLabel('Your Display Name').fill('Bob');
      await bobPage.getByRole('button', { name: /Join Room/i }).click();

      await bobPage.waitForURL(/\/room\/[0-9a-f-]+/);
      await expect(bobPage.getByText('Alice')).toBeVisible();
      await expect(alicePage.getByText('Bob')).toBeVisible();

      // 4. Alice searches for a track and adds it to the queue (starts playing immediately)
      await alicePage.getByLabel(/Search music or paste YouTube URL/i).fill('lofi');
      await alicePage.getByRole('button', { name: 'Search' }).click();
      await alicePage.getByRole('button', { name: /Add/i }).first().click();

      // Verify both Alice and Bob receive the track
      await expect(
        alicePage.getByText('lofi hip hop radio - beats to relax/study to'),
      ).toBeVisible();
      await expect(
        bobPage.getByText('lofi hip hop radio - beats to relax/study to'),
      ).toBeVisible();

      // 5. Bob pauses playback; verify Alice's controls reflect paused state ("Play" button becomes visible)
      const bobPauseBtn = bobPage.getByRole('button', { name: 'Pause' });
      await expect(bobPauseBtn).toBeVisible({ timeout: 10_000 });
      await bobPauseBtn.click();

      await expect(alicePage.getByRole('button', { name: 'Play' })).toBeVisible({
        timeout: 10_000,
      });

      // 6. Alice resumes playback; verify Bob receives playing state and stays synced
      await alicePage.getByRole('button', { name: 'Play' }).click();
      await expect(bobPage.getByRole('button', { name: 'Pause' })).toBeVisible({
        timeout: 10_000,
      });

      // Verify sync status indicator on both clients shows connected & synced
      await expect(alicePage.getByText(/Synced|Correcting/i)).toBeVisible();
      await expect(bobPage.getByText(/Synced|Correcting/i)).toBeVisible();

      // 7. Bob sends a chat message and Alice receives it
      await bobPage.getByLabel('Chat message').fill('Hearing it crystal clear!');
      await bobPage.getByRole('button', { name: 'Send message' }).click();
      await expect(alicePage.getByText('Hearing it crystal clear!')).toBeVisible();
    } finally {
      await aliceContext.close();
      await bobContext.close();
    }
  });
});
