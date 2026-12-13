import crypto from 'node:crypto';
import net from 'node:net';

const MAGIC_COOKIE = 0x2112a442;
const REALM = 'vornroom-test';
const NONCE = 'vorn-test-nonce-1';

interface RelayAllocation {
  relayPort: number;
  socket: net.Socket;
  key: Buffer | null;
  channelToPeerPort: Map<number, number>;
  peerPortToChannel: Map<number, number>;
}

function pad4(n: number): number {
  return (n + 3) & ~3;
}

function encodeXorAddr(attrType: number, ip: string, port: number): Buffer {
  const parts = ip.split('.').map(Number);
  const ipInt = (((parts[0] || 127) << 24) | ((parts[1] || 0) << 16) | ((parts[2] || 0) << 8) | (parts[3] || 1)) >>> 0;
  const val = Buffer.alloc(8);
  val.writeUInt8(0, 0);
  val.writeUInt8(0x01, 1); // IPv4
  val.writeUInt16BE(port ^ (MAGIC_COOKIE >>> 16), 2);
  val.writeUInt32BE((ipInt ^ MAGIC_COOKIE) >>> 0, 4);
  return encodeAttr(attrType, val);
}

function decodeXorAddr(val: Buffer): { ip: string; port: number } | null {
  if (val.length < 8 || val.readUInt8(1) !== 0x01) return null;
  const port = val.readUInt16BE(2) ^ (MAGIC_COOKIE >>> 16);
  const ipInt = (val.readUInt32BE(4) ^ MAGIC_COOKIE) >>> 0;
  const ip = `${(ipInt >>> 24) & 0xff}.${(ipInt >>> 16) & 0xff}.${(ipInt >>> 8) & 0xff}.${ipInt & 0xff}`;
  return { ip, port };
}

function encodeAttr(type: number, value: Buffer): Buffer {
  const paddedLen = pad4(value.length);
  const buf = Buffer.alloc(4 + paddedLen);
  buf.writeUInt16BE(type, 0);
  buf.writeUInt16BE(value.length, 2);
  value.copy(buf, 4);
  return buf;
}

function parseAttributes(body: Buffer): Map<number, Buffer> {
  const attrs = new Map<number, Buffer>();
  let off = 0;
  while (off + 4 <= body.length) {
    const type = body.readUInt16BE(off);
    const len = body.readUInt16BE(off + 2);
    if (off + 4 + len > body.length) break;
    attrs.set(type, body.subarray(off + 4, off + 4 + len));
    off += 4 + pad4(len);
  }
  return attrs;
}

function buildStunMessage(msgType: number, txId: Buffer, attrs: Buffer[], integrityKey: Buffer | null): Buffer {
  const bodyBeforeIntegrity = Buffer.concat(attrs);
  if (!integrityKey) {
    const hdr = Buffer.alloc(20);
    hdr.writeUInt16BE(msgType, 0);
    hdr.writeUInt16BE(bodyBeforeIntegrity.length, 2);
    hdr.writeUInt32BE(MAGIC_COOKIE, 4);
    txId.copy(hdr, 8);
    return Buffer.concat([hdr, bodyBeforeIntegrity]);
  }
  const hdrForHmac = Buffer.alloc(20);
  hdrForHmac.writeUInt16BE(msgType, 0);
  hdrForHmac.writeUInt16BE(bodyBeforeIntegrity.length + 24, 2);
  hdrForHmac.writeUInt32BE(MAGIC_COOKIE, 4);
  txId.copy(hdrForHmac, 8);
  const hmac = crypto
    .createHmac('sha1', integrityKey)
    .update(Buffer.concat([hdrForHmac, bodyBeforeIntegrity]))
    .digest();
  const integrityAttr = encodeAttr(0x0008, hmac);
  return Buffer.concat([hdrForHmac, bodyBeforeIntegrity, integrityAttr]);
}

function encodeChannelData(channel: number, payload: Buffer): Buffer {
  const total = pad4(4 + payload.length);
  const buf = Buffer.alloc(total);
  buf.writeUInt16BE(channel, 0);
  buf.writeUInt16BE(payload.length, 2);
  payload.copy(buf, 4);
  return buf;
}

