const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
app.get('/', (req, res) => res.sendFile(__dirname + '/index.html'));
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 4096 });

// Render-এ আসল IP আসে cf-connecting-ip হেডারে
const clientIp = s => (process.env.RENDER && s.handshake.headers['cf-connecting-ip']) || s.handshake.address;

// আপত্তিকর শব্দ *** হয়ে যাবে। তালিকায় নিজের মতো শব্দ যোগ করুন।
const BAD = new Set(['fuck','fucking','fucker','bitch','asshole','slut','whore','dick','pussy',
  'magi','khanki','chudi','chod','bokachoda','madarchod','bainchod','kuttarbaccha',
  'মাগি','মাগী','খানকি','চুদি','চোদ','বোকাচোদা','মাদারচোদ','বাইনচোদ','চুতমারানি']);
const filter = t => t.replace(/[\p{L}\p{M}]+/gu, w => BAD.has(w.toLowerCase()) ? '***' : w);

let waiting = [];
const reports = new Map(); // ip -> রিপোর্টকারীদের ip
const banned = new Map();  // ip -> নিষেধ শেষ হওয়ার সময়

const canPair = (a, b) =>
  a.data.id !== b.data.id && !a.data.blocked.has(b.data.id) && !b.data.blocked.has(a.data.id);

function leave(s) {
  waiting = waiting.filter(w => w !== s);
  const p = s.data.partner;
  if (p) { p.data.partner = null; p.emit('left'); }
  s.data.partner = null;
}

function find(s) {
  leave(s);
  const i = waiting.findIndex(w => canPair(s, w));
  if (i < 0) { waiting.push(s); return s.emit('waiting'); }
  const p = waiting.splice(i, 1)[0];
  s.data.partner = p; p.data.partner = s;
  s.emit('matched'); p.emit('matched');
}

io.on('connection', s => {
  const ip = clientIp(s);
  if ((banned.get(ip) || 0) > Date.now()) { s.emit('banned'); return s.disconnect(); }
  const { id, adult } = s.handshake.auth;
  if (adult !== true) return s.disconnect();
  s.data = { id: String(id), blocked: new Set(), partner: null, times: [] };
  io.emit('online', io.engine.clientsCount);

  s.on('find', () => find(s));
  s.on('leave', () => leave(s));
  s.on('msg', text => {
    const now = Date.now();
    s.data.times = s.data.times.filter(t => now - t < 5000);
    if (typeof text !== 'string' || !text.trim() || !s.data.partner) return;
    if (s.data.times.length >= 6) return s.emit('slow');
    s.data.times.push(now);
    const clean = filter(text.trim().slice(0, 500));
    s.data.partner.emit('msg', clean);
    s.emit('sent', clean);
  });
  s.on('block', report => {
    const p = s.data.partner;
    if (!p) return;
    s.data.blocked.add(p.data.id);
    if (report === true) {
      const bad = clientIp(p);
      const set = reports.get(bad) || new Set();
      reports.set(bad, set.add(ip));
      if (set.size >= 3) { banned.set(bad, Date.now() + 864e5); reports.delete(bad); p.emit('banned'); p.disconnect(); }
    }
    leave(s);
  });
  s.on('disconnect', () => { leave(s); io.emit('online', io.engine.clientsCount); });
});

server.listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
