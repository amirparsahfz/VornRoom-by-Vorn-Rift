import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const playwrightCorePath = '/usr/local/share/bun-global/node_modules/playwright-core';
const chromiumBinaryPath =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const BASE_URL = 'http://127.0.0.1:3000';

interface ExportedDiagnosticsReport {
  websocket: {
    status: string;
    outboundQueueLength: number;
    pendingAckCount: number;
  };
  signalingArchitecture: {
    mode: string;
    redisConfigured: boolean;
    singleReplicaRequired: boolean;
  } | null;
  turnConfiguration: {
    hasTurn: boolean;
    reliableConnectivitySupported: boolean;
    warnings: string[];
  } | null;
  localMedia: {
    audioOnly: boolean;
    micEnabled: boolean;
    camEnabled: boolean;
    localAudioTrackState: string;
    localVideoTrackState: string;
    audioPlaybackBlocked: boolean;
  };
  connectionStages: Array<{
    id: string;
    order: number;
    label: string;
    status: string;
    detail: string;
  }>;
  networkSummary: {
    peerCount: number;
    totalDownKbps: number | null;
    avgRttMs: number | null;
    maxLossPct: number | null;
  } | null;
  peers: Array<{
    participantId: string;
    role: string;
    signalingState: string;
    iceGatheringState: string;
    iceConnectionState: string;
    connectionState: string;
    localDescription: { present: boolean; type: string | null };
    remoteDescription: { present: boolean; type: string | null };
    audioSender: { transceiverMid: string | null; currentDirection: string | null; trackState: string; active: boolean };
    videoSender: { transceiverMid: string | null; currentDirection: string | null; trackState: string; active: boolean };
    audioReceiver: { transceiverMid: string | null; currentDirection: string | null; trackState: string; active: boolean };
    videoReceiver: { transceiverMid: string | null; currentDirection: string | null; trackState: string; active: boolean };
    incomingRtp: {
      audio: { packetsReceived: number | null; bitrateKbps: number | null };
      video: { packetsReceived: number | null; framesDecoded: number | null; bitrateKbps: number | null };
    } | null;
    outgoingRtp: {
      audio: { packetsSent: number | null; bitrateKbps: number | null };
      video: { packetsSent: number | null; bitrateKbps: number | null };
    } | null;
    selectedCandidatePair: { available: boolean; localCandidateType: string | null } | null;
    currentRttMs: number | null;
    remotePlayback: {
      audio: { playbackActive: boolean; autoplayBlocked: boolean } | null;
      video: { framesRenderedVerified: boolean; videoWidth: number | null; videoHeight: number | null } | null;
    };
  }>;
}

interface PlaywrightLocator {
  first(): PlaywrightLocator;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  inputValue(): Promise<string>;
  waitFor(opts?: { state?: string; timeout?: number }): Promise<void>;
}

interface PlaywrightWs {
  on(event: 'framesent' | 'framereceived', cb: (ev: { payload: string | Buffer }) => void): void;
}

interface PlaywrightPage {
  locator(selector: string): PlaywrightLocator;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  waitForEvent(event: 'download', opts?: { timeout?: number }): Promise<{ path(): Promise<string | null> }>;
  goto(url: string, opts?: { waitUntil?: string }): Promise<unknown>;
  evaluate<T, A = undefined>(fn: (arg: A) => T | Promise<T>, arg?: A): Promise<T>;
  on(event: 'websocket', cb: (ws: PlaywrightWs) => void): void;
  on(event: 'pageerror', cb: (err: Error) => void): void;
  on(event: 'console', cb: (msg: { type(): string; text(): string }) => void): void;
  keyboard: { press(key: string): Promise<void> };
}

interface PlaywrightModule {
  chromium: {
    launch(opts: { executablePath: string; headless: boolean; args: string[] }): Promise<{
      newContext(opts: { acceptDownloads: boolean }): Promise<{
        newPage(): Promise<PlaywrightPage>;
        close(): Promise<void>;
      }>;
      close(): Promise<void>;
    }>;
  };
}

const FORBIDDEN_ORDINARY_USER_DIAGNOSTIC_PATTERNS = [
  /Network Diagnostics/i,
  /وضعیت اتصال/,
  /TURN relay is not configured/i,
  /TURN Server Not Configured/i,
  /STUN-only/i,
  /STUN Only/i,
  /Redis Pub\/Sub/i,
  /Single-Instance \(1 Replica Required\)/i,
  /Peer Connection Diagnostics/i,
  /Export Diagnostics JSON/i,
  /خروجی JSON امن/,
  /جزئیات عیب‌یابی/,
  /سرور TURN فعال نیست/,
];

