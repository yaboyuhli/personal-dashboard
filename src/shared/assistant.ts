import { z } from 'zod';

export const assistantStyles = ['butler', 'friendly', 'brief'] as const;
export const assistantNameLimit = 30;
export const assistantWishesLimit = 1000;

export const assistantSchema = z.strictObject({
  name: z.string().trim().min(1).max(assistantNameLimit).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u),
  style: z.enum(assistantStyles),
  wishes: z.string().trim().max(assistantWishesLimit),
});
export type AssistantSettings = z.infer<typeof assistantSchema>;

export const defaultAssistant: Readonly<AssistantSettings> = { name: 'Assistant', style: 'butler', wishes: '' };
