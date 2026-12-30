import './lib/env.js';
import { createServer } from 'node:http';
import { createApp } from './lib/app.js';

const port = Number(process.env.PORT) || 8787;
createServer(createApp()).listen(port, () => console.log(`Backend on http://localhost:${port}  (staff page: /staff)`));
