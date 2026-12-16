const { z } = require('zod');

const idParamSchema = z.object({
  id: z.string().trim().min(1).max(128),
});

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code (e.g. USD)');

const nonNegativeMinorSchema = z
  .number()
  .int('Amount must be an integer in minor units')
  .min(0, 'Amount must be non-negative')
  .max(Number.MAX_SAFE_INTEGER, 'Amount exceeds safe integer range');

const optionalDueDateSchema = z
  .union([z.string().trim().min(1), z.date(), z.null()])
  .optional()
  .transform((val, ctx) => {
    if (val === undefined || val === null || val === '') {
      return val === '' ? null : val;
    }
    const parsed = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid due date',
      });
      return z.NEVER;
    }
    return parsed;
  });

module.exports = {
  idParamSchema,
  currencySchema,
  nonNegativeMinorSchema,
  optionalDueDateSchema,
};