async function assertNoDiagnosticsVisible(page: PlaywrightPage, label: string): Promise<void> {
  assert.equal(
    await page.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').count(),
    0,
    `${label}: Network Diagnostics button must be hidden from ordinary users`,
  );
  const bodyText = await page.evaluate(() => document.body.innerText || '');
  for (const re of FORBIDDEN_ORDINARY_USER_DIAGNOSTIC_PATTERNS) {
    assert.equal(re.test(bodyText), false, `${label}: Forbidden diagnostic text matched ${re} in UI`);
  }
}

async function exportDiagnosticsFromPage(page: PlaywrightPage): Promise<ExportedDiagnosticsReport> {
  const diagBtn = page.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]');
  const exportBtn = page.locator('button:has-text("Export Diagnostics JSON"), button:has-text("خروجی JSON امن")');

  if (!(await exportBtn.isVisible())) {
    await diagBtn.click();
    await exportBtn.waitFor({ state: 'visible', timeout: 5000 });
  }

  const refreshBtn = page.locator('button:has-text("Refresh"), button:has-text("به‌روزرسانی")');
  if (await refreshBtn.isVisible()) {
    await refreshBtn.click();
    await page.waitForTimeout(300);
  }

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    exportBtn.click(),
  ]);
  const dlPath = await download.path();
  assert.ok(dlPath, 'Diagnostics download path must exist');
  const raw = fs.readFileSync(dlPath, 'utf8');
  return JSON.parse(raw) as ExportedDiagnosticsReport;
}

