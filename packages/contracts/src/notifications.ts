import { z } from "zod";

export const notificationItemSchema = z.object({
  id: z.string().uuid(),
  scopeType: z.enum(["PLATFORM", "ORGANIZATION", "BRANCH"]),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  linkPath: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationItemDto = z.infer<typeof notificationItemSchema>;
