import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
import express from 'express';
import { and, desc, eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { assertDatabaseReady, db } from '../src/db/index.ts';
import { attendanceSegments, sessionParticipants, sessions } from '../src/db/schema.ts';
import {
  DEFAULT_PANEL_ORDER,
  MAX_SIDE_PANEL_WIDTH,
  MAX_STRIP_SIZE,
  MIN_SIDE_PANEL_WIDTH,
  MIN_STRIP_SIZE,
  validatePersonalLayoutConfig,
} from '../src/lib/roomLayout.ts';
import { registerRoutes } from '../src/server/routes.ts';
import { attachWebSocketGateway, getDisconnectGraceMs } from '../src/server/ws.ts';
import { DISCONNECT_GRACE_MS } from '../src/shared/types.ts';

const require = createRequire(import.meta.url);
const playwrightCorePath = '/usr/local/share/bun-global/node_modules/playwright-core';
const chromiumBinaryPath =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

const LIVE_APP_URL = 'http://127.0.0.1:3000';

interface WsEventFrame {
  event: string;
  payload?: Record<string, unknown>;
}

function connectWsClient(wsUrl: string): Promise<{
  ws: WebSocket;
  events: WsEventFrame[];
  waitForEvent: (predicate: (f: WsEventFrame) => boolean, timeoutMs?: number) => Promise<WsEventFrame>;
  sendJson: (event: string, payload?: Record<string, unknown>) => void;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const events: WsEventFrame[] = [];
    const waiters: Array<{
      predicate: (f: WsEventFrame) => boolean;
      resolve: (f: WsEventFrame) => void;
      timer: ReturnType<typeof setTimeout>;
    }> = [];

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as WsEventFrame;
        events.push(parsed);
        for (let i = waiters.length - 1; i >= 0; i -= 1) {
          const w = waiters[i];
          if (w.predicate(parsed)) {
            clearTimeout(w.timer);
            waiters.splice(i, 1);
            w.resolve(parsed);
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.once('open', () => {
      resolve({
        ws,
        events,
        sendJson(event: string, payload: Record<string, unknown> = {}) {
          ws.send(JSON.stringify({ event, payload }));
        },
        waitForEvent(predicate, timeoutMs = 5000) {
          const found = events.find(predicate);
          if (found) return Promise.resolve(found);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const idx = waiters.findIndex((w) => w.timer === timer);
              if (idx >= 0) waiters.splice(idx, 1);
              rej(new Error(`Timed out waiting for WS event after ${timeoutMs}ms`));
            }, timeoutMs);
            waiters.push({ predicate, resolve: res, timer });
          });
        },
      });
    });

    ws.once('error', reject);
  });
}

test('Personal layout validator rejects corrupt JSON payloads and clamps workspace bounds', () => {
  const fromNull = validatePersonalLayoutConfig(null);
  assert.equal(fromNull.version, 1);
  assert.equal(fromNull.preset, 'gallery_view');
  assert.deepEqual(fromNull.zoneOrder, ['stage', 'strip', 'panel']);
  assert.deepEqual(fromNull.mobilePanelOrder, DEFAULT_PANEL_ORDER);

  const clamped = validatePersonalLayoutConfig({
    preset: 'invalid_preset',
    zoneOrder: ['panel', 'panel', 'stage', 'garbage'],
    stripPlacement: 'side',
    sidePanelWidthPx: 9999,
    stripSizePx: 12,
    hiddenZones: { strip: 'yes', panel: false },
    mobilePanelOrder: ['ai', 'chat', 'ai'],
  });
  assert.equal(clamped.preset, 'gallery_view');
  assert.deepEqual(clamped.zoneOrder, ['panel', 'stage', 'strip']);
  assert.equal(clamped.stripPlacement, 'side');
  assert.equal(clamped.sidePanelWidthPx, MAX_SIDE_PANEL_WIDTH);
  assert.equal(clamped.stripSizePx, MIN_STRIP_SIZE);
  assert.equal(clamped.hiddenZones.strip, false);
  assert.deepEqual(clamped.mobilePanelOrder, ['ai', 'chat', 'participants', 'qa', 'polls', 'files', 'breakouts']);

  const minPanel = validatePersonalLayoutConfig({ sidePanelWidthPx: 50, stripSizePx: 9999 });
  assert.equal(minPanel.sidePanelWidthPx, MIN_SIDE_PANEL_WIDTH);
  assert.equal(minPanel.stripSizePx, MAX_STRIP_SIZE);
});

