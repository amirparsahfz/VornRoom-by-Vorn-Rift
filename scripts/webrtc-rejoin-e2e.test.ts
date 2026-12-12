import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import express from 'express';
import { assertDatabaseReady, db } from '../src/db/index.ts';
import { users } from '../src/db/schema.ts';
import { registerRoutes } from '../src/server/routes.ts';
import { attachWebSocketGateway, closeAllRoomSockets } from '../src/server/ws.ts';
import { startTestTurnTcpServer } from './turnTestRelay.ts';

const require = createRequire(import.meta.url);
const playwrightCorePath = '/usr/local/share/bun-global/node_modules/playwright-core';
const chromiumBinaryPath =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

interface BrowserPeerProbeSnapshot {
  totalCreatedPcs: number;
  activePcCount: number;
  closedPcCount: number;
  activePeers: Array<{
    connectionState: string;
    iceConnectionState: string;
    signalingState: string;
    inboundAudioPackets: number;
    inboundVideoPackets: number;
    inboundVideoFramesDecoded: number;
    outboundAudioPackets: number;
    outboundVideoPackets: number;
    outboundVideoFramesSent: number;
  }>;
  audioElementCount: number;
  liveRemoteAudioTrackCount: number;
  playingAudioCount: number;
  remoteVideoTiles: Array<{
    width: number;
    height: number;
    totalFrames: number;
    liveTrackCount: number;
  }>;
  wsCount: number;
  openWsCount: number;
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

interface PlaywrightPage {
  locator(selector: string): PlaywrightLocator;
  waitForTimeout(ms: number): Promise<void>;
  waitForEvent(event: 'download', opts?: { timeout?: number }): Promise<{ path(): Promise<string | null> }>;
  goto(url: string, opts?: { waitUntil?: string }): Promise<unknown>;
  reload(opts?: { waitUntil?: string }): Promise<unknown>;
  evaluate<T, A = undefined>(fn: (arg: A) => T | Promise<T>, arg?: A): Promise<T>;
  on(event: 'pageerror', cb: (err: Error) => void): void;
}

interface PlaywrightBrowserContext {
  addInitScript(script: string | (() => void)): Promise<void>;
  newPage(): Promise<PlaywrightPage>;
  close(): Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    launch(opts: { executablePath: string; headless: boolean; args: string[] }): Promise<{
      newContext(opts: { acceptDownloads: boolean }): Promise<PlaywrightBrowserContext>;
      close(): Promise<void>;
    }>;
  };
}

async function withBuiltAppTestServer(
  envOverrides: Record<string, string>,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const turnRelay = await startTestTurnTcpServer('vorn_e2e', 'vorn_e2e_secret');
  const prevEnv = { ...process.env };
  Object.assign(process.env, {
    NODE_ENV: 'development',
    TURN_URLS: turnRelay.url,
    TURN_USERNAME: 'vorn_e2e',
    TURN_CREDENTIAL: 'vorn_e2e_secret',
    ...envOverrides,
  });
  delete process.env['ICE_SERVERS_JSON'];
  delete process.env['TURN_SECRET'];
  await assertDatabaseReady();

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  const server = http.createServer(app);
  attachWebSocketGateway(server);
  registerRoutes(app);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found' }));

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  if (fs.existsSync(distIndexPath)) {
    const indexHtml = fs.readFileSync(distIndexPath, 'utf8');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.type('text/html').send(indexHtml);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await turnRelay.close();
    process.env = prevEnv;
  }
}

