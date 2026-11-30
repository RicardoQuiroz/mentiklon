import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';
import { api } from './routes.js';
import { initSockets } from './sockets.js';

dotenv.config();
const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
const http = createServer(app);
const io = new Server(http, { cors: { origin: '*' } });

app.use(express.json({ limit: '2mb' }));
app.use('/api', api);
app.use(express.static(join(__dirname, '..', 'public')));

// Rutas amigables
const page = (f) => (_req, res) => res.sendFile(join(__dirname, '..', 'public', f));
app.get('/edit/:id', page('edit.html'));
app.get('/present/:sessionId', page('present.html'));
app.get('/join', page('join.html'));
app.get('/join/:code', page('join.html'));
app.get('/history/:id', page('history.html'));

// Manejo básico de errores de la API
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

initSockets(io);

const PORT = process.env.PORT || 3000;
http.listen(PORT, () => {
  console.log(`🚀 Servidor listo en http://localhost:${PORT}`);
});
