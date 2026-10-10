import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';

export const settingsSchema = z.object({
  registrationEnabled: z.boolean(),
  announcement: z.string().trim().max(280),
  invitationExpiryDays: z.number().int().min(1).max(30),
});

export type PlatformSettings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: PlatformSettings = {
  registrationEnabled: true,
  announcement: '',
  invitationExpiryDays: 7,
};

export async function getSettings(): Promise<PlatformSettings> {
  const rows = await prisma.platformSetting.findMany();
  const stored: Record<string, unknown> = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  const parsed = settingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function updateSettings(
  patch: { [K in keyof PlatformSettings]?: PlatformSettings[K] | undefined },
  updatedById: string,
): Promise<PlatformSettings> {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined) as Array<[string, string | number | boolean]>;
  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.platformSetting.upsert({
        where: { key },
        create: { key, value, updatedById },
        update: { value, updatedById },
      }),
    ),
  );
  return getSettings();
}