async function installRtcProbe(ctx: PlaywrightBrowserContext): Promise<void> {
  await ctx.addInitScript(`(() => {
    const pcs = [];
    const sockets = [];
    window.__vornRtcPcs = pcs;
    window.__vornWsSockets = sockets;

    const NativeRtc = window.RTCPeerConnection;
    class WrappedRtc extends NativeRtc {
      constructor(configuration) {
        super(configuration);
        pcs.push(this);
      }
    }
    window.RTCPeerConnection = WrappedRtc;

    const NativeWs = window.WebSocket;
    class WrappedWs extends NativeWs {
      constructor(url, protocols) {
        if (protocols !== undefined) {
          super(url, protocols);
        } else {
          super(url);
        }
        if (String(url).indexOf('/ws?token=') !== -1) {
          sockets.push(this);
        }
      }
    }
    window.WebSocket = WrappedWs;

    window.__vornCloseOpenWs = () => {
      let closed = 0;
      for (const ws of sockets) {
        if (ws.readyState === NativeWs.OPEN || ws.readyState === NativeWs.CONNECTING) {
          ws.close(3001, 'test_simulated_network_drop');
          closed += 1;
        }
      }
      return closed;
    };

    const origFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      try {
        const hdrs = new Headers(init && init.headers);
        const tok = hdrs.get('x-room-token');
        if (tok) {
          window.__vornLastRoomToken = tok;
        }
      } catch {}
      return origFetch(input, init);
    };

    window.__vornCollectStats = async () => {
      const activePcs = pcs.filter((pc) => pc.connectionState !== 'closed' && pc.signalingState !== 'closed');
      const closedPcCount = pcs.length - activePcs.length;

      const activePeers = await Promise.all(
        activePcs.map(async (pc) => {
          let inboundAudioPackets = 0;
          let inboundVideoPackets = 0;
          let inboundVideoFramesDecoded = 0;
          let outboundAudioPackets = 0;
          let outboundVideoPackets = 0;
          let outboundVideoFramesSent = 0;
          try {
            const report = await pc.getStats();
            report.forEach((s) => {
              if (s.type === 'inbound-rtp' && s.kind === 'audio') {
                inboundAudioPackets += Number(s.packetsReceived || 0);
              } else if (s.type === 'inbound-rtp' && s.kind === 'video') {
                inboundVideoPackets += Number(s.packetsReceived || 0);
                inboundVideoFramesDecoded += Number(s.framesDecoded || 0);
              } else if (s.type === 'outbound-rtp' && s.kind === 'audio') {
                outboundAudioPackets += Number(s.packetsSent || 0);
              } else if (s.type === 'outbound-rtp' && s.kind === 'video') {
                outboundVideoPackets += Number(s.packetsSent || 0);
                outboundVideoFramesSent += Number(s.framesSent || 0);
              }
            });
          } catch {}
          return {
            connectionState: pc.connectionState,
            iceConnectionState: pc.iceConnectionState,
            signalingState: pc.signalingState,
            inboundAudioPackets,
            inboundVideoPackets,
            inboundVideoFramesDecoded,
            outboundAudioPackets,
            outboundVideoPackets,
            outboundVideoFramesSent,
          };
        }),
      );

      const audios = Array.from(document.querySelectorAll('audio[data-remote-audio]'));
      let liveRemoteAudioTrackCount = 0;
      let playingAudioCount = 0;
      for (const a of audios) {
        const stream = a.srcObject;
        if (stream) {
          liveRemoteAudioTrackCount += stream.getAudioTracks().filter((t) => t.readyState === 'live').length;
        }
        if (!a.paused) playingAudioCount += 1;
      }

      const remoteVideoTiles = [];
      for (const v of Array.from(document.querySelectorAll('video[data-remote-video]'))) {
        const stream = v.srcObject;
        if (!stream) continue;
        const liveTrackCount = stream.getVideoTracks().filter((t) => t.readyState === 'live').length;
        const q = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
        remoteVideoTiles.push({
          width: v.videoWidth || 0,
          height: v.videoHeight || 0,
          totalFrames: q ? q.totalVideoFrames : 0,
          liveTrackCount,
        });
      }

      return {
        totalCreatedPcs: pcs.length,
        activePcCount: activePcs.length,
        closedPcCount,
        activePeers,
        audioElementCount: audios.length,
        liveRemoteAudioTrackCount,
        playingAudioCount,
        remoteVideoTiles,
        wsCount: sockets.length,
        openWsCount: sockets.filter((s) => s.readyState === NativeWs.OPEN).length,
      };
    };
  })();`);
}

async function getBrowserProbe(page: PlaywrightPage): Promise<BrowserPeerProbeSnapshot> {
  return page.evaluate(async () => {
    const fn = (window as unknown as { __vornCollectStats: () => Promise<BrowserPeerProbeSnapshot> }).__vornCollectStats;
    return fn();
  });
}

