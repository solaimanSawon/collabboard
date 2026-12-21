'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.get('/health', (req, res) => res.json({ ok: true, service: 'collabboard', rooms: rooms.size }));

const USER_COLORS = ['#9db4a8', '#a8b4c4', '#c4b49d', '#b49da8', '#9db8c4', '#b8c49d', '#c49d9d', '#a89dc4'];
const rooms = new Map();

function getRoom(code) {
  if (!rooms.has(code)) {
    rooms.set(code, { items: [], stickies: [], chat: [], users: new Map() });
  }
  return rooms.get(code);
}
function presence(room) {
  return [...room.users.entries()].map(([id, u]) => ({ id, name: u.name, color: u.color }));
}
const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

io.on('connection', (socket) => {
  let roomCode = null;
  let user = null;

  socket.on('join', ({ room, name } = {}, ack) => {
    roomCode = cleanCode(room);
    if (!roomCode) return ack && ack({ error: 'Room code required' });
    const r = getRoom(roomCode);
    user = {
      name: String(name || 'Guest').slice(0, 30),
      color: USER_COLORS[r.users.size % USER_COLORS.length],
    };
    r.users.set(socket.id, user);
    socket.join(roomCode);
    const state = {
      items: r.items, stickies: r.stickies, chat: r.chat.slice(-100),
      users: presence(r), you: { id: socket.id, ...user },
    };
    if (ack) ack(state);
    socket.to(roomCode).emit('presence', presence(r));
    socket.to(roomCode).emit('system', `${user.name} joined the board`);
  });

  const guard = (fn) => (...args) => { if (roomCode && user) fn(getRoom(roomCode), ...args); };

  // Live segment while drawing (not stored)
  socket.on('draw:segment', guard((r, seg) => {
    socket.to(roomCode).emit('draw:segment', seg);
  }));

  // Finished item: stroke | rect | circle | line | text
  socket.on('item:add', guard((r, item) => {
    if (!item || !item.id || !item.type) return;
    item.author = socket.id;
    r.items.push(item);
    if (r.items.length > 5000) r.items.splice(0, r.items.length - 5000);
    socket.to(roomCode).emit('item:add', item);
  }));

  socket.on('item:remove', guard((r, id) => {
    const idx = r.items.findIndex((i) => i.id === id && i.author === socket.id);
    if (idx === -1) return;
    r.items.splice(idx, 1);
    io.to(roomCode).emit('item:remove', id);
  }));

  socket.on('board:clear', guard((r) => {
    r.items = [];
    r.stickies = [];
    io.to(roomCode).emit('board:clear');
    io.to(roomCode).emit('system', `${user.name} cleared the board`);
  }));

  socket.on('sticky:add', guard((r, sticky) => {
    if (!sticky || !sticky.id) return;
    sticky.author = socket.id;
    r.stickies.push(sticky);
    socket.to(roomCode).emit('sticky:add', sticky);
  }));
  socket.on('sticky:update', guard((r, sticky) => {
    const idx = r.stickies.findIndex((s) => s.id === sticky.id);
    if (idx === -1) return;
    r.stickies[idx] = { ...r.stickies[idx], ...sticky };
    socket.to(roomCode).emit('sticky:update', r.stickies[idx]);
  }));
  socket.on('sticky:remove', guard((r, id) => {
    r.stickies = r.stickies.filter((s) => s.id !== id);
    io.to(roomCode).emit('sticky:remove', id);
  }));

  socket.on('cursor', guard((r, pos) => {
    socket.to(roomCode).emit('cursor', { id: socket.id, name: user.name, color: user.color, x: pos.x, y: pos.y });
  }));

  socket.on('chat', guard((r, text) => {
    const msg = {
      id: `${Date.now()}-${socket.id}`,
      name: user.name, color: user.color,
      text: String(text || '').slice(0, 500), at: Date.now(),
    };
    if (!msg.text.trim()) return;
    r.chat.push(msg);
    if (r.chat.length > 300) r.chat.splice(0, r.chat.length - 300);
    io.to(roomCode).emit('chat', msg);
  }));

  socket.on('typing', guard((r, isTyping) => {
    socket.to(roomCode).emit('typing', { id: socket.id, name: user.name, isTyping: Boolean(isTyping) });
  }));

  socket.on('disconnect', () => {
    if (!roomCode) return;
    const r = rooms.get(roomCode);
    if (!r) return;
    r.users.delete(socket.id);
    socket.to(roomCode).emit('presence', presence(r));
    socket.to(roomCode).emit('cursor:leave', socket.id);
    if (user) socket.to(roomCode).emit('system', `${user.name} left`);
    if (r.users.size === 0) {
      // Keep board for a while so refresh/rejoin keeps state; drop after 30 min idle.
      setTimeout(() => {
        const cur = rooms.get(roomCode);
        if (cur && cur.users.size === 0) rooms.delete(roomCode);
      }, 30 * 60 * 1000).unref();
    }
  });
});

const dist = path.join(__dirname, '..', 'dist');
app.use(express.static(dist));
app.use((req, res) => res.sendFile(path.join(dist, 'index.html')));

if (require.main === module) {
  server.listen(PORT, () => console.log(`CollabBoard চলছে: http://localhost:${PORT}`));
}
module.exports = { app, server };
