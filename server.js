import { WebSocketServer, WebSocket } from "ws";
import crypto from "crypto";

// Attach WebSocketServer on path "/ws/party" to your existing HTTP server
const wss = new WebSocketServer({ server, path: "/ws/party" });

// Active party rooms: Map<roomId, { id, hostId, members: Map<clientId, Member>, playback }>
const partyRooms = new Map();

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return partyRooms.has(code) ? generateRoomCode() : code;
}

function safeSend(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastPartyState(room, eventType = "party_state") {
  if (!room) return;

  const membersList = Array.from(room.members.values()).map((m) => ({
    id: m.id,
    name: m.name || "Listener",
    photoURL: m.photoURL || "",
    isHost: m.id === room.hostId,
    canControl: m.id === room.hostId ? true : m.canControl !== false
  }));

  for (const member of room.members.values()) {
    safeSend(member.ws, {
      type: eventType,
      clientId: member.id,
      roomId: room.id,
      hostId: room.hostId,
      canControl: member.id === room.hostId ? true : member.canControl !== false,
      members: membersList,
      playback: room.playback || null
    });
  }
}

function removeClientFromRoom(clientId, roomId) {
  if (!roomId) return;
  const room = partyRooms.get(roomId);
  if (!room) return;

  room.members.delete(clientId);

  if (room.members.size === 0) {
    partyRooms.delete(roomId);
    return;
  }

  // If the Party Leader left, promote the next connected listener to Host
  if (room.hostId === clientId) {
    const nextHost = room.members.values().next().value;
    if (nextHost) {
      room.hostId = nextHost.id;
      nextHost.canControl = true;
    }
  }

  broadcastPartyState(room, "party_state");
}

wss.on("connection", (ws) => {
  const clientId = crypto.randomBytes(6).toString("hex");
  let currentRoomId = null;
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (raw) => {
    let msg = null;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    // 1. Heartbeat ping from party-sync.js
    if (msg.type === "ping") {
      ws.isAlive = true;
      safeSend(ws, { type: "pong", ts: Date.now() });
      return;
    }

    // 2. Create New Listen Party
    if (msg.type === "create") {
      if (currentRoomId) removeClientFromRoom(clientId, currentRoomId);

      const roomId = generateRoomCode();
      const room = {
        id: roomId,
        hostId: clientId,
        members: new Map(),
        playback: null
      };

      room.members.set(clientId, {
        id: clientId,
        ws,
        name: String(msg.name || "Host").slice(0, 40),
        photoURL: String(msg.photoURL || "").slice(0, 500),
        canControl: true
      });

      partyRooms.set(roomId, room);
      currentRoomId = roomId;

      broadcastPartyState(room, "created");
      return;
    }

    // 3. Join Existing Listen Party
    if (msg.type === "join") {
      const targetCode = String(msg.roomId || "").trim().toUpperCase();
      const room = partyRooms.get(targetCode);

      if (!room) {
        safeSend(ws, { type: "error", message: `Room "${targetCode}" not found or expired.` });
        return;
      }

      if (currentRoomId && currentRoomId !== targetCode) {
        removeClientFromRoom(clientId, currentRoomId);
      }

      room.members.set(clientId, {
        id: clientId,
        ws,
        name: String(msg.name || "Listener").slice(0, 40),
        photoURL: String(msg.photoURL || "").slice(0, 500),
        canControl: true
      });

      currentRoomId = targetCode;
      broadcastPartyState(room, "joined");
      return;
    }

    // 4. Playback Sync Control (play / pause / seek / setQueue)
    if (msg.type === "control") {
      const room = partyRooms.get(currentRoomId || msg.roomId);
      if (!room) return;

      const sender = room.members.get(clientId);
      if (!sender) return;

      const isHost = room.hostId === clientId;
      if (!isHost && sender.canControl === false) {
        safeSend(ws, { type: "error", message: "Party Leader has disabled your playback control." });
        return;
      }

      const incoming = msg.data || {};
      const prev = room.playback || {};

      room.playback = {
        ...prev,
        ...incoming,
        track: incoming.track || prev.track || null,
        queue: Array.isArray(incoming.queue) ? incoming.queue : prev.queue || [],
        isPlaying: typeof incoming.isPlaying === "boolean" ? incoming.isPlaying : prev.isPlaying,
        positionMs: typeof incoming.positionMs === "number" ? incoming.positionMs : prev.positionMs || 0,
        updatedAt: Date.now()
      };

      broadcastPartyState(room, "party_state");
      return;
    }

    // 5. Party Leader Only: Remove Control / Allow Control for a Member
    if (msg.type === "set_member_control") {
      const room = partyRooms.get(currentRoomId || msg.roomId);
      if (!room || room.hostId !== clientId) return;

      const target = room.members.get(msg.targetId);
      if (!target || target.id === room.hostId) return;

      target.canControl = Boolean(msg.canControl);
      safeSend(target.ws, {
        type: "control_permission",
        canControl: target.canControl
      });

      broadcastPartyState(room, "party_state");
      return;
    }

    // 6. Party Leader Only: Kick Member from Party
    if (msg.type === "kick_member") {
      const room = partyRooms.get(currentRoomId || msg.roomId);
      if (!room || room.hostId !== clientId) return;

      const target = room.members.get(msg.targetId);
      if (!target || target.id === room.hostId) return;

      safeSend(target.ws, {
        type: "kicked",
        reason: "Party Leader removed you from the party."
      });

      room.members.delete(msg.targetId);
      broadcastPartyState(room, "party_state");
      return;
    }

    // 7. Leave Party
    if (msg.type === "leave") {
      removeClientFromRoom(clientId, currentRoomId || msg.roomId);
      currentRoomId = null;
    }
  });

  ws.on("close", () => {
    if (currentRoomId) {
      removeClientFromRoom(clientId, currentRoomId);
      currentRoomId = null;
    }
  });
});

// Clean up stale/disconnected sockets every 30 seconds
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);
