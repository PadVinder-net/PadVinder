import { z } from "zod";

export const passSafetyTestRequestSchema = z
  .strictObject({
    id: z.uuidv7(),
    testVersion: z.number().int(),
    passedAt: z.iso.datetime({ offset: true }),
    answers: z.array(z.object({ questionId: z.string(), answerId: z.string() })),
  })
  .meta({ id: "PassSafetyTestRequest" });
export type PassSafetyTestRequest = z.infer<typeof passSafetyTestRequestSchema>;

export const safetyClearanceSchema = z
  .object({
    id: z.uuid(),
    season: z.number().int(),
    testVersion: z.number().int(),
    passedAt: z.iso.datetime({ offset: true }),
  })
  .meta({ id: "SafetyClearance" });
export type SafetyClearance = z.infer<typeof safetyClearanceSchema>;