async function waitForBidirectionalMedia(
  page: PlaywrightPage,
  expectedPeers: number,
  label: string,
  timeoutMs = 20_000,
): Promise<BrowserPeerProbeSnapshot> {
  const deadline = Date.now() + timeoutMs;
  let last: BrowserPeerProbeSnapshot | null = null;
  while (Date.now() < deadline) {
    last = await getBrowserProbe(page);
    const allPeersHealthy =
      last.activePcCount === expectedPeers &&
      last.activePeers.length === expectedPeers &&
      last.activePeers.every(
        (p) =>
          p.connectionState === 'connected' &&
          (p.iceConnectionState === 'connected' || p.iceConnectionState === 'completed') &&
          p.inboundAudioPackets > 0 &&
          p.inboundVideoPackets > 0 &&
          p.inboundVideoFramesDecoded > 0 &&
          p.outboundAudioPackets > 0 &&
          p.outboundVideoPackets > 0,
      );
    const domAudioHealthy =
      last.audioElementCount === expectedPeers &&
      last.liveRemoteAudioTrackCount >= expectedPeers;
    const domVideoHealthy =
      last.remoteVideoTiles.length === expectedPeers &&
      last.remoteVideoTiles.every((v) => v.width > 0 && v.height > 0 && v.totalFrames > 0);

    if (allPeersHealthy && domAudioHealthy && domVideoHealthy) {
      return last;
    }
    await page.waitForTimeout(350);
  }
  throw new Error(
    `Timed out waiting for bidirectional media (${label}, expectedPeers=${expectedPeers}). Last snapshot: ${JSON.stringify(last)}`,
  );
}

async function waitForActivePeerCount(
  page: PlaywrightPage,
  expectedCount: number,
  label: string,
  timeoutMs = 12_000,
): Promise<BrowserPeerProbeSnapshot> {
  const deadline = Date.now() + timeoutMs;
  let last: BrowserPeerProbeSnapshot | null = null;
  while (Date.now() < deadline) {
    last = await getBrowserProbe(page);
    if (last.activePcCount === expectedCount && last.audioElementCount === expectedCount) {
      return last;
    }
    await page.waitForTimeout(200);
  }
  throw new Error(
    `Timed out waiting for activePcCount=${expectedCount} (${label}). Last snapshot: ${JSON.stringify(last)}`,
  );
}

async function loginOnPage(page: PlaywrightPage, baseUrl: string, identifier: string, password: string): Promise<void> {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const ok = await page.evaluate(
    async ({ idArg, pwArg }: { idArg: string; pwArg: string }) => {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: idArg, password: pwArg }),
      });
      return r.ok;
    },
    { idArg: identifier, pwArg: password },
  );
  assert.equal(ok, true, `Browser login failed for ${identifier}`);
}

async function joinRoomUi(page: PlaywrightPage, roomUrl: string, displayName?: string): Promise<void> {
  await page.goto(roomUrl, { waitUntil: 'networkidle' });
  const nameInput = page.locator('form input[required]').first();
  await nameInput.waitFor({ state: 'visible', timeout: 12_000 });
  if (displayName && !(await nameInput.inputValue()).trim()) {
    await nameInput.fill(displayName);
  } else if (displayName) {
    await nameInput.fill(displayName);
  }
  await page.locator('form button[type="submit"]').click();
  await page.locator('button[aria-label="Leave"], button[aria-label="خروج از اتاق"]').first().waitFor({
    state: 'visible',
    timeout: 15_000,
  });
}

async function clickLeaveRoomUi(page: PlaywrightPage): Promise<void> {
  const leaveBtn = page.locator('button[aria-label="Leave"], button[aria-label="خروج از اتاق"]').first();
  await leaveBtn.waitFor({ state: 'visible', timeout: 10_000 });
  await leaveBtn.click();
  await page.waitForTimeout(350);
}

async function registerUserApi(
  baseUrl: string,
  prefix: string,
  displayName: string,
): Promise<{ cookie: string; username: string; email: string; password: string; userId: number }> {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const username = `${prefix}_${unique}`;
  const email = `${username}@example.com`;
  const password = 'StrongPassword123!';
  const r = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password, confirmPassword: password, displayName }),
  });
  assert.equal(r.status, 201, `Register failed for ${username}`);
  const body = (await r.json()) as { user: { id: number } };
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { cookie, username, email, password, userId: Number(body.user.id) };
}

