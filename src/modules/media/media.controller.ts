import { stat } from 'node:fs/promises';
import { extname } from 'node:path';
import type { RequestHandler } from 'express';
import { MprisMediaService } from './mpris-media.service';

const artworkTypes: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
};
const maximumArtworkBytes = 10 * 1024 * 1024;

export const createMediaArtworkHandler = (mediaService: MprisMediaService): RequestHandler =>
  async (_req, res, next) => {
    const filePath = mediaService.getArtworkFilePath();
    const contentType = filePath ? artworkTypes[extname(filePath).toLowerCase()] : undefined;
    if (!filePath || !contentType) {
      res.sendStatus(404);
      return;
    }

    try {
      const file = await stat(filePath);
      if (!file.isFile() || file.size > maximumArtworkBytes) {
        res.sendStatus(404);
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.type(contentType).sendFile(filePath, (error) => {
        if (error) next(error);
      });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        res.sendStatus(404);
        return;
      }
      next(error);
    }
  };
