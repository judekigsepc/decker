import 'dotenv/config';
import { createServer } from 'node:http';
import { join } from 'node:path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { Server } from 'socket.io';
import checkEnvVars from './utils/checkEnv';
import systemStatRouter from './modules/system-stats/system-stats.route';
import { registerSystemStatsGateway } from './modules/system-stats/system-stats.gateway';
import { createMediaRouter } from './modules/media/media.route';
import { registerMediaGateway } from './modules/media/media.gateway';
import { MprisMediaService } from './modules/media/mpris-media.service';
import { AudioRoutingService } from './modules/media/audio-routing.service';
import { SystemAudioSpectrumService } from './modules/media/system-audio-spectrum.service';
import productivityDatabase from './modules/productivity/productivity.database';
import { createProductivityRouter } from './modules/productivity/productivity.route';
import { ProductivityService } from './modules/productivity/productivity.service';
import { ProductivityStore } from './modules/productivity/productivity.store';

const app = express();
const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:3000';
const mediaService = new MprisMediaService();
const audioRoutingService = new AudioRoutingService();
const spectrumService = new SystemAudioSpectrumService();
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.get('/health', (_req, res) => res.send('Server up and running'));

app.use('/system', systemStatRouter);
app.use('/media', createMediaRouter(mediaService));
app.use(
  '/vendor',
  express.static(join(__dirname, '../node_modules/socket.io-client/dist'))
);

const httpServer = createServer(app);
const io = new Server(httpServer, {
  allowEIO3: true,
  cors: {
    origin: corsOrigin,
    credentials: true
  },
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    let isSameOrigin = false;

    if (origin && request.headers.host) {
      try {
        isSameOrigin = new URL(origin).host === request.headers.host;
      } catch {
        isSameOrigin = false;
      }
    }

    callback(null, !origin || origin === corsOrigin || isSameOrigin);
  }
});

const productivityStore = new ProductivityStore(productivityDatabase);
const productivityService = new ProductivityService(productivityStore, io);
app.use(
  '/productivity',
  createProductivityRouter(productivityStore, (resource) => productivityService.notifyChange(resource))
);
app.use(express.static(join(__dirname, '../public')));

registerSystemStatsGateway(io);
registerMediaGateway(io, mediaService, audioRoutingService, spectrumService);

const start = async (): Promise<void> => {
  checkEnvVars(['PORT']);
  const port = Number(process.env.PORT ?? 3000);
  httpServer.listen(port, () => {
    productivityService.start();
    console.log(`Server running on port ${port}`);
  });
};

start().catch((error: unknown) => {
  console.error('Failed to start server:', error);
  process.exitCode = 1;
});
