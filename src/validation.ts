import type { z } from "zod";
import { invalidRequest, type ToolError } from "./client.js";

/**
 * Inputs are checked here, not by the SDK, so a bad input answers in the same
 * shape as every other failure: invalid_request, with a fix that names the
 * field and the form it takes.
 */

type Issue = z.core.$ZodIssue;

const TYPE_NAMES: Record<string, string> = {
  string: "text",
  number: "a number",
  int: "a whole number",
  boolean: "true or false",
  array: "a list",
  object: "an object",
};

const plural = (n: number | bigint, word: string) => `${n} ${word}${Number(n) === 1 ? "" : "s"}`;

/** What the field must be, as the end of a sentence that starts with its name. */
function expected(issue: Issue): string {
  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined ? "is required" : `must be ${TYPE_NAMES[issue.expected] ?? issue.expected}`;
    case "too_small":
      if (issue.origin === "string") return `must be at least ${plural(issue.minimum, "character")}`;
      if (issue.origin === "array" || issue.origin === "set") return `must have at least ${plural(issue.minimum, "item")}`;
      return `must be ${issue.inclusive ? "at least" : "more than"} ${issue.minimum}`;
    case "too_big":
      if (issue.origin === "string") return `must be at most ${plural(issue.maximum, "character")}`;
      if (issue.origin === "array" || issue.origin === "set") return `must have at most ${plural(issue.maximum, "item")}`;
      return `must be ${issue.inclusive ? "at most" : "less than"} ${issue.maximum}`;
    case "invalid_value":
      return `must be one of: ${issue.values.map(String).join(", ")}`;
    case "unrecognized_keys":
      return `include ${issue.keys.join(", ")}, which the tool does not take; leave ${issue.keys.length === 1 ? "it" : "them"} out`;
    case "invalid_format":
    case "invalid_union":
      // The schemas give their patterns and unions a message that reads on from the field's name.
      return issue.message;
    default:
      return `is not valid (${issue.message})`;
  }
}

/** The invalid_request error for the issues a tool's input schema found. */
export function validationError(tool: string, error: z.ZodError): ToolError {
  const parts = error.issues.map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "arguments"} ${expected(issue)}`);
  return invalidRequest(`The arguments for ${tool} do not fit its input schema.`, `${parts.join("; ")}.`);
}
