import { Router } from 'express';
import { z } from 'zod';
import { AppError, badRequest } from '../../common/errors.js';
import { parseQuery } from '../../common/validation.js';
import { currencySchema } from '../../lib/currency.js';
import { liveRate } from './fx.service.js';

export const fxRouter = Router();

const rateQuerySchema = z.object({ from: currencySchema, to: currencySchema });

fxRouter.get('/rate', async (req, res) => {
  const { from, to } = parseQuery(rateQuerySchema, req);
  if (from === to) throw badRequest('SAME_CURRENCY', 'Choose two different currencies');
  const rate = await liveRate(from, to);
  if (!rate) throw new AppError(503, 'FX_UNAVAILABLE', 'Live exchange rates are unavailable right now. Enter the rate yourself.');
  res.json({ ...rate, source: 'ExchangeRate-API' });
});
