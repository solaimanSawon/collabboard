import { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';

const W = 1600;
const H = 1000;
const PALETTE = ['#e4e4e7', '#9db4a8', '#a8b4c4', '#c4b49d', '#b49da8', '#c49d9d', '#8e8e97', '#5f7268'];
const STICKY_COLORS = ['#2a2f2b', '#2b2e35', '#332f28', '#31282e'];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const makeCode = () => Array.from({ length: 6 }, () =>
  'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');

function drawItem(ctx, item) {
  ctx.save();
  ctx.strokeStyle = item.color || '#e4e4e7';
  ctx.fillStyle = item.color || '#e4e4e7';
  ctx.lineWidth = item.size || 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (item.type === 'stroke') {
    if (item.tool === 'eraser') ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    item.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    if (item.points.length === 1) ctx.lineTo(item.points[0].x + 0.1, item.points[0].y + 0.1);
    ctx.stroke();
  } else if (item.type === 'rect') {
    ctx.strokeRect(item.x, item.y, item.w, item.h);
  } else if (item.type === 'circle') {
    ctx.beginPath();
    ctx.ellipse(item.x + item.w / 2, item.y + item.h / 2, Math.abs(item.w / 2), Math.abs(item.h / 2), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (item.type === 'line') {
    ctx.beginPath(); ctx.moveTo(item.x, item.y); ctx.lineTo(item.x2, item.y2); ctx.stroke();
  } else if (item.type === 'text') {
    ctx.font = `600 ${item.fontSize || 30}px 'Hind Siliguri', sans-serif`;
    ctx.fillText(item.text, item.x, item.y);
  }
  ctx.restore();
}

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const [screen, setScreen] = useState('landing');
  const [name, setName] = useState(localStorage.getItem('collab-name') || '');
  const [joinCode, setJoinCode] = useState(params.get('room') || '');
  const [room, setRoom] = useState('');
  const [recent, setRecent] = useState(() => {
    try { return JSON.parse(localStorage.getItem('collab-recent') || '[]'); } catch { return []; }
  });
  const [error, setError] = useState('');

  const enter = (code) => {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!name.trim()) return setError('আগে আপনার নাম লিখুন');
    if (clean.length < 4) return setError('সঠিক রুম কোড দিন');
    localStorage.setItem('collab-name', name.trim());
    const next = [clean, ...recent.filter((c) => c !== clean)].slice(0, 6);
    setRecent(next);
    localStorage.setItem('collab-recent', JSON.stringify(next));
    window.history.replaceState(null, '', `/?room=${clean}`);
    setRoom(clean);
    setScreen('board');
  };

  if (screen === 'board') {
    return <Board room={room} name={name.trim()} onLeave={() => {
      window.history.replaceState(null, '', '/');
      setScreen('landing');
    }} />;
  }

  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="logo">collab<span>board</span><i>_</i></div>
        <span className="mono muted">REAL-TIME WHITEBOARD</span>
      </header>
      <main className="landing-main">
        <p className="kicker mono">DRAW · PLAN · CHAT — TOGETHER, LIVE</p>
        <h1>একই বোর্ডে,<br />সবাই একসঙ্গে।</h1>
        <p className="landing-sub">
          Create a room, share the 6-character code, and sketch ideas together in
          real time — live cursors, sticky notes and chat included. No sign-up.
        </p>
        <div className="join-card">
          <label>আপনার নাম</label>
          <input value={name} onChange={(e) => setName(e.target.value)}
            placeholder="যেমন: আপনার নাম" maxLength={30} />
          <button className="btn big full" onClick={() => enter(makeCode())}>
            + নতুন রুম তৈরি করুন
          </button>
          <div className="or"><span>অথবা কোড দিয়ে যোগ দিন</span></div>
          <div className="join-row">
            <input className="code-input" value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="ABC123" maxLength={8}
              onKeyDown={(e) => e.key === 'Enter' && enter(joinCode)} />
            <button className="btn ghost" onClick={() => enter(joinCode)}>Join →</button>
          </div>
          {error && <p className="error">{error}</p>}
          {recent.length > 0 && (
            <div className="recent">
              <span className="mono muted">RECENT ROOMS</span>
              <div>
                {recent.map((c) => (
                  <button key={c} className="chip mono" onClick={() => enter(c)}>{c}</button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="landing-feats">
          {[['✏️', 'Live drawing', 'Pen, shapes, text and sticky notes — synced instantly.'],
            ['🖱️', 'Live cursors', 'See exactly where your teammates are pointing.'],
            ['💬', 'Built-in chat', 'Discuss beside the board, with typing indicators.'],
            ['⬇️', 'Export PNG', 'Download the finished board as an image.']]
            .map(([icon, title, body]) => (
              <div key={title} className="feat">
                <span>{icon}</span><h3>{title}</h3><p>{body}</p>
              </div>
            ))}
        </div>
      </main>
      <footer className="landing-foot mono">COLLABBOARD · SOCKET.IO REAL-TIME ENGINE</footer>
    </div>
  );
}

function Board({ room, name, onLeave }) {
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const socketRef = useRef(null);
  const itemsRef = useRef([]);
  const ownRef = useRef([]);
  const drawingRef = useRef(null);
  const lastCursorRef = useRef(0);

  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState(PALETTE[1]);
  const [size, setSize] = useState(3);
  const [users, setUsers] = useState([]);
  const [you, setYou] = useState(null);
  const [cursors, setCursors] = useState({});
  const [stickies, setStickies] = useState([]);
  const [chat, setChat] = useState([]);
  const [chatOpen, setChatOpen] = useState(true);
  const [msg, setMsg] = useState('');
  const [typingNames, setTypingNames] = useState({});
  const [connected, setConnected] = useState(false);
  const [copied, setCopied] = useState(false);
  const [textDraft, setTextDraft] = useState(null);
  const chatEndRef = useRef(null);
  const typingTimer = useRef(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = wrap.clientWidth;
    const ch = Math.round((cw * H) / W);
    if (canvas.width !== cw * dpr || canvas.height !== ch * dpr) {
      canvas.width = cw * dpr;
      canvas.height = ch * dpr;
      canvas.style.height = `${ch}px`;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform((cw * dpr) / W, 0, 0, (cw * dpr) / W, 0, 0);
    ctx.clearRect(0, 0, W, H);
    itemsRef.current.forEach((item) => drawItem(ctx, item));
    if (drawingRef.current?.preview) drawItem(ctx, drawingRef.current.preview);
  }, []);

  useEffect(() => {
    const socket = io();
    socketRef.current = socket;
    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join', { room, name }, (state) => {
        if (!state || state.error) return;
        itemsRef.current = state.items;
        setStickies(state.stickies);
        setChat(state.chat.map((m) => ({ ...m })));
        setUsers(state.users);
        setYou(state.you);
        redraw();
      });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('presence', setUsers);
    socket.on('item:add', (item) => { itemsRef.current.push(item); redraw(); });
    socket.on('item:remove', (id) => {
      itemsRef.current = itemsRef.current.filter((i) => i.id !== id);
      redraw();
    });
    socket.on('board:clear', () => { itemsRef.current = []; setStickies([]); redraw(); });
    socket.on('draw:segment', (seg) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      drawItem(ctx, {
        type: 'stroke', tool: seg.tool, color: seg.color, size: seg.size,
        points: [seg.from, seg.to],
      });
    });
    socket.on('sticky:add', (s) => setStickies((prev) => [...prev, s]));
    socket.on('sticky:update', (s) =>
      setStickies((prev) => prev.map((p) => (p.id === s.id ? s : p))));
    socket.on('sticky:remove', (id) =>
      setStickies((prev) => prev.filter((p) => p.id !== id)));
    socket.on('cursor', (c) => setCursors((prev) => ({ ...prev, [c.id]: c })));
    socket.on('cursor:leave', (id) => setCursors((prev) => {
      const next = { ...prev }; delete next[id]; return next;
    }));
    socket.on('chat', (m) => setChat((prev) => [...prev.slice(-150), m]));
    socket.on('system', (text) =>
      setChat((prev) => [...prev.slice(-150), { id: uid(), system: true, text }]));
    socket.on('typing', ({ id, name: n, isTyping }) => setTypingNames((prev) => {
      const next = { ...prev };
      if (isTyping) next[id] = n; else delete next[id];
      return next;
    }));
    const onResize = () => redraw();
    window.addEventListener('resize', onResize);
    return () => { window.removeEventListener('resize', onResize); socket.disconnect(); };
  }, [room, name, redraw]);

  useEffect(() => { redraw(); }, [stickies, redraw]);
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat, chatOpen]);

  const toBoard = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  };

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const p = toBoard(e);
    canvasRef.current.setPointerCapture(e.pointerId);
    if (tool === 'text') {
      setTextDraft({ x: p.x, y: p.y, value: '' });
      return;
    }
    if (tool === 'sticky') {
      const sticky = {
        id: uid(), x: p.x, y: p.y, text: '', color: STICKY_COLORS[0],
      };
      setStickies((prev) => [...prev, sticky]);
      socketRef.current.emit('sticky:add', sticky);
      setTool('pen');
      return;
    }
    drawingRef.current = {
      tool, color, size, start: p, last: p,
      points: [p], preview: null,
    };
  };

  const onPointerMove = (e) => {
    const p = toBoard(e);
    const now = Date.now();
    if (now - lastCursorRef.current > 50) {
      lastCursorRef.current = now;
      socketRef.current?.emit('cursor', p);
    }
    const d = drawingRef.current;
    if (!d) return;
    if (d.tool === 'pen' || d.tool === 'eraser') {
      const seg = { from: d.last, to: p, color: d.color, size: d.tool === 'eraser' ? d.size * 6 : d.size, tool: d.tool };
      socketRef.current.emit('draw:segment', seg);
      const ctx = canvasRef.current.getContext('2d');
      drawItem(ctx, { type: 'stroke', tool: seg.tool, color: seg.color, size: seg.size, points: [seg.from, seg.to] });
      d.points.push(p);
      d.last = p;
    } else {
      const base = { id: 'preview', color: d.color, size: d.size };
      if (d.tool === 'line') {
        d.preview = { ...base, type: 'line', x: d.start.x, y: d.start.y, x2: p.x, y2: p.y };
      } else {
        d.preview = {
          ...base, type: d.tool,
          x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y),
          w: Math.abs(p.x - d.start.x), h: Math.abs(p.y - d.start.y),
        };
      }
      redraw();
    }
  };

  const onPointerUp = () => {
    const d = drawingRef.current;
    if (!d) return;
    drawingRef.current = null;
    let item = null;
    if (d.tool === 'pen' || d.tool === 'eraser') {
      item = {
        id: uid(), type: 'stroke', tool: d.tool, color: d.color,
        size: d.tool === 'eraser' ? d.size * 6 : d.size, points: d.points,
      };
    } else if (d.preview) {
      item = { ...d.preview, id: uid() };
    }
    if (item) {
      itemsRef.current.push(item);
      ownRef.current.push(item.id);
      socketRef.current.emit('item:add', item);
    }
    redraw();
  };

  const undo = () => {
    const id = ownRef.current.pop();
    if (!id) return;
    itemsRef.current = itemsRef.current.filter((i) => i.id !== id);
    socketRef.current.emit('item:remove', id);
    redraw();
  };

  const clearBoard = () => {
    if (!window.confirm('পুরো বোর্ড মুছে ফেলবেন? সবার স্ক্রিন থেকে মুছে যাবে।')) return;
    socketRef.current.emit('board:clear');
  };

  const exportPng = () => {
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#101013';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    for (let x = 28; x < W; x += 28) {
      for (let y = 28; y < H; y += 28) {
        ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    itemsRef.current.forEach((item) => drawItem(ctx, item));
    stickies.forEach((s) => {
      ctx.fillStyle = s.color;
      ctx.strokeStyle = '#3a3a42';
      ctx.beginPath();
      ctx.roundRect(s.x, s.y, 220, 150, 10);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e4e4e7';
      ctx.font = "500 24px 'Hind Siliguri', sans-serif";
      const words = (s.text || '').split(/\s+/);
      let line = ''; let ly = s.y + 42;
      words.forEach((word) => {
        if (ctx.measureText(`${line} ${word}`).width > 188 && line) {
          ctx.fillText(line, s.x + 16, ly); ly += 32; line = word;
        } else line = line ? `${line} ${word}` : word;
      });
      if (line) ctx.fillText(line, s.x + 16, ly);
    });
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `collabboard-${room}.png`;
    a.click();
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?room=${room}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };

  const sendChat = () => {
    if (!msg.trim()) return;
    socketRef.current.emit('chat', msg.trim());
    socketRef.current.emit('typing', false);
    setMsg('');
  };

  const onMsgChange = (v) => {
    setMsg(v);
    socketRef.current?.emit('typing', v.length > 0);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => socketRef.current?.emit('typing', false), 1800);
  };

  const updateSticky = (s) => {
    setStickies((prev) => prev.map((p) => (p.id === s.id ? s : p)));
    socketRef.current.emit('sticky:update', s);
  };

  const typingList = Object.values(typingNames);

  return (
    <div className="board-page">
      <header className="board-top">
        <button className="logo-btn" onClick={onLeave}>collab<span>board</span><i>_</i></button>
        <span className="room-code mono">ROOM {room}</span>
        <span className={connected ? 'status on' : 'status off'}>
          <i />{connected ? 'Connected' : 'Reconnecting…'}
        </span>
        <div className="presence">
          {users.map((u) => (
            <span key={u.id} className="avatar" title={u.name}
              style={{ borderColor: u.color, color: u.color }}>
              {u.name.slice(0, 1).toUpperCase()}
            </span>
          ))}
          <span className="mono muted">{users.length} online</span>
        </div>
        <div className="top-actions">
          <button className="btn small ghost" onClick={copyLink}>{copied ? '✓ Copied' : '🔗 Share'}</button>
          <button className="btn small ghost" onClick={exportPng}>⬇ PNG</button>
          <button className="btn small ghost" onClick={() => setChatOpen(!chatOpen)}>
            💬 Chat
          </button>
        </div>
      </header>

      <div className="board-body">
        <aside className="toolbar">
          {[['pen', '✏️', 'Pen'], ['eraser', '🧽', 'Eraser'], ['rect', '▭', 'Rectangle'],
            ['circle', '◯', 'Circle'], ['line', '╱', 'Line'], ['text', 'T', 'Text'],
            ['sticky', '🗒️', 'Sticky note']]
            .map(([t, icon, label]) => (
              <button key={t} title={label}
                className={tool === t ? 'tool active' : 'tool'}
                onClick={() => setTool(t)}>{icon}</button>
            ))}
          <div className="tool-sep" />
          <div className="palette">
            {PALETTE.map((c) => (
              <button key={c} className={color === c ? 'swatch active' : 'swatch'}
                style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
            ))}
          </div>
          <label className="mono muted size-label">SIZE {size}</label>
          <input type="range" min="1" max="14" value={size}
            onChange={(e) => setSize(Number(e.target.value))} />
          <div className="tool-sep" />
          <button className="tool" title="Undo my last item" onClick={undo}>↩️</button>
          <button className="tool danger" title="Clear board" onClick={clearBoard}>🗑️</button>
        </aside>

        <main className="board-wrap" ref={wrapRef}>
          <canvas ref={canvasRef} className="board-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp} />
          {stickies.map((s) => (
            <Sticky key={s.id} sticky={s} wrapRef={wrapRef}
              onChange={updateSticky}
              onRemove={() => {
                setStickies((prev) => prev.filter((p) => p.id !== s.id));
                socketRef.current.emit('sticky:remove', s.id);
              }} />
          ))}
          {Object.values(cursors).map((c) => (
            <div key={c.id} className="remote-cursor"
              style={{
                left: `${(c.x / W) * 100}%`, top: `${(c.y / H) * 100}%`,
                color: c.color,
              }}>
              <span className="cursor-arrow">➤</span>
              <span className="cursor-name" style={{ background: c.color }}>{c.name}</span>
            </div>
          ))}
          {textDraft && (
            <input className="text-draft" autoFocus value={textDraft.value}
              style={{ left: `${(textDraft.x / W) * 100}%`, top: `${(textDraft.y / H) * 100}%`, color }}
              placeholder="লিখুন, Enter চাপুন"
              onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && textDraft.value.trim()) {
                  const item = {
                    id: uid(), type: 'text', text: textDraft.value.trim(),
                    x: textDraft.x, y: textDraft.y + 30, color, fontSize: 30,
                  };
                  itemsRef.current.push(item);
                  ownRef.current.push(item.id);
                  socketRef.current.emit('item:add', item);
                  setTextDraft(null);
                  redraw();
                }
                if (e.key === 'Escape') setTextDraft(null);
              }}
              onBlur={() => setTextDraft(null)} />
          )}
          <div className="board-hint mono">
            {you ? `YOU ARE ${you.name.toUpperCase()}` : 'CONNECTING…'} · SHARE CODE {room}
          </div>
        </main>

        {chatOpen && (
          <aside className="chat-panel">
            <div className="chat-head">
              <b>Chat</b>
              <span className="mono muted">{users.length} IN ROOM</span>
            </div>
            <div className="chat-list">
              {chat.map((m) => m.system ? (
                <p key={m.id} className="chat-system">{m.text}</p>
              ) : (
                <div key={m.id} className="chat-msg">
                  <b style={{ color: m.color }}>{m.name}</b>
                  <span>{m.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            {typingList.length > 0 && (
              <p className="typing">{typingList.join(', ')} লিখছেন…</p>
            )}
            <div className="chat-input">
              <input value={msg} onChange={(e) => onMsgChange(e.target.value)}
                placeholder="বার্তা লিখুন…"
                onKeyDown={(e) => e.key === 'Enter' && sendChat()} />
              <button className="btn small" onClick={sendChat}>➤</button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function Sticky({ sticky, wrapRef, onChange, onRemove }) {
  const dragRef = useRef(null);
  const scale = () => (wrapRef.current ? wrapRef.current.clientWidth / W : 1);

  const onHeaderDown = (e) => {
    e.preventDefault();
    dragRef.current = { dx: e.clientX / scale() - sticky.x, dy: e.clientY / scale() - sticky.y };
    const move = (ev) => {
      if (!dragRef.current) return;
      onChange({
        ...sticky,
        x: Math.max(0, Math.min(W - 220, ev.clientX / scale() - dragRef.current.dx)),
        y: Math.max(0, Math.min(H - 150, ev.clientY / scale() - dragRef.current.dy)),
      });
    };
    const up = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="sticky"
      style={{
        left: `${(sticky.x / W) * 100}%`, top: `${(sticky.y / H) * 100}%`,
        background: sticky.color,
      }}>
      <div className="sticky-head" onPointerDown={onHeaderDown}>
        <span className="mono">NOTE</span>
        <span className="sticky-actions">
          <button title="Change color" onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              const i = STICKY_COLORS.indexOf(sticky.color);
              onChange({ ...sticky, color: STICKY_COLORS[(i + 1) % STICKY_COLORS.length] });
            }}>🎨</button>
          <button title="Delete" onPointerDown={(e) => e.stopPropagation()}
            onClick={onRemove}>✕</button>
        </span>
      </div>
      <textarea value={sticky.text} placeholder="নোট লিখুন…"
        onChange={(e) => onChange({ ...sticky, text: e.target.value })} />
    </div>
  );
}
