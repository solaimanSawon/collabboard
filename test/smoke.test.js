'use strict';
const { spawn } = require('child_process');
const { io } = require('socket.io-client');

const PORT = 3217;
const BASE = `http://localhost:${PORT}`;
let passed = 0;
let failed = 0;
function check(name, ok) {
  if (ok) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}`); }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function once(socket, event, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting ${event}`)), timeout);
    socket.once(event, (data) => { clearTimeout(t); resolve(data); });
  });
}

async function main() {
  const server = spawn('node', ['server/index.js'], {
    cwd: require('path').join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT) },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 40; i += 1) {
      try {
        const res = await fetch(`${BASE}/health`);
        if (res.ok) break;
      } catch { /* not up yet */ }
      await wait(250);
    }
    const health = await (await fetch(`${BASE}/health`)).json();
    check('health endpoint', health.ok === true && health.service === 'collabboard');
    const home = await (await fetch(`${BASE}/`)).text();
    check('homepage serves', home.includes('CollabBoard'));

    const a = io(BASE, { transports: ['websocket'] });
    const b = io(BASE, { transports: ['websocket'] });
    await Promise.all([once(a, 'connect'), once(b, 'connect')]);
    check('two clients connect', a.connected && b.connected);

    const stateA = await new Promise((res) => a.emit('join', { room: 'TEST42', name: 'Alice' }, res));
    check('alice joins room', stateA.you.name === 'Alice' && stateA.users.length === 1);
    const presenceP = once(a, 'presence');
    const stateB = await new Promise((res) => b.emit('join', { room: 'TEST42', name: 'Bob' }, res));
    check('bob joins room', stateB.users.length === 2);
    const presence = await presenceP;
    check('alice sees presence update', presence.length === 2);

    const itemP = once(b, 'item:add');
    a.emit('item:add', {
      id: 'stroke-1', type: 'stroke', tool: 'pen', color: '#9db4a8', size: 3,
      points: [{ x: 10, y: 10 }, { x: 60, y: 80 }],
    });
    const item = await itemP;
    check('bob receives alice stroke', item.id === 'stroke-1' && item.points.length === 2);

    const segP = once(b, 'draw:segment');
    a.emit('draw:segment', { from: { x: 1, y: 1 }, to: { x: 5, y: 5 }, color: '#fff', size: 3, tool: 'pen' });
    const seg = await segP;
    check('bob receives live segment', seg.to.x === 5);

    const stickyP = once(b, 'sticky:add');
    a.emit('sticky:add', { id: 'note-1', x: 100, y: 100, text: 'hello', color: '#2a2f2b' });
    const sticky = await stickyP;
    check('bob receives sticky note', sticky.text === 'hello');

    const chatP = once(b, 'chat');
    a.emit('chat', 'হ্যালো বোর্ড!');
    const chat = await chatP;
    check('bob receives chat', chat.name === 'Alice' && chat.text.includes('হ্যালো'));

    const cursorP = once(b, 'cursor');
    a.emit('cursor', { x: 500, y: 300 });
    const cursor = await cursorP;
    check('bob receives cursor', cursor.name === 'Alice' && cursor.x === 500);

    // Late joiner gets full state
    const c = io(BASE, { transports: ['websocket'] });
    await once(c, 'connect');
    const stateC = await new Promise((res) => c.emit('join', { room: 'TEST42', name: 'Carol' }, res));
    check('late joiner gets board state',
      stateC.items.length === 1 && stateC.stickies.length === 1 && stateC.chat.length === 1);

    // Undo only own items: bob cannot remove alice's stroke
    b.emit('item:remove', 'stroke-1');
    await wait(300);
    const d = io(BASE, { transports: ['websocket'] });
    await once(d, 'connect');
    const stateD = await new Promise((res) => d.emit('join', { room: 'TEST42', name: 'Dave' }, res));
    check('others cannot undo my stroke', stateD.items.length === 1);

    const removeP = once(b, 'item:remove');
    a.emit('item:remove', 'stroke-1');
    const removedId = await removeP;
    check('alice undoes own stroke', removedId === 'stroke-1');

    a.disconnect(); b.disconnect(); c.disconnect(); d.disconnect();
  } finally {
    server.kill();
  }
  console.log(failed === 0 ? `\nসব পরীক্ষা পাস (${passed})।` : `\n${failed}টি পরীক্ষা ব্যর্থ।`);
  process.exit(failed === 0 ? 0 : 1);
}
main().catch((err) => { console.error(err); process.exit(1); });