test('Server-authoritative leave, 15s grace default, reconnect recovery, grace expiry, and host departure isolation', { timeout: 30_000 }, async () => {
  await assertDatabaseReady();

  // Verify production default grace constant is 15 seconds when no test override is present
  const prevOverride = process.env['VORN_DISCONNECT_GRACE_MS'];
  delete process.env['VORN_DISCONNECT_GRACE_MS'];
  assert.equal(DISCONNECT_GRACE_MS, 15_000);
  assert.equal(getDisconnectGraceMs(), 15_000);

  // Use deterministic short test grace window on an isolated Express + WS instance
  process.env['VORN_DISCONNECT_GRACE_MS'] = '1400';

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  const server = http.createServer(app);
  attachWebSocketGateway(server);
  registerRoutes(app);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;

  const openedWs: WebSocket[] = [];
  const openTrackedWs = async (url: string) => {
    const client = await connectWsClient(url);
    openedWs.push(client.ws);
    return client;
  };

  try {
    const uniq = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const password = 'StrongPassword123!';
    const regResp = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: `life_host_${uniq}`,
        email: `life_host_${uniq}@example.com`,
        password,
        confirmPassword: password,
        displayName: 'Lifecycle Host',
      }),
    });
    assert.equal(regResp.status, 201);
    const hostCookie = (regResp.headers.get('set-cookie') || '').split(';')[0];

    const orgResp = await fetch(`${baseUrl}/api/orgs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
      body: JSON.stringify({ name: `Lifecycle Org ${uniq}`, workspaceType: 'institute' }),
    });
    assert.equal(orgResp.status, 201);
    const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

    const sessResp = await fetch(`${baseUrl}/api/orgs/${orgId}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
      body: JSON.stringify({
        title: `Lifecycle Session ${uniq}`,
        template: 'class',
        joinPolicy: 'open_link',
        guestEnabled: true,
      }),
    });
    assert.equal(sessResp.status, 201);
    const sessionId = ((await sessResp.json()) as { session: { id: string } }).session.id;

    // Join Host & Student
    const joinHost = await fetch(`${baseUrl}/api/rooms/${sessionId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
      body: JSON.stringify({ displayName: 'Lifecycle Host' }),
    });
    assert.equal(joinHost.status, 200);
    const hostData = (await joinHost.json()) as { roomToken: string; participant: { id: string; participantKey: string; role: string } };
    assert.equal(hostData.participant.role, 'host');

    const joinStudent = await fetch(`${baseUrl}/api/rooms/${sessionId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Lifecycle Student' }),
    });
    assert.equal(joinStudent.status, 200);
    const studentData = (await joinStudent.json()) as { roomToken: string; participant: { id: string; participantKey: string; role: string } };
    assert.equal(studentData.participant.role, 'guest');

    const hostWs = await openTrackedWs(`${wsBaseUrl}?token=${encodeURIComponent(hostData.roomToken)}`);
    const studentWs1 = await openTrackedWs(`${wsBaseUrl}?token=${encodeURIComponent(studentData.roomToken)}`);
    await hostWs.waitForEvent((f) => f.event === 'peer:joined' && f.payload?.['participantKey'] === studentData.participant.participantKey);

    // 1. Unexpected disconnect preserves attendance & marks reconnecting; reconnect inside grace cancels timer without duplicate records
    studentWs1.ws.terminate();
    await new Promise((r) => setTimeout(r, 250));

    const stateDuringGrace = await fetch(`${baseUrl}/api/rooms/${sessionId}/state`, {
      headers: { 'x-room-token': hostData.roomToken },
    });
    assert.equal(stateDuringGrace.status, 200);
    const graceJson = (await stateDuringGrace.json()) as { participants: Array<{ participantKey: string; status: string; connectionStatus?: string }> };
    const studentGraceRow = graceJson.participants.find((p) => p.participantKey === studentData.participant.participantKey);
    assert.equal(studentGraceRow?.status, 'joined');
    assert.equal(studentGraceRow?.connectionStatus, 'reconnecting');

    const segsBeforeReconnect = await db
      .select()
      .from(attendanceSegments)
      .where(and(eq(attendanceSegments.sessionId, sessionId), eq(attendanceSegments.participantKey, studentData.participant.participantKey)));
    assert.equal(segsBeforeReconnect.length, 1);
    assert.equal(segsBeforeReconnect[0].leftAt, null);

    // Reconnect within grace period
    const studentWs2 = await openTrackedWs(`${wsBaseUrl}?token=${encodeURIComponent(studentData.roomToken)}`);
    await new Promise((r) => setTimeout(r, 1700)); // Wait past original grace window to ensure canceled timer does not evict

    const segsAfterReconnect = await db
      .select()
      .from(attendanceSegments)
      .where(and(eq(attendanceSegments.sessionId, sessionId), eq(attendanceSegments.participantKey, studentData.participant.participantKey)));
    assert.equal(segsAfterReconnect.length, 1, 'Reconnect inside grace must not create duplicate attendance segments');
    assert.equal(segsAfterReconnect[0].leftAt, null);

    const rowsAfterReconnect = await db
      .select()
      .from(sessionParticipants)
      .where(and(eq(sessionParticipants.sessionId, sessionId), eq(sessionParticipants.guestId, studentData.participant.participantKey)));
    assert.equal(rowsAfterReconnect.length, 1, 'Reconnect inside grace must not duplicate sessionParticipants');
    assert.equal(rowsAfterReconnect[0].status, 'joined');

    // 2. Superseded stale socket close guard: connect studentWs3 (supersedes studentWs2), verify student remains connected cleanly
    const studentWs3 = await openTrackedWs(`${wsBaseUrl}?token=${encodeURIComponent(studentData.roomToken)}`);
    await new Promise((r) => setTimeout(r, 300));
    const stateAfterReplace = await fetch(`${baseUrl}/api/rooms/${sessionId}/state`, {
      headers: { 'x-room-token': hostData.roomToken },
    });
    const replacedJson = (await stateAfterReplace.json()) as { participants: Array<{ participantKey: string; status: string; connectionStatus?: string }> };
    const studentAfterReplace = replacedJson.participants.find((p) => p.participantKey === studentData.participant.participantKey);
    assert.equal(studentAfterReplace?.status, 'joined');
    assert.equal(studentAfterReplace?.connectionStatus, 'connected');

    // 3. Unexpected disconnect exceeding grace finalizes status = 'left', closes segment with leaveReason='disconnect', broadcasts peer:left
    const hostPeerLeftPromise = hostWs.waitForEvent(
      (f) => f.event === 'peer:left' && f.payload?.['participantKey'] === studentData.participant.participantKey && f.payload?.['reason'] === 'grace_expired',
      5000,
    );
    studentWs3.ws.close(1001, 'Tab crashed');
    const peerLeftEvt = await hostPeerLeftPromise;
    assert.equal(peerLeftEvt.payload?.['reason'], 'grace_expired');

    const [studentDbAfterExpiry] = await db
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.id, studentData.participant.id));
    assert.equal(studentDbAfterExpiry.status, 'left');

    const [segAfterExpiry] = await db
      .select()
      .from(attendanceSegments)
      .where(and(eq(attendanceSegments.sessionId, sessionId), eq(attendanceSegments.participantKey, studentData.participant.participantKey)))
      .orderBy(desc(attendanceSegments.joinedAt));
    assert.ok(segAfterExpiry.leftAt, 'Attendance segment leftAt must be closed after grace expiry');
    assert.equal(segAfterExpiry.leaveReason, 'disconnect');

    // Revoked token after leave/disconnect expiry returns 403 on /state until fresh /join
    const revokedStateResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/state`, {
      headers: { 'x-room-token': studentData.roomToken },
    });
    assert.equal(revokedStateResp.status, 403);

    // 4. Student rejoins, Host leaves explicitly -> Room remains active, student stays guest/joined, Host reclaims host role on rejoin
    const rejoinStudentResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Lifecycle Student' }),
    });
    assert.equal(rejoinStudentResp.status, 200);
    const rejoinedStudent = (await rejoinStudentResp.json()) as { roomToken: string; participant: { id: string; participantKey: string } };
    const studentWs4 = await openTrackedWs(`${wsBaseUrl}?token=${encodeURIComponent(rejoinedStudent.roomToken)}`);
    await new Promise((r) => setTimeout(r, 150));

    const studentPeerLeftPromise = studentWs4.waitForEvent(
      (f) => f.event === 'peer:left' && f.payload?.['participantKey'] === hostData.participant.participantKey,
      5000,
    );
    hostWs.sendJson('room:leave', {});
    const hostLeaveResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/leave`, {
      method: 'POST',
      headers: { 'x-room-token': hostData.roomToken },
    });
    assert.equal(hostLeaveResp.status, 200);
    const hostLeftEvt = await studentPeerLeftPromise;
    assert.equal(hostLeftEvt.payload?.['reason'], 'left');

    const [sessionAfterHostLeave] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    assert.equal(sessionAfterHostLeave.status, 'active', 'Host departure must NOT end the classroom');

    const stateForStudent = await fetch(`${baseUrl}/api/rooms/${sessionId}/state`, {
      headers: { 'x-room-token': rejoinedStudent.roomToken },
    });
    assert.equal(stateForStudent.status, 200);
    const studentView = (await stateForStudent.json()) as { participants: Array<{ participantKey: string; role: string; status: string }> };
    const studentSelf = studentView.participants.find((p) => p.participantKey === rejoinedStudent.participant.participantKey);
    assert.equal(studentSelf?.role, 'guest', 'Remaining student must NOT be promoted when host leaves');
    assert.equal(studentSelf?.status, 'joined');

    // Host rejoins and reclaims 'host' role cleanly
    const hostRejoinResp = await fetch(`${baseUrl}/api/rooms/${sessionId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
      body: JSON.stringify({ displayName: 'Lifecycle Host' }),
    });
    assert.equal(hostRejoinResp.status, 200);
    const hostRejoinData = (await hostRejoinResp.json()) as { participant: { role: string; status: string } };
    assert.equal(hostRejoinData.participant.role, 'host');
    assert.equal(hostRejoinData.participant.status, 'joined');
  } finally {
    if (prevOverride === undefined) {
      delete process.env['VORN_DISCONNECT_GRACE_MS'];
    } else {
      process.env['VORN_DISCONNECT_GRACE_MS'] = prevOverride;
    }
    for (const sock of openedWs) {
      try {
        sock.terminate();
      } catch {
        // ignore
      }
    }
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Playwright E2E: physical camera release, explicit leave media/peer cleanup, local layout isolation, viewports, and perf metrics', { timeout: 75_000 }, async (t) => {
  if (!fs.existsSync(playwrightCorePath) || !fs.existsSync(chromiumBinaryPath)) {
    t.skip('Playwright / Chromium headless shell not available');
    return;
  }

  const { chromium } = require(playwrightCorePath) as {
    chromium: {
      launch(opts: { executablePath: string; headless: boolean; args: string[] }): Promise<{
        newContext(opts: { acceptDownloads: boolean }): Promise<{
          addInitScript(script: string | (() => void)): Promise<void>;
          newPage(): Promise<any>;
          close(): Promise<void>;
        }>;
        close(): Promise<void>;
      }>;
    };
  };

  const uniq = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const password = 'StrongPassword123!';
  const email = `e2e_v2_host_${uniq}@example.com`;
  const username = `e2e_v2_host_${uniq}`;

  const regResp = await fetch(`${LIVE_APP_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email,
      password,
      confirmPassword: password,
      displayName: 'E2E V2 Host',
    }),
  });
  assert.equal(regResp.status, 201);
  const hostCookie = (regResp.headers.get('set-cookie') || '').split(';')[0];

  const orgResp = await fetch(`${LIVE_APP_URL}/api/orgs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
    body: JSON.stringify({ name: `E2E V2 Org ${uniq}`, workspaceType: 'institute' }),
  });
  assert.equal(orgResp.status, 201);
  const orgId = ((await orgResp.json()) as { organization: { id: string } }).organization.id;

  const sessResp = await fetch(`${LIVE_APP_URL}/api/orgs/${orgId}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: hostCookie },
    body: JSON.stringify({
      title: 'Physical Media & Layout Room',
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

  const installMediaProbeScript = `(() => {
    const probe = { videoTracks: [], audioTracks: [], pcs: [] };
    window.__vornProbe = probe;
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      const origGUM = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await origGUM(constraints);
        for (const tr of stream.getVideoTracks()) probe.videoTracks.push(tr);
        for (const tr of stream.getAudioTracks()) probe.audioTracks.push(tr);
        return stream;
      };
    }
    const OrigPC = globalThis.RTCPeerConnection;
    if (OrigPC) {
      class PatchedPC extends OrigPC {
        constructor(cfg) {
          super(cfg);
          probe.pcs.push(this);
        }
      }
      globalThis.RTCPeerConnection = PatchedPC;
      window.RTCPeerConnection = PatchedPC;
    }
  })();`;

  const ctxHost = await browser.newContext({ acceptDownloads: true });
  const ctxStudent = await browser.newContext({ acceptDownloads: true });
  await ctxHost.addInitScript(installMediaProbeScript);
  await ctxStudent.addInitScript(installMediaProbeScript);

  const pageHost = await ctxHost.newPage();
  const pageStudent = await ctxStudent.newPage();
  const pageErrors: string[] = [];
  pageHost.on('pageerror', (e: Error) => pageErrors.push(`host:${e.message}`));
  pageStudent.on('pageerror', (e: Error) => pageErrors.push(`student:${e.message}`));

  try {
    // 1. Authenticate Host and join both Host and Student
    await pageHost.goto(LIVE_APP_URL, { waitUntil: 'domcontentloaded' });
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

    await pageHost.goto(`${LIVE_APP_URL}/room/${sessionId}`, { waitUntil: 'networkidle' });
    await pageStudent.goto(`${LIVE_APP_URL}/room/${sessionId}`, { waitUntil: 'networkidle' });

    const hostInput = pageHost.locator('form input[required]').first();
    await hostInput.waitFor({ state: 'visible', timeout: 10_000 });
    if (!(await hostInput.inputValue()).trim()) await hostInput.fill('E2E V2 Host');

    const studentInput = pageStudent.locator('form input[required]').first();
    await studentInput.waitFor({ state: 'visible', timeout: 10_000 });
    await studentInput.fill('Student Probe');

    // Inject intentionally corrupt layout JSON into Student's localStorage before joining to verify crash-proof fallback
    await pageStudent.evaluate(() => {
      localStorage.setItem('vornroom_layout_v1_guest', '{not-valid-json');
    });

    await pageHost.locator('form button[type="submit"]').click();
    await pageStudent.locator('form button[type="submit"]').click();

    await pageHost.locator('button[aria-label="Turn off camera"]').first().waitFor({ timeout: 15_000 });
    await pageStudent.locator('button[aria-label="Turn off camera"]').first().waitFor({ timeout: 15_000 });
    await pageStudent.waitForFunction(
      () => {
        const p = (window as any).__vornProbe;
        return Boolean(p && p.pcs.some((pc: RTCPeerConnection) => pc.connectionState !== 'closed' && pc.signalingState === 'stable'));
      },
      null,
      { timeout: 12_000 },
    );

    // 2. Physical Camera Release & Re-Acquire Verification on Student
    const beforeCamOff = await pageStudent.evaluate(() => {
      const p = (window as any).__vornProbe;
      return {
        liveVideo: p.videoTracks.filter((t: MediaStreamTrack) => t.readyState === 'live').length,
        liveAudio: p.audioTracks.filter((t: MediaStreamTrack) => t.readyState === 'live').length,
        activePcCount: p.pcs.filter((pc: RTCPeerConnection) => pc.connectionState !== 'closed').length,
      };
    });
    assert.ok(beforeCamOff.liveVideo >= 1, 'Expected at least 1 live camera track before turning off camera');
    assert.ok(beforeCamOff.liveAudio >= 1, 'Expected live microphone track before turning off camera');
    assert.ok(beforeCamOff.activePcCount >= 1, 'Expected at least 1 active RTCPeerConnection');

    await pageStudent.locator('button[aria-label="Turn off camera"]').first().click();
    await pageStudent.locator('button[aria-label="Turn on camera"]').first().waitFor({ timeout: 5000 });
    await pageStudent.waitForTimeout(350);

    const afterCamOff = await pageStudent.evaluate(() => {
      const p = (window as any).__vornProbe;
      const openPcs = p.pcs.filter((pc: RTCPeerConnection) => pc.connectionState !== 'closed');
      const senderVideoTracks = openPcs.flatMap((pc: RTCPeerConnection) =>
        pc.getSenders().filter((s) => s.track && s.track.kind === 'video').map((s) => s.track!.readyState),
      );
      const senderAudioTracks = openPcs.flatMap((pc: RTCPeerConnection) =>
        pc.getSenders().filter((s) => s.track && s.track.kind === 'audio').map((s) => s.track!.readyState),
      );
      const localVideosWithLiveStream = Array.from(document.querySelectorAll('video')).filter((v) => {
        const isLocalMirrored = v.className.includes('scale-x-[-1]');
        const s = v.srcObject as MediaStream | null;
        return Boolean(isLocalMirrored && s && s.getVideoTracks().some((t) => t.readyState === 'live'));
      }).length;
      return {
        liveVideo: p.videoTracks.filter((t: MediaStreamTrack) => t.readyState === 'live').length,
        endedVideo: p.videoTracks.filter((t: MediaStreamTrack) => t.readyState === 'ended').length,
        senderVideoTracks,
        senderAudioTracks,
        localVideosWithLiveStream,
      };
    });

    assert.equal(afterCamOff.liveVideo, 0, 'Physical camera track MUST be stopped (0 live video tracks) when camera is off');
    assert.ok(afterCamOff.endedVideo >= 1, 'Previous camera track readyState MUST become ended');
    assert.equal(afterCamOff.senderVideoTracks.length, 0, 'RTCPeerConnection video sender track MUST be replaced with null');
    assert.ok(afterCamOff.senderAudioTracks.includes('live'), 'Audio sender MUST remain live while camera is off');
    assert.equal(afterCamOff.localVideosWithLiveStream, 0, 'Self-preview video element srcObject must not hold live video track');

    // Toggle camera back ON -> re-acquires 1 physical video track cleanly without duplicate video transceivers/senders
    await pageStudent.locator('button[aria-label="Turn on camera"]').first().click();
    await pageStudent.locator('button[aria-label="Turn off camera"]').first().waitFor({ timeout: 5000 });
    await pageStudent.waitForTimeout(450);

    const afterCamOn = await pageStudent.evaluate(() => {
      const p = (window as any).__vornProbe;
      const openPcs = p.pcs.filter((pc: RTCPeerConnection) => pc.connectionState !== 'closed');
      const maxVideoSendersPerPc = openPcs.reduce(
        (max: number, pc: RTCPeerConnection) =>
          Math.max(max, pc.getSenders().filter((s) => s.track?.kind === 'video').length),
        0,
      );
      return {
        liveVideo: p.videoTracks.filter((t: MediaStreamTrack) => t.readyState === 'live').length,
        maxVideoSendersPerPc,
      };
    });
    assert.equal(afterCamOn.liveVideo, 1, 'Expected 1 newly acquired live physical video track when camera turns back on');
    assert.equal(afterCamOn.maxVideoSendersPerPc, 1, 'Must reuse existing video transceiver without duplicating senders');

    // 3. Personal Workspace Layout Persistence & Isolation between Host and Student
    await pageHost.locator('button[aria-label="Customize Layout"], button[aria-label="چیدمان شخصی"]').first().click();
    await pageHost.locator('button:has-text("Presets…"), button:has-text("پیش‌تنظیم‌ها…")').waitFor({ state: 'visible', timeout: 5000 });
    await pageHost.locator('button:has-text("Presets…"), button:has-text("پیش‌تنظیم‌ها…")').click();
    await pageHost.locator('button:has-text("PDF + Participants"), button:has-text("اسلاید + حاضران")').first().click();
    await pageHost.locator('[role="dialog"] button:has-text("Done"), [role="dialog"] button:has-text("تأیید")').first().click();

    const layoutStorageCheck = await Promise.all([
      pageHost.evaluate(() => {
        const keys = Object.keys(localStorage).filter((k) => k.startsWith('vornroom_layout_v1_'));
        return keys.map((k) => ({ key: k, val: JSON.parse(localStorage.getItem(k) || '{}') }));
      }),
      pageStudent.evaluate(() => {
        const keys = Object.keys(localStorage).filter((k) => k.startsWith('vornroom_layout_v1_'));
        return keys.map((k) => ({ key: k, raw: localStorage.getItem(k) }));
      }),
    ]);

    const hostLayoutEntries = layoutStorageCheck[0] as Array<{ key: string; val: { preset?: string } }>;
    const studentLayoutEntries = layoutStorageCheck[1] as Array<{ key: string; raw: string | null }>;
    assert.ok(hostLayoutEntries.some((entry) => entry.val?.preset === 'pdf_plus_participants'), 'Host preset must persist in host localStorage');
    assert.equal(
      studentLayoutEntries.some((entry) => entry.raw?.includes('pdf_plus_participants')),
      false,
      'Host personal workspace layout MUST NEVER sync or affect Student browser',
    );

    // 4. Multi-Viewport Layout Geometry & Performance Metrics Audit on Student View
    const perfSamples: Array<{ vp: string; domNodes: number; heapUsedMb: number | null; dockHeightPx: number }> = [];
    for (const vp of [
      { name: 'xs-320', width: 320, height: 568 },
      { name: 'mobile-390', width: 390, height: 844 },
      { name: 'tablet-768', width: 768, height: 1024 },
      { name: 'desktop-1280', width: 1280, height: 800 },
      { name: 'wide-1920', width: 1920, height: 1080 },
    ]) {
      await pageStudent.setViewportSize({ width: vp.width, height: vp.height });
      await pageStudent.waitForTimeout(150);
      const metrics = await pageStudent.evaluate((viewportH: number) => {
        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const footer = document.querySelector('footer');
        const footerRect = footer ? footer.getBoundingClientRect() : null;
        const dockBtns = footer ? Array.from(footer.querySelectorAll('button')) : [];
        const minHitHeight = dockBtns.reduce((min, btn) => {
          const r = btn.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) return min;
          return Math.min(min, Math.min(r.width, r.height));
        }, 999);
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        return {
          overflow,
          footerHeight: footerRect ? Math.round(footerRect.height) : 0,
          footerPct: footerRect ? (footerRect.height / viewportH) * 100 : 0,
          minHitHeight: Math.round(minHitHeight),
          domNodes: document.getElementsByTagName('*').length,
          heapUsedMb: mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
        };
      }, vp.height);

      assert.equal(metrics.overflow, false, `Horizontal overflow detected at ${vp.name}`);
      assert.ok(metrics.footerHeight > 0 && metrics.footerPct <= 15.5, `Bottom dock height ${metrics.footerHeight}px (${metrics.footerPct.toFixed(1)}%) exceeded mobile budget at ${vp.name}`);
      assert.ok(metrics.minHitHeight >= 43, `Primary dock button hit target too small (${metrics.minHitHeight}px) at ${vp.name}`);
      perfSamples.push({
        vp: vp.name,
        domNodes: metrics.domNodes,
        heapUsedMb: metrics.heapUsedMb,
        dockHeightPx: metrics.footerHeight,
      });
    }

    // 5. Explicit Host Leave from UI -> Releases local camera/mic, closes PCs, navigates cleanly, keeps room open for Student
    await pageHost.locator('button[aria-label="Leave"], button[aria-label="خروج از اتاق"]').first().click();
    await pageHost.waitForTimeout(900);

    const hostAfterLeave = await pageHost.evaluate(() => {
      const p = (window as any).__vornProbe;
      return {
        path: window.location.pathname,
        liveVideo: p.videoTracks.filter((t: MediaStreamTrack) => t.readyState === 'live').length,
        liveAudio: p.audioTracks.filter((t: MediaStreamTrack) => t.readyState === 'live').length,
        openPcs: p.pcs.filter((pc: RTCPeerConnection) => pc.connectionState !== 'closed').length,
      };
    });
    assert.ok(!hostAfterLeave.path.startsWith(`/room/${sessionId}`), 'Host must exit the room route on Leave');
    assert.equal(hostAfterLeave.liveVideo, 0, 'All host camera tracks must end on explicit leave');
    assert.equal(hostAfterLeave.liveAudio, 0, 'All host mic tracks must end on explicit leave');
    assert.equal(hostAfterLeave.openPcs, 0, 'All host RTCPeerConnections must close on explicit leave');

    // Verify Student remained inside room cleanly after Host left
    await pageStudent.locator('button[aria-label="Leave"], button[aria-label="خروج از اتاق"]').first().waitFor({ state: 'visible', timeout: 5000 });

    console.log('[room-lifecycle-layout.test] Viewport & Runtime Metrics:', JSON.stringify(perfSamples));
    assert.equal(pageErrors.length, 0, `Unexpected browser page errors: ${pageErrors.join('; ')}`);
  } finally {
    await ctxHost.close();
    await ctxStudent.close();
    await browser.close();
  }
});