test('Real browser WebRTC classroom hides diagnostics from ordinary users across viewports while preserving SDP/media and Super Admin diagnostic export', { timeout: 60_000 }, async (t) => {
  if (!fs.existsSync(playwrightCorePath) || !fs.existsSync(chromiumBinaryPath)) {
    t.skip('Playwright / Chromium headless shell not available in environment');
    return;
  }

  const { chromium } = require(playwrightCorePath) as PlaywrightModule;

  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const password = 'StrongPassword123!';
  const email = `e2e_host_${unique}@example.com`;
  const username = `e2e_host_${unique}`;

  const regResp = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email,
      password,
      confirmPassword: password,
      displayName: 'E2E Host',
    }),
  });
  assert.equal(regResp.status, 201);
  const hostCookie = (regResp.headers.get('set-cookie') || '').split(';')[0];

  const orgResp = await fetch(`${BASE_URL}/api/orgs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
    body: JSON.stringify({ name: `E2E WebRTC ${unique}`, workspaceType: 'institute' }),
  });
  assert.equal(orgResp.status, 201);
  const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

  const sessResp = await fetch(`${BASE_URL}/api/orgs/${orgId}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
    body: JSON.stringify({
      title: 'Real Browser WebRTC Test',
      template: 'class',
      joinPolicy: 'open_link',
      guestEnabled: true,
    }),
  });
  assert.equal(sessResp.status, 201);
  const sessionId = ((await sessResp.json()) as { session: { id: string } }).session.id;

  // Bootstrap a Super Admin if available so we also verify Super Admin diagnostic export end-to-end
  let saUsername = process.env['TEST_SUPER_ADMIN_USERNAME'] || '';
  let saPassword = process.env['TEST_SUPER_ADMIN_PASSWORD'] || '';
  if (!saUsername || !saPassword) {
    const statusResp = await fetch(`${BASE_URL}/api/auth/bootstrap-status`);
    if (statusResp.ok) {
      const statusData = (await statusResp.json()) as { needsBootstrap: boolean };
      if (statusData.needsBootstrap) {
        saUsername = `e2e_sa_${unique}`;
        saPassword = `SuperAdminPass!${unique}`;
        const bootResp = await fetch(`${BASE_URL}/api/auth/bootstrap-super-admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: saUsername,
            password: saPassword,
            confirmPassword: saPassword,
            displayName: 'E2E Super Admin',
            email: `sa_${unique}@example.com`,
          }),
        });
        assert.equal(bootResp.status, 201);
      }
    }
  }

  const browser = await chromium.launch({
    executablePath: chromiumBinaryPath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const ctxHost = await browser.newContext({ acceptDownloads: true });
  const ctxStudent = await browser.newContext({ acceptDownloads: true });
  const ctxAdmin = saUsername ? await browser.newContext({ acceptDownloads: true }) : null;
  const pageHost = await ctxHost.newPage();
  const pageStudent = await ctxStudent.newPage();
  const pageAdmin = ctxAdmin ? await ctxAdmin.newPage() : null;

  const consoleErrors: string[] = [];
  const wsSignals: string[] = [];
  const attachWsTrace = (label: string, p: PlaywrightPage) => {
    p.on('websocket', (ws) => {
      ws.on('framesent', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.payload)) as { event?: string; payload?: Record<string, unknown> };
          if (parsed.event === 'webrtc:signal') {
            const sig = parsed.payload?.['signal'] as { type?: string; description?: { type?: string }; candidate?: { candidate?: string } | null; endOfCandidates?: boolean } | undefined;
            wsSignals.push(`${label} SEND ${sig?.type}${sig?.description?.type ? `:${sig.description.type}` : ''}${sig?.candidate ? ` cand=${sig.candidate.candidate}` : sig?.endOfCandidates ? ' endOfCandidates' : ''}`);
          }
        } catch { /* ignore */ }
      });
      ws.on('framereceived', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.payload)) as { event?: string; payload?: Record<string, unknown> };
          if (parsed.event === 'webrtc:signal' || parsed.event === 'webrtc:signal_rejected') {
            const sig = parsed.payload?.['signal'] as { type?: string; description?: { type?: string }; candidate?: { candidate?: string } | null; endOfCandidates?: boolean } | undefined;
            wsSignals.push(`${label} RECV ${parsed.event} ${sig?.type ?? parsed.payload?.['reason']}${sig?.description?.type ? `:${sig.description.type}` : ''}${sig?.candidate ? ` cand=${sig.candidate.candidate}` : sig?.endOfCandidates ? ' endOfCandidates' : ''}`);
          }
        } catch { /* ignore */ }
      });
    });
  };
  attachWsTrace('host', pageHost);
  attachWsTrace('student', pageStudent);
  pageHost.on('pageerror', (e) => consoleErrors.push(`host: ${e.message}`));
  pageStudent.on('pageerror', (e) => consoleErrors.push(`student: ${e.message}`));
  if (pageAdmin) {
    pageAdmin.on('pageerror', (e) => consoleErrors.push(`admin: ${e.message}`));
  }

  try {
    // 1. Authenticate ordinary Host and join room alongside Guest Student
    await pageHost.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await pageHost.evaluate(
      async ({ emailArg, passwordArg }: { emailArg: string; passwordArg: string }) => {
        await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: emailArg, password: passwordArg }),
        });
      },
      { emailArg: email, passwordArg: password },
    );

    await pageHost.goto(`${BASE_URL}/room/${sessionId}`, { waitUntil: 'networkidle' });
    await pageStudent.goto(`${BASE_URL}/room/${sessionId}`, { waitUntil: 'networkidle' });

    const hostNameInput = pageHost.locator('form input[required]').first();
    await hostNameInput.waitFor({ state: 'visible', timeout: 10_000 });
    if (!(await hostNameInput.inputValue()).trim()) {
      await hostNameInput.fill('E2E Host');
    }

    const studentNameInput = pageStudent.locator('form input[required]').first();
    await studentNameInput.waitFor({ state: 'visible', timeout: 10_000 });
    await studentNameInput.fill('Student Browser');

    await pageHost.locator('form button[type="submit"]').click();
    await pageStudent.locator('form button[type="submit"]').click();

    // Wait until both ordinary users enter the active classroom footer controls
    await pageHost.locator('button[aria-label="Turn off camera"]').first().waitFor({ timeout: 15_000 });
    await pageStudent.locator('button[aria-label="Turn off camera"]').first().waitFor({ timeout: 15_000 });

    // Wait for initial SDP exchange to complete
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((r) => setTimeout(r, 400));
      const sdpSignals = wsSignals.filter((line) => line.includes('sdp:'));
      if (sdpSignals.length >= 4) break;
    }

    const sdpSignals = wsSignals.filter((line) => line.includes('sdp:'));
    assert.equal(sdpSignals.length, 4, `Expected exactly 4 SDP signaling hops (offer send/recv + answer send/recv), got: ${sdpSignals.join(', ')}`);

    // 2. Assert NO WebRTC Diagnostics panel, buttons, or warnings are visible to Host or Student on desktop, tablet, and mobile
    for (const vp of [
      { name: 'desktop', width: 1280, height: 800 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await pageHost.setViewportSize({ width: vp.width, height: vp.height });
      await pageStudent.setViewportSize({ width: vp.width, height: vp.height });
      await pageHost.waitForTimeout(150);
      await assertNoDiagnosticsVisible(pageHost, `Host (${vp.name})`);
      await assertNoDiagnosticsVisible(pageStudent, `Student (${vp.name})`);
    }
    await pageHost.setViewportSize({ width: 1280, height: 800 });
    await pageStudent.setViewportSize({ width: 1280, height: 800 });

    // Verify non-diagnostic Audio & Video Settings modal opens cleanly without diagnostics
    const settingsBtn = pageStudent.locator('button[aria-label="تنظیمات صدا و تصویر"], button[aria-label="Audio & Video Settings"]').first();
    await settingsBtn.waitFor({ state: 'visible', timeout: 5000 });
    await settingsBtn.click();
    await pageStudent.locator('select[aria-label="In-room Microphone"]').waitFor({ state: 'visible', timeout: 5000 });
    await assertNoDiagnosticsVisible(pageStudent, 'Student (Device Settings modal)');
    await pageStudent.keyboard.press('Escape');

    // 3. Verify authorized Super Admin retains full Diagnostics panel & JSON export
    if (pageAdmin) {
      await pageAdmin.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await pageAdmin.evaluate(
        async ({ u, p }: { u: string; p: string }) => {
          await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: u, password: p }),
          });
        },
        { u: saUsername, p: saPassword },
      );

      await pageAdmin.goto(`${BASE_URL}/room/${sessionId}`, { waitUntil: 'networkidle' });
      const adminNameInput = pageAdmin.locator('form input[required]').first();
      await adminNameInput.waitFor({ state: 'visible', timeout: 10_000 });
      if (!(await adminNameInput.inputValue()).trim()) {
        await adminNameInput.fill('E2E Super Admin');
      }
      await pageAdmin.locator('form button[type="submit"]').click();

      await pageAdmin.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').waitFor({ timeout: 15_000 });

      let adminReport: ExportedDiagnosticsReport | null = null;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await new Promise((r) => setTimeout(r, 700));
        adminReport = await exportDiagnosticsFromPage(pageAdmin);
        if (
          adminReport.peers.length >= 2 &&
          adminReport.peers.every((p) => p.signalingState === 'stable' && p.audioSender.currentDirection === 'sendrecv')
        ) {
          break;
        }
      }

      assert.ok(adminReport, 'Super Admin diagnostic report must exist');
      assert.equal(adminReport.websocket.status, 'connected');
      assert.ok((adminReport.networkSummary?.peerCount ?? 0) >= 2, 'Super Admin report must see connected classroom peers');
      assert.ok(adminReport.peers.length >= 2, 'Super Admin export must include real peers array');
      assert.equal(adminReport.turnConfiguration?.hasTurn, false);
      assert.equal(adminReport.turnConfiguration?.reliableConnectivitySupported, false);
      assert.ok(
        adminReport.turnConfiguration?.warnings.includes(
          'TURN relay is not configured. Some networks may not establish media connections.',
        ),
      );

      for (const peer of adminReport.peers) {
        assert.ok(peer.participantId.startsWith('peer_'));
        assert.equal(peer.signalingState, 'stable');
        assert.equal(peer.localDescription.present, true);
        assert.equal(peer.remoteDescription.present, true);
        assert.equal(peer.audioSender.transceiverMid, '0');
        assert.equal(peer.videoSender.transceiverMid, '1');
        assert.equal(peer.audioSender.currentDirection, 'sendrecv');
        assert.equal(peer.videoSender.currentDirection, 'sendrecv');
        assert.equal(peer.audioSender.trackState, 'live');
      }

      // Verify camera-off on Host preserves audio sender in Super Admin diagnostic export
      await pageHost.locator('button[aria-label="Turn off camera"]').first().click();
      await new Promise((r) => setTimeout(r, 1200));
      const afterCamOffAdminReport = await exportDiagnosticsFromPage(pageAdmin);
      assert.ok(afterCamOffAdminReport.peers.length >= 2);
      for (const peer of afterCamOffAdminReport.peers) {
        assert.equal(peer.audioSender.trackState, 'live', 'Audio sender must stay live');
      }
    } else {
      // Still verify camera-off works cleanly for ordinary host
      await pageHost.locator('button[aria-label="Turn off camera"]').first().click();
      await pageHost.locator('button[aria-label="Turn on camera"]').first().waitFor({ state: 'visible', timeout: 5000 });
    }

    assert.equal(consoleErrors.length, 0, `Unexpected browser page errors: ${consoleErrors.join('; ')}`);
  } finally {
    await ctxHost.close();
    await ctxStudent.close();
    if (ctxAdmin) await ctxAdmin.close();
    await browser.close();
  }
});