export async function startTestTurnTcpServer(username: string, password: string): Promise<{
  port: number;
  url: string;
  close: () => Promise<void>;
}> {
  const expectedKey = crypto.createHash('md5').update(`${username}:${REALM}:${password}`).digest();
  let nextRelayPort = 49152;
  const allocationsByPort = new Map<number, RelayAllocation>();
  const activeSockets = new Set<net.Socket>();

  const deliverToPeer = (fromPort: number, toPort: number, payload: Buffer) => {
    const dest = allocationsByPort.get(toPort);
    if (!dest || dest.socket.destroyed) return;
    const ch = dest.peerPortToChannel.get(fromPort);
    if (ch !== undefined) {
      dest.socket.write(encodeChannelData(ch, payload));
    } else {
      const txId = crypto.randomBytes(12);
      const msg = buildStunMessage(
        0x0017, // Data Indication
        txId,
        [encodeXorAddr(0x0012, '127.0.0.1', fromPort), encodeAttr(0x0013, payload)],
        null,
      );
      dest.socket.write(msg);
    }
  };

  const server = net.createServer((socket) => {
    activeSockets.add(socket);
    let buf = Buffer.alloc(0);
    let alloc: RelayAllocation | null = null;

    const cleanup = () => {
      activeSockets.delete(socket);
      if (alloc) {
        allocationsByPort.delete(alloc.relayPort);
        alloc = null;
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const firstU16 = buf.readUInt16BE(0);
        // ChannelData: top 2 bits == 01 (0x4000..0x7FFF)
        if ((firstU16 & 0xc000) === 0x4000) {
          const dataLen = buf.readUInt16BE(2);
          const frameLen = pad4(4 + dataLen);
          if (buf.length < frameLen) break;
          const payload = Buffer.from(buf.subarray(4, 4 + dataLen));
          buf = buf.subarray(frameLen);
          if (alloc) {
            const peerPort = alloc.channelToPeerPort.get(firstU16);
            if (peerPort !== undefined) {
              deliverToPeer(alloc.relayPort, peerPort, payload);
            }
          }
          continue;
        }

        // STUN/TURN message
        if (buf.length < 20) break;
        const msgLen = buf.readUInt16BE(2);
        const totalLen = 20 + msgLen;
        if (buf.length < totalLen) break;
        const packet = Buffer.from(buf.subarray(0, totalLen));
        buf = buf.subarray(totalLen);

        const msgType = packet.readUInt16BE(0);
        const txId = Buffer.from(packet.subarray(8, 20));
        const attrs = parseAttributes(packet.subarray(20));

        // STUN Binding (0x0001)
        if (msgType === 0x0001) {
          const resp = buildStunMessage(
            0x0101,
            txId,
            [encodeXorAddr(0x0020, '127.0.0.1', socket.remotePort || 50000)],
            null,
          );
          socket.write(resp);
          continue;
        }

        // TURN Allocate (0x0003)
        if (msgType === 0x0003) {
          const hasAuth = attrs.has(0x0006) && attrs.has(0x0008); // USERNAME + MESSAGE-INTEGRITY
          if (!hasAuth) {
            const errCode = Buffer.concat([Buffer.from([0x00, 0x00, 0x04, 0x01]), Buffer.from('Unauthorized')]);
            const resp = buildStunMessage(
              0x0113,
              txId,
              [
                encodeAttr(0x0009, errCode),
                encodeAttr(0x0014, Buffer.from(REALM)),
                encodeAttr(0x0015, Buffer.from(NONCE)),
              ],
              null,
            );
            socket.write(resp);
            continue;
          }
          if (!alloc) {
            const relayPort = nextRelayPort++;
            if (nextRelayPort > 65000) nextRelayPort = 49152;
            alloc = {
              relayPort,
              socket,
              key: expectedKey,
              channelToPeerPort: new Map(),
              peerPortToChannel: new Map(),
            };
            allocationsByPort.set(relayPort, alloc);
          }
          const life = Buffer.alloc(4);
          life.writeUInt32BE(600, 0);
          const resp = buildStunMessage(
            0x0103,
            txId,
            [
              encodeXorAddr(0x0016, '127.0.0.1', alloc.relayPort),
              encodeAttr(0x000d, life),
              encodeXorAddr(0x0020, '127.0.0.1', socket.remotePort || 50000),
            ],
            expectedKey,
          );
          socket.write(resp);
          continue;
        }

        // TURN Refresh (0x0004)
        if (msgType === 0x0004) {
          const life = Buffer.alloc(4);
          life.writeUInt32BE(600, 0);
          socket.write(buildStunMessage(0x0104, txId, [encodeAttr(0x000d, life)], expectedKey));
          continue;
        }

        // TURN CreatePermission (0x0008)
        if (msgType === 0x0008) {
          socket.write(buildStunMessage(0x0108, txId, [], expectedKey));
          continue;
        }

        // TURN ChannelBind (0x0009)
        if (msgType === 0x0009) {
          const chBuf = attrs.get(0x000c);
          const peerBuf = attrs.get(0x0012);
          if (alloc && chBuf && chBuf.length >= 2 && peerBuf) {
            const chNum = chBuf.readUInt16BE(0);
            const peer = decodeXorAddr(peerBuf);
            if (peer) {
              alloc.channelToPeerPort.set(chNum, peer.port);
              alloc.peerPortToChannel.set(peer.port, chNum);
            }
          }
          socket.write(buildStunMessage(0x0109, txId, [], expectedKey));
          continue;
        }

        // TURN Send Indication (0x0016)
        if (msgType === 0x0016 && alloc) {
          const peerBuf = attrs.get(0x0012);
          const dataBuf = attrs.get(0x0013);
          if (peerBuf && dataBuf) {
            const peer = decodeXorAddr(peerBuf);
            if (peer) {
              deliverToPeer(alloc.relayPort, peer.port, Buffer.from(dataBuf));
            }
          }
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr !== 'object') {
    throw new Error('Failed to bind test TURN TCP server');
  }

  return {
    port: addr.port,
    url: `turn:127.0.0.1:${addr.port}?transport=tcp`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of activeSockets) {
          try {
            s.destroy();
          } catch {
            // ignore
          }
        }
        server.close(() => resolve());
      }),
  };
}
