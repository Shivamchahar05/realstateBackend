import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '../../common/middleware/asyncHandler.js';
import { validate } from '../../common/middleware/validate.js';
import { sendSuccess } from '../../common/utils/response.js';
import { chatSchema } from './chat.schema.js';
import { chatService } from './chat.service.js';

const router = Router();

router.post(
  '/',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: 'RATE_LIMITED', message: 'Too many chats, please try again later' },
    },
  }),
  validate(chatSchema),
  asyncHandler(async (req, res) => {
    const reply = await chatService.reply(req.body);
    sendSuccess(res, reply);
  }),
);

export default router;
