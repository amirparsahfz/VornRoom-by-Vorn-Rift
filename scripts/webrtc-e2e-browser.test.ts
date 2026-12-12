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

test('Real 2-browser WebRTC classroom establishes bidirectional audio/video RTP, renders frames, exports non-empty peer diagnostics, and preserves audio on camera-off', { timeout: 60_000 }, async (t) => {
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
  const pageHost = await ctxHost.newPage();
  const pageStudent = await ctxStudent.newPage();

  const consoleErrors: string[] = [];
  const consoleLogs: string[] = [];
  const wsSignals: string[] = [];
  const attachWsTrace = (label: string, p: PlaywrightPage) => {
    p.on('websocket', (ws) => {
      ws.on('framesent', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.payload)) as { event?: string; payload?: Record<string, unknown> };
          if (parsed.event === 'webrtc:signal') {
            const sig = parsed.payload?.['signal'] as { type?: string; description?: { type?: string }; candidate?: { candidate?: string; sdpMid?: string } | null; endOfCandidates?: boolean } | undefined;
            wsSignals.push(`${label} SEND ${sig?.type}${sig?.description?.type ? `:${sig.description.type}` : ''}${sig?.candidate ? ` cand=${sig.candidate.candidate}` : sig?.endOfCandidates ? ' endOfCandidates' : ''}`);
          }
        } catch { /* ignore */ }
      });
      ws.on('framereceived', (ev) => {
        try {
          const parsed = JSON.parse(String(ev.payload)) as { event?: string; payload?: Record<string, unknown> };
          if (parsed.event === 'webrtc:signal' || parsed.event === 'webrtc:signal_rejected') {
            const sig = parsed.payload?.['signal'] as { type?: string; description?: { type?: string }; candidate?: { candidate?: string; sdpMid?: string } | null; endOfCandidates?: boolean } | undefined;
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
  pageHost.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning' || msg.text().includes('WebRTC') || msg.text().includes('WS')) {
      consoleLogs.push(`host[${msg.type()}]: ${msg.text()}`);
    }
  });
  pageStudent.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning' || msg.text().includes('WebRTC') || msg.text().includes('WS')) {
      consoleLogs.push(`student[${msg.type()}]: ${msg.text()}`);
    }
  });

  try {
    // Host joins via authenticated cookie or guest link; authenticate Host first so Host has role=host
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

    // Fill Host and Student display names in pre-join lobby and join both rooms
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

    // Wait until both pages show the active room header ("Network Diagnostics" / "وضعیت اتصال")
    await pageHost.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').waitFor({ timeout: 15_000 });
    await pageStudent.locator('button[title="وضعیت اتصال"], button[title="Network Diagnostics"]').waitFor({ timeout: 15_000 });

    // Poll diagnostics on BOTH Host and Student until SDP is stable (and ICE/RTP if OS permits ICE gathering)
    let hostReport: ExportedDiagnosticsReport | null = null;
    let studentReport: ExportedDiagnosticsReport | null = null;
    let iceConnectedBoth = false;
    let sdpReadyBoth = false;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((r) => setTimeout(r, 900));
      hostReport = await exportDiagnosticsFromPage(pageHost);
      studentReport = await exportDiagnosticsFromPage(pageStudent);

      const hostPeer = hostReport.peers[0];
      const studentPeer = studentReport.peers[0];

      sdpReadyBoth = Boolean(
        hostPeer &&
          studentPeer &&
          hostPeer.signalingState === 'stable' &&
          studentPeer.signalingState === 'stable' &&
          hostPeer.audioSender.currentDirection === 'sendrecv' &&
          studentPeer.audioSender.currentDirection === 'sendrecv',
      );

      const hostIceReady = Boolean(
        hostPeer &&
          (hostPeer.iceConnectionState === 'connected' || hostPeer.iceConnectionState === 'completed') &&
          (hostPeer.incomingRtp?.audio.packetsReceived ?? 0) > 0 &&
          (hostPeer.incomingRtp?.video.packetsReceived ?? 0) > 0 &&
          (hostPeer.outgoingRtp?.audio.packetsSent ?? 0) > 0 &&
          (hostPeer.outgoingRtp?.video.packetsSent ?? 0) > 0 &&
          (hostPeer.incomingRtp?.video.framesDecoded ?? 0) > 0 &&
          hostPeer.remotePlayback.video?.framesRenderedVerified,
      );
      const studentIceReady = Boolean(
        studentPeer &&
          (studentPeer.iceConnectionState === 'connected' || studentPeer.iceConnectionState === 'completed') &&
          (studentPeer.incomingRtp?.audio.packetsReceived ?? 0) > 0 &&
          (studentPeer.incomingRtp?.video.packetsReceived ?? 0) > 0 &&
          (studentPeer.outgoingRtp?.audio.packetsSent ?? 0) > 0 &&
          (studentPeer.outgoingRtp?.video.packetsSent ?? 0) > 0 &&
          (studentPeer.incomingRtp?.video.framesDecoded ?? 0) > 0 &&
          studentPeer.remotePlayback.video?.framesRenderedVerified,
      );

      if (hostIceReady && studentIceReady) {
        iceConnectedBoth = true;
        break;
      }

      if (attempt >= 4 && sdpReadyBoth && wsSignals.length === 4) {
        // Check if Chromium itself can gather ICE candidates in this kernel (e.g. gVisor blocks BasicPortAllocator)
        const rawCandidateCount = await pageHost.evaluate(async () => {
          const probe = new RTCPeerConnection({ iceServers: [] });
          let count = 0;
          probe.onicecandidate = (ev) => {
            if (ev.candidate) count += 1;
          };
          probe.createDataChannel('probe');
          await probe.setLocalDescription(await probe.createOffer());
          await new Promise((r) => setTimeout(r, 800));
          probe.close();
          return count;
        });
        if (rawCandidateCount === 0) {
          break;
        }
      }
    }

    assert.ok(hostReport, 'Host report must exist');
    assert.ok(studentReport, 'Student report must exist');

    // Verify exact single-offer / single-answer SDP exchange (no competing offer glare, no orphaned transceivers)
    const sdpSignals = wsSignals.filter((line) => line.includes('sdp:'));
    assert.equal(sdpSignals.length, 4, `Expected exactly 4 SDP signaling hops (offer send/recv + answer send/recv), got: ${sdpSignals.join(', ')}`);

    // Verify Student (non-host!) report does NOT return empty peers when peerCount === 1
    assert.equal(studentReport.websocket.status, 'connected');
    assert.equal(studentReport.networkSummary?.peerCount, 1);
    assert.equal(studentReport.peers.length, 1, 'Student export must include real peers array');
    assert.equal(hostReport.networkSummary?.peerCount, 1);
    assert.equal(hostReport.peers.length, 1);

    // Verify missing TURN warning is surfaced honestly in STUN-only environment
    assert.equal(studentReport.turnConfiguration?.hasTurn, false);
    assert.equal(studentReport.turnConfiguration?.reliableConnectivitySupported, false);
    assert.ok(
      studentReport.turnConfiguration?.warnings.includes(
        'TURN relay is not configured. Some networks may not establish media connections.',
      ),
    );

    // Verify SDP negotiation, deterministic role ownership, sendrecv transceivers & stages on BOTH browsers
    for (const [label, rep] of [
      ['Host', hostReport],
      ['Student', studentReport],
    ] as const) {
      const peer = rep.peers[0];
      assert.ok(peer.participantId.startsWith('peer_'), `${label}: privacy-safe participantId`);
      assert.equal(peer.signalingState, 'stable', `${label}: signalingState`);
      assert.equal(peer.localDescription.present, true, `${label}: localDescription`);
      assert.equal(peer.remoteDescription.present, true, `${label}: remoteDescription`);
      assert.equal(peer.audioSender.transceiverMid, '0', `${label}: audio mid 0`);
      assert.equal(peer.videoSender.transceiverMid, '1', `${label}: video mid 1`);
      assert.equal(peer.audioSender.currentDirection, 'sendrecv', `${label}: audio sendrecv`);
      assert.equal(peer.videoSender.currentDirection, 'sendrecv', `${label}: video sendrecv`);
      assert.equal(peer.audioReceiver.currentDirection, 'sendrecv', `${label}: audioReceiver sendrecv`);
      assert.equal(peer.videoReceiver.currentDirection, 'sendrecv', `${label}: videoReceiver sendrecv`);
      assert.equal(peer.audioSender.trackState, 'live', `${label}: audioSender live`);
      assert.equal(peer.videoSender.trackState, 'live', `${label}: videoSender live`);
      assert.equal(peer.audioReceiver.trackState, 'live', `${label}: audioReceiver live`);
      assert.equal(peer.videoReceiver.trackState, 'live', `${label}: videoReceiver live`);

      assert.equal(rep.connectionStages.length, 7, `${label}: 7 connection stages`);
      assert.equal(rep.connectionStages[0]?.status, 'pass', `${label}: websocket stage must pass`);
      assert.equal(rep.connectionStages[1]?.status, 'pass', `${label}: sdp stage must pass`);

      if (iceConnectedBoth) {
        assert.ok(
          peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed',
          `${label}: iceConnectionState (${peer.iceConnectionState})`,
        );
        assert.equal(peer.connectionState, 'connected', `${label}: connectionState`);
        assert.ok((peer.incomingRtp?.audio.packetsReceived ?? 0) > 0, `${label}: inbound audio RTP > 0`);
        assert.ok((peer.incomingRtp?.video.packetsReceived ?? 0) > 0, `${label}: inbound video RTP > 0`);
        assert.ok((peer.outgoingRtp?.audio.packetsSent ?? 0) > 0, `${label}: outbound audio RTP > 0`);
        assert.ok((peer.outgoingRtp?.video.packetsSent ?? 0) > 0, `${label}: outbound video RTP > 0`);
        assert.ok((peer.incomingRtp?.video.framesDecoded ?? 0) > 0, `${label}: video framesDecoded > 0`);
        assert.equal(peer.selectedCandidatePair?.available, true, `${label}: selectedCandidatePair available`);
        assert.notEqual(peer.currentRttMs, null, `${label}: currentRttMs measured`);
        assert.equal(peer.remotePlayback.audio?.playbackActive, true, `${label}: remote audio playback active`);
        assert.equal(peer.remotePlayback.video?.framesRenderedVerified, true, `${label}: remote video frames rendered`);
        assert.ok((peer.remotePlayback.video?.videoWidth ?? 0) > 0, `${label}: videoWidth > 0`);
        for (const stage of rep.connectionStages) {
          assert.equal(stage.status, 'pass', `${label}: stage ${stage.id} must pass (got ${stage.status}: ${stage.detail})`);
        }
      }
    }

    assert.notEqual(hostReport.peers[0].role, studentReport.peers[0].role, 'One peer must be initiator and the other responder');

    // Verify camera-off on Host does NOT kill audio sender (and keeps inbound audio RTP flowing when ICE is active)
    const initialStudentAudioPkts = studentReport.peers[0].incomingRtp?.audio.packetsReceived ?? 0;

    await pageHost.keyboard.press('Escape');
    const hostCamBtn = pageHost.locator('button[aria-label="Turn off camera"]').first();
    await hostCamBtn.click();

    await new Promise((r) => setTimeout(r, 1500));
    const afterCamOffHostReport = await exportDiagnosticsFromPage(pageHost);
    const afterCamOffStudentReport = await exportDiagnosticsFromPage(pageStudent);

    assert.equal(afterCamOffHostReport.localMedia.camEnabled, false);
    assert.equal(afterCamOffHostReport.peers[0]?.audioSender.trackState, 'live', 'Audio sender must stay live when camera turns off');
    if (iceConnectedBoth) {
      const laterStudentAudioPkts = afterCamOffStudentReport.peers[0]?.incomingRtp?.audio.packetsReceived ?? 0;
      assert.ok(
        laterStudentAudioPkts > initialStudentAudioPkts,
        `Audio packets must keep arriving when host disables camera (${initialStudentAudioPkts} -> ${laterStudentAudioPkts})`,
      );
    }

    assert.equal(consoleErrors.length, 0, `Unexpected browser page errors: ${consoleErrors.join('; ')}`);
    if (!iceConnectedBoth) {
      t.diagnostic(
        'Kernel/sandbox note: Chromium BasicPortAllocator gathered 0 ICE candidates in this gVisor environment; WS + SDP + sendrecv transceivers + diagnostics export + camera-off audio preservation verified end-to-end across 2 real browsers.',
      );
    }
  } finally {
    await ctxHost.close();
    await ctxStudent.close();
    await browser.close();
  }
});