test(
  'Playwright Chromium E2E: initial join, explicit leave/rejoin, refresh, <grace reconnect, >grace expiry, 5x leak-free rejoin cycles & Super Admin lifecycle export',
  { timeout: 150_000 },
  async (t) => {
    if (!fs.existsSync(playwrightCorePath) || !fs.existsSync(chromiumBinaryPath)) {
      t.skip('Playwright / Chromium headless shell not available in environment');
      return;
    }

    const { chromium } = require(playwrightCorePath) as PlaywrightModule;

    await withBuiltAppTestServer({ VORN_DISCONNECT_GRACE_MS: '2000' }, async (baseUrl) => {
      const host = await registerUserApi(baseUrl, 'e2e_rejoin_host', 'Rejoin Host');
      const student = await registerUserApi(baseUrl, 'e2e_rejoin_stu', 'Rejoin Student');
      const superAdmin = await registerUserApi(baseUrl, 'e2e_rejoin_sa', 'Rejoin SuperAdmin');
      await db
        .update(users)
        .set({ platformRole: 'super_admin', isSuperAdmin: true })
        .where(eq(users.id, superAdmin.userId));

      const orgResp = await fetch(`${baseUrl}/api/orgs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
        body: JSON.stringify({ name: `Rejoin E2E ${Date.now()}`, workspaceType: 'institute' }),
      });
      assert.equal(orgResp.status, 201);
      const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

      const sessResp = await fetch(`${baseUrl}/api/orgs/${orgId}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
        body: JSON.stringify({
          title: 'WebRTC Rejoin Verification Room',
          template: 'class',
          joinPolicy: 'open_link',
          guestEnabled: true,
        }),
      });
      assert.equal(sessResp.status, 201);
      const sessionId = ((await sessResp.json()) as { session: { id: string } }).session.id;
      const roomUrl = `${baseUrl}/room/${sessionId}`;

      const browser = await chromium.launch({
        executablePath: chromiumBinaryPath,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          '--autoplay-policy=no-user-gesture-required',
          '--allow-loopback-in-peer-connection',
          '--disable-features=WebRtcHideLocalIpsWithMdns',
        ],
      });

      const ctxHost = await browser.newContext({ acceptDownloads: true });
      const ctxStu = await browser.newContext({ acceptDownloads: true });
      await installRtcProbe(ctxHost);
      await installRtcProbe(ctxStu);

      const pageHost = await ctxHost.newPage();
      const pageStu = await ctxStu.newPage();
      const pageErrors: string[] = [];
      pageHost.on('pageerror', (e) => pageErrors.push(`host: ${e.message}`));
      pageStu.on('pageerror', (e) => pageErrors.push(`student: ${e.message}`));

      const runWithDiag = async (label: string, fn: () => Promise<void>) => {
        try {
          await fn();
        } catch (err) {
          const [hSnap, sSnap, hToken, sToken] = await Promise.all([
            getBrowserProbe(pageHost).catch(() => null),
            getBrowserProbe(pageStu).catch(() => null),
            pageHost.evaluate(() => (window as unknown as { __vornLastRoomToken?: string }).__vornLastRoomToken || '').catch(() => ''),
            pageStu.evaluate(() => (window as unknown as { __vornLastRoomToken?: string }).__vornLastRoomToken || '').catch(() => ''),
          ]);
          throw new Error(
            `${err instanceof Error ? err.message : String(err)} [phase=${label}] | hostProbe=${JSON.stringify(hSnap)} | stuProbe=${JSON.stringify(sSnap)} | hTok=${Boolean(hToken)} sTok=${Boolean(sToken)}`,
          );
        }
      };

      try {
        await loginOnPage(pageHost, baseUrl, host.email, host.password);
        await loginOnPage(pageStu, baseUrl, student.email, student.password);

        // Scenario A: Initial Join A <-> B
        await joinRoomUi(pageHost, roomUrl, 'Rejoin Host');
        await joinRoomUi(pageStu, roomUrl, 'Rejoin Student');
        await runWithDiag('Scenario A', async () => {
          await waitForBidirectionalMedia(pageHost, 1, 'Scenario A (Host)');
          await waitForBidirectionalMedia(pageStu, 1, 'Scenario A (Student)');
        });

        // Diagnostics remain hidden from ordinary users
        assert.equal(
          await pageHost.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').count(),
          0,
        );
        assert.equal(
          await pageStu.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').count(),
          0,
        );

        // Scenario B: Explicit Leave & Rejoin
        await clickLeaveRoomUi(pageStu);
        await waitForActivePeerCount(pageHost, 0, 'Scenario B after Student leave');
        await joinRoomUi(pageStu, roomUrl, 'Rejoin Student');
        await runWithDiag('Scenario B', async () => {
          await waitForBidirectionalMedia(pageHost, 1, 'Scenario B after Rejoin (Host)');
          await waitForBidirectionalMedia(pageStu, 1, 'Scenario B after Rejoin (Student)');
        });

        // Scenario C: Browser Page Refresh & Rejoin
        await pageStu.reload({ waitUntil: 'networkidle' });
        await waitForActivePeerCount(pageHost, 0, 'Scenario C during Student reload');
        await joinRoomUi(pageStu, roomUrl, 'Rejoin Student');
        await runWithDiag('Scenario C', async () => {
          await waitForBidirectionalMedia(pageHost, 1, 'Scenario C after Refresh (Host)');
          await waitForBidirectionalMedia(pageStu, 1, 'Scenario C after Refresh (Student)');
        });

        // Scenario D: Unexpected transient WS disconnect within grace period (< 2000ms) -> auto-reconnect
        const closedWsCount = await pageStu.evaluate(() => {
          const fn = (window as unknown as { __vornCloseOpenWs: () => number }).__vornCloseOpenWs;
          return fn();
        });
        assert.equal(closedWsCount, 1, 'Expected 1 open room WS socket on Student before simulated drop');
        await runWithDiag('Scenario D', async () => {
          await waitForBidirectionalMedia(pageHost, 1, 'Scenario D after <grace reconnect (Host)', 20_000);
          await waitForBidirectionalMedia(pageStu, 1, 'Scenario D after <grace reconnect (Student)', 20_000);
        });

        // Scenario E: Unexpected disconnect past grace period (> 2000ms) -> clean rejoin
        await pageStu.goto('about:blank', { waitUntil: 'domcontentloaded' });
        await new Promise((r) => setTimeout(r, 2500));
        await waitForActivePeerCount(pageHost, 0, 'Scenario E after grace expiry');
        await joinRoomUi(pageStu, roomUrl, 'Rejoin Student');
        await runWithDiag('Scenario E', async () => {
          await waitForBidirectionalMedia(pageHost, 1, 'Scenario E after >grace rejoin (Host)');
          await waitForBidirectionalMedia(pageStu, 1, 'Scenario E after >grace rejoin (Student)');
        });

        // Scenario F: 5 consecutive Leave & Rejoin cycles + zero leak assertions
        for (let cycle = 1; cycle <= 5; cycle += 1) {
          await clickLeaveRoomUi(pageStu);
          await waitForActivePeerCount(pageHost, 0, `Scenario F cycle ${cycle} leave`);
          await joinRoomUi(pageStu, roomUrl, 'Rejoin Student');
          let hostProbe!: BrowserPeerProbeSnapshot;
          await runWithDiag(`Scenario F cycle ${cycle}`, async () => {
            hostProbe = await waitForBidirectionalMedia(pageHost, 1, `Scenario F cycle ${cycle} rejoin (Host)`);
            await waitForBidirectionalMedia(pageStu, 1, `Scenario F cycle ${cycle} rejoin (Student)`);
          });

          assert.equal(hostProbe.activePcCount, 1, `Cycle ${cycle}: Host must keep exactly 1 active PeerConnection`);
          assert.equal(
            hostProbe.totalCreatedPcs - hostProbe.closedPcCount,
            1,
            `Cycle ${cycle}: Zero leaked PeerConnections allowed on Host`,
          );
          assert.equal(hostProbe.audioElementCount, 1, `Cycle ${cycle}: Zero leaked <audio> elements allowed`);
        }

        // Super Admin joins & exports diagnostic JSON containing rejoin lifecycle telemetry
        const ctxAdmin = await browser.newContext({ acceptDownloads: true });
        await installRtcProbe(ctxAdmin);
        const pageAdmin = await ctxAdmin.newPage();
        pageAdmin.on('pageerror', (e) => pageErrors.push(`admin: ${e.message}`));
        try {
          await loginOnPage(pageAdmin, baseUrl, superAdmin.email, superAdmin.password);
          await joinRoomUi(pageAdmin, roomUrl, 'Rejoin SuperAdmin');
          await waitForBidirectionalMedia(pageAdmin, 2, 'Super Admin initial join');

          const diagBtn = pageAdmin.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').first();
          await diagBtn.waitFor({ state: 'visible', timeout: 8000 });
          await diagBtn.click();
          const exportBtn = pageAdmin.locator('button:has-text("Export Diagnostics JSON"), button:has-text("خروجی JSON امن")');
          await exportBtn.waitFor({ state: 'visible', timeout: 5000 });
          const [download] = await Promise.all([
            pageAdmin.waitForEvent('download', { timeout: 8000 }),
            exportBtn.click(),
          ]);
          const dlPath = await download.path();
          assert.ok(dlPath, 'Super Admin diagnostics JSON path must exist');
          const report = JSON.parse(fs.readFileSync(dlPath, 'utf8')) as {
            networkSummary?: {
              localRoomSessionId?: string | null;
              activePeerConnectionCount?: number;
              totalCreatedPeerConnections?: number;
              totalClosedPeerConnections?: number;
            } | null;
            lifecycleEvents?: Array<{ type: string; roomSessionId?: string }>;
            peers?: Array<{ remoteRoomSessionId?: string | null; remotePcGen?: number }>;
          };

          assert.ok(report.networkSummary?.localRoomSessionId, 'Super Admin export must include localRoomSessionId');
          assert.equal(report.networkSummary?.activePeerConnectionCount, 2);
          assert.ok((report.networkSummary?.totalCreatedPeerConnections ?? 0) >= 2);
          const eventTypes = new Set((report.lifecycleEvents ?? []).map((e) => e.type));
          assert.ok(eventTypes.has('participant_join_requested'));
          assert.ok(eventTypes.has('participant_join_confirmed'));
          assert.ok(eventTypes.has('peer_session_created'));
          assert.ok(eventTypes.has('peer_connection_created'));
          assert.ok(eventTypes.has('sdp_negotiation_completed'));
          assert.ok(eventTypes.has('ice_connected'));
          assert.ok(eventTypes.has('remote_media_received'));
        } finally {
          await ctxAdmin.close();
        }

        assert.equal(pageErrors.length, 0, `Unexpected browser page errors: ${pageErrors.join('; ')}`);
      } finally {
        await ctxHost.close();
        await ctxStu.close();
        await browser.close();
        closeAllRoomSockets(sessionId);
      }
    });
  },
);

