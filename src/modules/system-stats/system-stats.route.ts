import { Router } from "express";
import { getSystemInformation } from "./system-stats.controller";

const systemStatRouter = Router()

systemStatRouter.get('/stats', getSystemInformation)

export default systemStatRouter