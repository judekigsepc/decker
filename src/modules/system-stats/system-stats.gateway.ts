import type { Server } from 'socket.io';
import { collectSystemInformation } from './system-stats.controller';

export const registerSystemStatsGateway = (io: Server): void => {
  let interval: NodeJS.Timeout | undefined;
  let isCollecting = false;
  let latestStats: Awaited<ReturnType<typeof collectSystemInformation>> | undefined;

  const broadcastSystemInformation = async (): Promise<void> => {
    if (isCollecting) return;

    isCollecting = true;
    try {
      latestStats = await collectSystemInformation();
      io.emit('system:stats', latestStats);
    } catch (error) {
      console.error('Failed to collect system information:', error);
    } finally {
      isCollecting = false;
    }
  };

  io.on('connection', (socket) => {
    if (latestStats) socket.emit('system:stats', latestStats);

    if (!interval) {
      void broadcastSystemInformation();
      interval = setInterval(() => void broadcastSystemInformation(), 1000);
    }

    socket.on('disconnect', () => {
      if (io.of('/').sockets.size === 0 && interval) {
        clearInterval(interval);
        interval = undefined;
      }
    });
  });
};