test(
  'Playwright Chromium E2E: 4-participant mixed leave/rejoin mesh recovery and breakout isolation across rejoins',
  { timeout: 150_000 },
  async (t) => {
    if (!fs.existsSync(playwrightCorePath) || !fs.existsSync(chromiumBinaryPath)) {
      t.skip('Playwright / Chromium headless shell not available in environment');
      return;
    }

    const { chromium } = require(playwrightCorePath) as PlaywrightModule;

    await withBuiltAppTestServer({}, async (baseUrl) => {
      const host = await registerUserApi(baseUrl, 'mesh_host', 'Mesh Host');
      const s1 = await registerUserApi(baseUrl, 'mesh_s1', 'Mesh S1');
      const s2 = await registerUserApi(baseUrl, 'mesh_s2', 'Mesh S2');
      const s3 = await registerUserApi(baseUrl, 'mesh_s3', 'Mesh S3');

      const orgResp = await fetch(`${baseUrl}/api/orgs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
        body: JSON.stringify({ name: `Mesh Lab ${Date.now()}`, workspaceType: 'institute' }),
      });
      assert.equal(orgResp.status, 201);
      const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

      // Upgrade plan via sandbox checkout so breakout rooms are allowed
      const plansResp = await fetch(`${baseUrl}/api/public/plans`);
      const plansData = (await plansResp.json()) as { plans: Array<{ id: number; breakoutAllowed: boolean }> };
      const breakoutPlan = plansData.plans.find((p) => p.breakoutAllowed) ?? plansData.plans[0];
      assert.ok(breakoutPlan?.breakoutAllowed);

      const checkoutResp = await fetch(`${baseUrl}/api/orgs/${orgId}/billing/checkout-sandbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
        body: JSON.stringify({ planId: breakoutPlan.id, billingPeriod: 'monthly' }),
      });
      assert.equal(checkoutResp.status, 201);
      const refCode = ((await checkoutResp.json()) as { payment: { referenceCode: string } }).payment.referenceCode;
      const verifyResp = await fetch(`${baseUrl}/api/orgs/${orgId}/billing/verify-sandbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
        body: JSON.stringify({ referenceCode: refCode, outcome: 'verified' }),
      });
      assert.equal(verifyResp.status, 200);

      const sessResp = await fetch(`${baseUrl}/api/orgs/${orgId}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
        body: JSON.stringify({
          title: '4-Participant Mesh & Breakout Room',
          template: 'class',
          joinPolicy: 'open_link',
          guestEnabled: true,
        }),
      });
      assert.equal(sessResp.status, 201);
      const sessionId = ((await sessResp.json()) as { session: { id: string } }).session.id;
      const roomUrl = `${baseUrl}/room/${sessionId}`;

      const browser = await chromium.launch({
        executablePath: chromiumBinaryPath,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          '--autoplay-policy=no-user-gesture-required',
          '--allow-loopback-in-peer-connection',
          '--disable-features=WebRtcHideLocalIpsWithMdns',
        ],
      });

      const contexts = await Promise.all([
        browser.newContext({ acceptDownloads: false }),
        browser.newContext({ acceptDownloads: false }),
        browser.newContext({ acceptDownloads: false }),
        browser.newContext({ acceptDownloads: false }),
      ]);
      for (const c of contexts) await installRtcProbe(c);
      const [pageHost, pageS1, pageS2, pageS3] = await Promise.all(contexts.map((c) => c.newPage()));

      try {
        await Promise.all([
          loginOnPage(pageHost, baseUrl, host.email, host.password),
          loginOnPage(pageS1, baseUrl, s1.email, s1.password),
          loginOnPage(pageS2, baseUrl, s2.email, s2.password),
          loginOnPage(pageS3, baseUrl, s3.email, s3.password),
        ]);

        await Promise.all([
          joinRoomUi(pageHost, roomUrl, 'Mesh Host'),
          joinRoomUi(pageS1, roomUrl, 'Mesh S1'),
          joinRoomUi(pageS2, roomUrl, 'Mesh S2'),
          joinRoomUi(pageS3, roomUrl, 'Mesh S3'),
        ]);

        // All 4 establish full 3-peer mesh
        await Promise.all([
          waitForBidirectionalMedia(pageHost, 3, 'Initial 4-mesh Host', 25_000),
          waitForBidirectionalMedia(pageS1, 3, 'Initial 4-mesh S1', 25_000),
          waitForBidirectionalMedia(pageS2, 3, 'Initial 4-mesh S2', 25_000),
          waitForBidirectionalMedia(pageS3, 3, 'Initial 4-mesh S3', 25_000),
        ]);

        // Mixed leave/rejoin: S2 explicitly leaves while S1 refreshes concurrently
        await Promise.all([clickLeaveRoomUi(pageS2), pageS1.reload({ waitUntil: 'networkidle' })]);
        await Promise.all([waitForActivePeerCount(pageHost, 1, 'Host with S1/S2 temporarily out'), waitForActivePeerCount(pageS3, 1, 'S3 with S1/S2 out')]);

        await Promise.all([joinRoomUi(pageS2, roomUrl, 'Mesh S2'), joinRoomUi(pageS1, roomUrl, 'Mesh S1')]);
        await Promise.all([
          waitForBidirectionalMedia(pageHost, 3, 'Recovered 4-mesh Host', 25_000),
          waitForBidirectionalMedia(pageS1, 3, 'Recovered 4-mesh S1', 25_000),
          waitForBidirectionalMedia(pageS2, 3, 'Recovered 4-mesh S2', 25_000),
          waitForBidirectionalMedia(pageS3, 3, 'Recovered 4-mesh S3', 25_000),
        ]);

        // Breakout rooms: put S1 & S2 in Group 1, S3 in Group 2, leave Host in main room
        const hostRoomToken = await pageHost.evaluate(
          () => (window as unknown as { __vornLastRoomToken?: string }).__vornLastRoomToken || '',
        );
        assert.ok(hostRoomToken, 'Host roomToken must be captured by browser probe');

        const stateResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/state`, {
          headers: { 'x-room-token': hostRoomToken },
        });
        assert.equal(stateResp.status, 200);
        const stateBody = (await stateResp.json()) as {
          participants: Array<{ id: string; participantKey: string; userId?: string }>;
        };
        const pS1 = stateBody.participants.find((p) => p.participantKey === `u_${s1.userId}`);
        const pS2 = stateBody.participants.find((p) => p.participantKey === `u_${s2.userId}`);
        const pS3 = stateBody.participants.find((p) => p.participantKey === `u_${s3.userId}`);
        assert.ok(pS1 && pS2 && pS3, 'All 3 students must appear in room state');

        const boCreate = await fetch(`${baseUrl}/api/rooms/${sessionId}/breakouts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-room-token': hostRoomToken },
          body: JSON.stringify({ names: ['Group 1', 'Group 2'], autoAssign: false }),
        });
        assert.equal(boCreate.status, 201);
        const { breakouts } = (await boCreate.json()) as { breakouts: Array<{ id: string; name: string }> };
        assert.equal(breakouts.length, 2);

        for (const [pId, boId] of [
          [pS1.id, breakouts[0].id],
          [pS2.id, breakouts[0].id],
          [pS3.id, breakouts[1].id],
        ] as const) {
          const assignResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/breakouts/assign`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-room-token': hostRoomToken },
            body: JSON.stringify({ participantId: pId, breakoutRoomId: boId }),
          });
          assert.equal(assignResp.status, 200);
        }

        // Verify breakout isolation: S1 <-> S2 connected (1 peer each), while Host & S3 have 0 active peers
        await Promise.all([
          waitForBidirectionalMedia(pageS1, 1, 'Breakout Group 1 S1 <-> S2', 20_000),
          waitForBidirectionalMedia(pageS2, 1, 'Breakout Group 1 S2 <-> S1', 20_000),
          waitForActivePeerCount(pageHost, 0, 'Host isolated in main room during breakouts'),
          waitForActivePeerCount(pageS3, 0, 'S3 isolated in Group 2 during breakouts'),
        ]);

        // 1) S2 refreshes & rejoins while breakout Group 1 is active: S2 preserves breakoutRoomId, reconnects only with S1, and stays isolated from S3/Host
        await pageS2.reload({ waitUntil: 'networkidle' });
        await waitForActivePeerCount(pageS1, 0, 'S1 during S2 breakout reload');
        await joinRoomUi(pageS2, roomUrl, 'Mesh S2');
        await Promise.all([
          waitForBidirectionalMedia(pageS1, 1, 'Group 1 recovered S1 <-> S2 after reload', 20_000),
          waitForBidirectionalMedia(pageS2, 1, 'Group 1 recovered S2 <-> S1 after reload', 20_000),
          waitForActivePeerCount(pageHost, 0, 'Host still isolated after S2 breakout reload'),
          waitForActivePeerCount(pageS3, 0, 'S3 still isolated after S2 breakout reload'),
        ]);

        // 2) S2 explicitly leaves & rejoins while breakouts remain active: explicit leave clears breakoutRoomId so S2 rejoins Main Room (Host <-> S2), while S1 & S3 stay isolated
        await clickLeaveRoomUi(pageS2);
        await waitForActivePeerCount(pageS1, 0, 'S1 after S2 explicit leave from Group 1');
        await joinRoomUi(pageS2, roomUrl, 'Mesh S2');
        await Promise.all([
          waitForBidirectionalMedia(pageHost, 1, 'Main room Host <-> S2 after explicit breakout leave/rejoin', 20_000),
          waitForBidirectionalMedia(pageS2, 1, 'Main room S2 <-> Host after explicit breakout leave/rejoin', 20_000),
          waitForActivePeerCount(pageS1, 0, 'S1 still isolated in Group 1'),
          waitForActivePeerCount(pageS3, 0, 'S3 still isolated in Group 2'),
        ]);

        // Close breakouts -> all 4 return to main room and restore full 3-peer mesh!
        const closeBoResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/breakouts/close`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-room-token': hostRoomToken },
        });
        assert.equal(closeBoResp.status, 200);

        await Promise.all([
          waitForBidirectionalMedia(pageHost, 3, 'Post-breakout 4-mesh Host', 25_000),
          waitForBidirectionalMedia(pageS1, 3, 'Post-breakout 4-mesh S1', 25_000),
          waitForBidirectionalMedia(pageS2, 3, 'Post-breakout 4-mesh S2', 25_000),
          waitForBidirectionalMedia(pageS3, 3, 'Post-breakout 4-mesh S3', 25_000),
        ]);
      } finally {
        await Promise.all(contexts.map((c) => c.close()));
        await browser.close();
        closeAllRoomSockets(sessionId);
      }
    });
  },
);
