// Vercel serverless entry: the whole Express API runs as one function behind /api/* (see vercel.json).
// `npm run build` compiles the backend into backend/dist before Vercel bundles this file.
import { waitUntil } from '@vercel/functions';
import { createApp } from '../backend/dist/app.js';
import { setBackgroundKeepAlive } from '../backend/dist/lib/background.js';

setBackgroundKeepAlive(waitUntil);

export default createApp();
