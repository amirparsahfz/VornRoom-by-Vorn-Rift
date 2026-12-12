import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket from 'ws';

const BASE_URL = 'http://127.0.0.1:3000';
const WS_URL = 'ws://127.0.0.1:3000/ws';

interface WsEvent {
  event: string;
  payload: Record<string, unknown>;
}

function connectWsClient(roomToken: string) {
  return new Promise<{
    ws: WebSocket;
    events: WsEvent[];
    send: (event: string, payload?: Record<string, unknown>) => void;
    waitFor: (predicate: (ev: WsEvent) => boolean, timeoutMs?: number, label?: string) => Promise<WsEvent>;
    close: () => Promise<void>;
  }>((resolve, reject) => {
    const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(roomToken)}`);
    const events: WsEvent[] = [];
    const waiters: Array<{ predicate: (ev: WsEvent) => boolean; res: (ev: WsEvent) => void; rej: (err: Error) => void }> = [];

    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString()) as WsEvent;
      events.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        if (waiters[i].predicate(parsed)) {
          const w = waiters.splice(i, 1)[0];
          w.res(parsed);
        }
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        events,
        send: (event, payload = {}) => {
          ws.send(JSON.stringify({ event, payload }));
        },
        waitFor: (predicate: (ev: WsEvent) => boolean, timeoutMs = 4000, label = 'WS event') => {
          const existing = events.find(predicate);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const idx = waiters.findIndex((w) => w.res === res);
              if (idx >= 0) waiters.splice(idx, 1);
              rej(new Error(`Timed out waiting for ${label}. Received: ${JSON.stringify(events.map((e) => e.event))}`));
            }, timeoutMs);
            waiters.push({
              predicate,
              res: (ev) => {
                clearTimeout(timer);
                res(ev);
              },
              rej,
            });
          });
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) {
              res();
              return;
            }
            ws.once('close', () => res());
            ws.close();
          }),
      });
    });

    ws.on('error', (err) => reject(err));
  });
}

test('Independent View & Presenter Follow Mode multi-client real-time & persistence flow', async () => {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const regResp = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: `presenter_${unique}`,
      email: `presenter_${unique}@example.com`,
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
      displayName: 'Host Presenter',
    }),
  });
  assert.equal(regResp.status, 201, 'Presenter registration should succeed');
  const setCookie = regResp.headers.get('set-cookie') || '';
  const sessionCookie = setCookie.split(';')[0];
  assert.ok(sessionCookie, 'Session cookie should be issued');

  const orgResp = await fetch(`${BASE_URL}/api/orgs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
    body: JSON.stringify({
      name: `Test Academy ${unique}`,
      workspaceType: 'personal',
    }),
  });
  assert.equal(orgResp.status, 201, 'Organization creation should succeed');
  const orgData = (await orgResp.json()) as { organization: { id: string } };
  const orgId = orgData.organization?.id;
  assert.ok(orgId, 'Personal organization should be created');

  // Create live session
  const sessResp = await fetch(`${BASE_URL}/api/orgs/${orgId}/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
    body: JSON.stringify({
      title: 'Follow Mode Integration Test',
      template: 'class',
      joinPolicy: 'open_link',
      guestEnabled: true,
    }),
  });
  assert.equal(sessResp.status, 201, 'Session creation should succeed');
  const sessData = (await sessResp.json()) as { session: { id: string } };
  const sessionId = sessData.session.id;

  // Join Presenter (authenticated host), Participant A (guest), Participant B (guest)
  const presenterJoin = await fetch(`${BASE_URL}/api/rooms/${sessionId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
    body: JSON.stringify({ displayName: 'Host Presenter' }),
  });
  assert.equal(presenterJoin.status, 200);
  const presenterJoinData = (await presenterJoin.json()) as { roomToken: string };

  const partAJoin = await fetch(`${BASE_URL}/api/rooms/${sessionId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'Participant A' }),
  });
  assert.equal(partAJoin.status, 200);
  const partAJoinData = (await partAJoin.json()) as { roomToken: string };

  const partBJoin = await fetch(`${BASE_URL}/api/rooms/${sessionId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: 'Participant B' }),
  });
  assert.equal(partBJoin.status, 200);
  const partBJoinData = (await partBJoin.json()) as { roomToken: string };

  // Upload two valid minimal PDFs
  const uploadPdf = async (name: string) => {
    const fd = new FormData();
    const pdfBlob = new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'], { type: 'application/pdf' });
    fd.append('file', pdfBlob, name);
    fd.append('visibility', 'room_shared');
    fd.append('allowDownload', 'true');
    const r = await fetch(`${BASE_URL}/api/rooms/${sessionId}/files`, {
      method: 'POST',
      headers: { 'x-room-token': presenterJoinData.roomToken },
      body: fd,
    });
    assert.equal(r.status, 201, `Uploading ${name} should succeed`);
    const d = (await r.json()) as { asset: { id: string } };
    return d.asset.id;
  };

  const pdf1Id = await uploadPdf('lesson-1.pdf');
  const pdf2Id = await uploadPdf('lesson-2.pdf');

  // Connect all 3 WS clients simultaneously and wait for initial presentation:state handshake
  const presenterWs = await connectWsClient(presenterJoinData.roomToken);
  const partAWs = await connectWsClient(partAJoinData.roomToken);
  const partBWs = await connectWsClient(partBJoinData.roomToken);
  await Promise.all([
    presenterWs.waitFor((e) => e.event === 'presentation:state', 4000, 'presenter init'),
    partAWs.waitFor((e) => e.event === 'presentation:state', 4000, 'partA init'),
    partBWs.waitFor((e) => e.event === 'presentation:state', 4000, 'partB init'),
  ]);

  try {
    // 1. Presenter opens PDF 1
    presenterWs.send('presentation:open', { assetId: pdf1Id });
    const openedB = await partBWs.waitFor((e) => e.event === 'presentation:changed' && e.payload.assetId === pdf1Id, 4000, 'openedB');
    assert.equal(openedB.payload.pageIndex, 0);
    assert.equal((openedB.payload.view as Record<string, unknown>)['fitMode'], 'fit-page');

    // 2. Presenter navigates to page 3 (index 2) and sets custom 150% zoom + scrolled viewport
    presenterWs.send('presentation:page', {
      assetId: pdf1Id,
      pageIndex: 2,
      zoom: 1.5,
      fitMode: 'custom',
      viewportX: 0.2,
      viewportY: 0.6,
    });
    const pageB = await partBWs.waitFor((e) => e.event === 'presentation:page' && e.payload.pageIndex === 2);
    assert.equal((pageB.payload.view as Record<string, unknown>)['zoom'], 1.5);
    assert.equal((pageB.payload.view as Record<string, unknown>)['viewportY'], 0.6);

    // 3. Presenter updates viewport/zoom slightly
    presenterWs.send('presentation:view', {
      assetId: pdf1Id,
      pageIndex: 2,
      zoom: 1.5,
      fitMode: 'custom',
      viewportX: 0.35,
      viewportY: 0.75,
    });
    const viewB = await partBWs.waitFor(
      (e) => e.event === 'presentation:view' && e.payload.viewportX === 0.35 && e.payload.viewportY === 0.75,
    );
    assert.equal(viewB.payload.pageIndex, 2);
    assert.equal(viewB.payload.zoom, 1.5);

    // 4. Verify non-presenter participant CANNOT overwrite shared presenter view (role guard)
    partAWs.send('presentation:view', {
      assetId: pdf1Id,
      pageIndex: 7,
      zoom: 2.5,
      fitMode: 'custom',
      viewportX: 0.9,
      viewportY: 0.9,
    });
    partAWs.send('presentation:page', { assetId: pdf1Id, pageIndex: 7 });
    await new Promise((r) => setTimeout(r, 150));

    // Check authoritative REST state was NOT polluted by Participant A
    const stateCheck1 = await fetch(`${BASE_URL}/api/rooms/${sessionId}/state`, {
      headers: { 'x-room-token': partBJoinData.roomToken },
    });
    assert.equal(stateCheck1.status, 200);
    const stateJson1 = (await stateCheck1.json()) as {
      session: { activeDocumentAssetId: string; activeDocumentPage: number; activeDocumentView: Record<string, unknown> };
    };
    assert.equal(stateJson1.session.activeDocumentAssetId, pdf1Id);
    assert.equal(stateJson1.session.activeDocumentPage, 2);
    assert.equal(stateJson1.session.activeDocumentView.zoom, 1.5);
    assert.equal(stateJson1.session.activeDocumentView.viewportX, 0.35);
    assert.equal(stateJson1.session.activeDocumentView.viewportY, 0.75);

    // 5. Presenter draws global annotation on page 3 (index 2) while Participant A is logically on page 8
    const strokeId = `wb-test-${Date.now()}`;
    presenterWs.send('wb:op', {
      documentAssetId: pdf1Id,
      pageIndex: 2,
      objectId: strokeId,
      opType: 'add',
      data: {
        objectId: strokeId,
        tool: 'pen',
        color: '#502D55',
        strokeWidth: 3,
        points: [
          { x: 120, y: 200 },
          { x: 340, y: 260 },
        ],
      },
    });
    const opA = await partAWs.waitFor((e) => e.event === 'wb:op' && e.payload.objectId === strokeId);
    assert.equal(opA.payload.pageIndex, 2);
    assert.equal(opA.payload.documentAssetId, pdf1Id);

    // 6. Simulate Participant A network drop & reconnect — verify presentation:state & REST snapshot restore latest presenter view & annotation
    await partAWs.close();
    const partAReconnected = await connectWsClient(partAJoinData.roomToken);
    const restoredStateEv = await partAReconnected.waitFor((e) => e.event === 'presentation:state');
    assert.equal(restoredStateEv.payload.assetId, pdf1Id);
    assert.equal(restoredStateEv.payload.pageIndex, 2);
    assert.equal((restoredStateEv.payload.view as Record<string, unknown>)['zoom'], 1.5);
    assert.equal((restoredStateEv.payload.view as Record<string, unknown>)['viewportX'], 0.35);
    assert.equal((restoredStateEv.payload.view as Record<string, unknown>)['viewportY'], 0.75);

    const stateAfterReconnect = await fetch(`${BASE_URL}/api/rooms/${sessionId}/state`, {
      headers: { 'x-room-token': partAJoinData.roomToken },
    });
    const reconnectJson = (await stateAfterReconnect.json()) as {
      whiteboardOps: Array<{ objectId: string; pageIndex: number; documentAssetId: string }>;
    };
    assert.ok(
      reconnectJson.whiteboardOps.some((o) => o.objectId === strokeId && o.pageIndex === 2 && o.documentAssetId === pdf1Id),
      'Global annotation on page 3 must persist and be present after reconnect',
    );
    await partAReconnected.close();

    // 7. Presenter switches to Fit Width, then opens PDF 2, then closes presentation
    presenterWs.send('presentation:view', {
      assetId: pdf1Id,
      pageIndex: 2,
      zoom: 1,
      fitMode: 'fit-width',
      viewportX: 0,
      viewportY: 0.25,
    });
    const fitWidthEv = await partBWs.waitFor((e) => e.event === 'presentation:view' && e.payload.fitMode === 'fit-width');
    assert.equal(fitWidthEv.payload.viewportY, 0.25);

    presenterWs.send('presentation:open', { assetId: pdf2Id });
    const switchedEv = await partBWs.waitFor((e) => e.event === 'presentation:changed' && e.payload.assetId === pdf2Id);
    assert.equal(switchedEv.payload.pageIndex, 0);

    presenterWs.send('presentation:close', {});
    const closedEv = await partBWs.waitFor((e) => e.event === 'presentation:changed' && e.payload.assetId === null);
    assert.equal(closedEv.payload.view, null);
  } finally {
    await presenterWs.close();
    await partAWs.close();
    await partBWs.close();
  }
});
