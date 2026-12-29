import type { z } from "zod";
import { LlmError } from "./errors";
import type { LlmProviderId } from "./types";

/**
 * Extracts JSON from raw model output, tolerating markdown code fences and
 * brief surrounding commentary.
 */
export function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }

  const firstObject = trimmed.indexOf("{");
  const lastObject = trimmed.lastIndexOf("}");
  const firstArray = trimmed.indexOf("[");
  const lastArray = trimmed.lastIndexOf("]");

  if (
    firstArray !== -1 &&
    lastArray > firstArray &&
    (firstObject === -1 || firstArray < firstObject)
  ) {
    return trimmed.slice(firstArray, lastArray + 1);
  }

  if (firstObject !== -1 && lastObject > firstObject) {
    return trimmed.slice(firstObject, lastObject + 1);
  }

  return trimmed;
}

export function parseJsonWithSchema<T>(
  provider: LlmProviderId,
  raw: string,
  schema: z.ZodType<T>,
): T {
  const jsonText = extractJsonString(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    throw new LlmError(provider, "Model did not return valid JSON.", {
      cause: error,
    });
  }

  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    const issueSummary = validated.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");
    throw new LlmError(
      provider,
      `Model JSON did not match expected schema (${issueSummary}).`,
    );
  }

  return validated.data;
}
