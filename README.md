# CollabBoard — Real-time Collaborative Whiteboard

**▶ Live Demo: [https://collabboard-1o0e.onrender.com](https://collabboard-1o0e.onrender.com)**

A Figma/Miro-style shared whiteboard. Create a room, share the 6-character
code, and draw together in real time — no sign-up needed.

## Features

- **Rooms** — create a room or join with a code / share link (`/?room=CODE`);
  recent rooms remembered in the browser
- **Drawing tools** — pen (muted palette + size), eraser, rectangle, circle,
  line, text, sticky notes (drag, edit, recolor)
- **Real-time sync** — strokes stream live segment-by-segment; finished
  items, shapes and stickies sync to everyone; late joiners receive the
  full board state
- **Live cursors** — see teammates' pointers with name labels
- **Presence** — avatar list and online count, join/leave notices
- **Chat panel** — room chat with typing indicators
- **Undo** your own items, **clear board** for everyone, **export PNG**
- Touch drawing support, devicePixelRatio-aware canvas, connection status

## Stack

React 19 · Vite · Express 5 · Socket.IO · in-memory rooms

> **Why Render, not Vercel:** Socket.IO needs a persistent server process
> holding open WebSocket connections and in-memory room state. Vercel's
> serverless functions are short-lived and stateless, so this app deploys
> to Render (a long-running Node service) instead. Rooms live in memory —
> a server restart clears boards, which is fine for a demo.

## Run locally

```bash
npm install --include=dev
npm run build
npm start
```

Open http://localhost:3000 — open a second browser/tab with the same room
code to see real-time sync.

## Test

```bash
npm test
```

Smoke test connects two Socket.IO clients to the same room and verifies
presence, stroke/segment/sticky/chat/cursor sync, late-joiner state and
undo ownership.
