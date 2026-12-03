import { Router } from 'express';
import { createMediaArtworkHandler } from './media.controller';
import { MprisMediaService } from './mpris-media.service';

export const createMediaRouter = (mediaService: MprisMediaService): Router => {
  const router = Router();
  router.get('/cover-art', createMediaArtworkHandler(mediaService));
  return router;
};
