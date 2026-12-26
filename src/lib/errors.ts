export interface AppErrorInfo {
  code:
    | "INVALID_KEY"
    | "MISSING_KEY"
    | "RATE_LIMIT"
    | "SAFETY_BLOCK"
    | "TIMEOUT"
    | "VALIDATION"
    | "NOT_FOUND"
    | "MODEL_ERROR"
    | "NETWORK"
    | "UNKNOWN";
  title: string;
  message: string;
  httpStatus: number;
  retryable: boolean;
}

export function mapGeminiError(err: unknown): AppErrorInfo {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : JSON.stringify(err ?? "Unknown error");
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes("missing gemini api key") ||
    lower.includes("no api key")
  ) {
    return {
      code: "MISSING_KEY",
      title: "API key required",
      message:
        "Add your Gemini API key in Settings or set GEMINI_API_KEY in .env.local to run AI generation.",
      httpStatus: 401,
      retryable: false,
    };
  }

  if (
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("unauthorized") ||
    lower.includes("401") ||
    lower.includes("permission_denied") ||
    lower.includes("403")
  ) {
    return {
      code: "INVALID_KEY",
      title: "Invalid or unauthorized API key",
      message:
        "Your Gemini API key was rejected. Double-check the key in Settings and verify it has access to the selected model.",
      httpStatus: 401,
      retryable: false,
    };
  }

  if (
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded") ||
    lower.includes("503")
  ) {
    return {
      code: "RATE_LIMIT",
      title: "Model temporarily busy (503)",
      message:
        "This Gemini model is experiencing a temporary spike in demand. Retry in a few seconds or switch to another Flash model (e.g., gemini-2.5-flash) in Settings.",
      httpStatus: 503,
      retryable: true,
    };
  }

  if (
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("quota") ||
    lower.includes("too many requests") ||
    lower.includes("429")
  ) {
    const isZeroQuota =
      lower.includes("limit: 0") ||
      lower.includes("billing") ||
      lower.includes("exceeded your current quota") ||
      lower.includes("free_tier");
    return {
      code: "RATE_LIMIT",
      title: isZeroQuota ? "API quota / billing required (429)" : "Rate limit reached (429)",
      message: isZeroQuota
        ? "This Gemini key has no remaining quota for this model (video/image models often require a paid billing tier in Google AI Studio). Check your quota & billing plan, then retry."
        : "Gemini temporarily throttled requests. Wait 15–30 seconds, keep queue concurrency at 1, or check your API quota.",
      httpStatus: 429,
      retryable: !isZeroQuota,
    };
  }

  if (
    lower.includes("safety") ||
    lower.includes("blocked") ||
    lower.includes("prohibited") ||
    lower.includes("policy") ||
    lower.includes("rai")
  ) {
    return {
      code: "SAFETY_BLOCK",
      title: "Prompt blocked by safety filter",
      message:
        "Gemini's safety filters declined this prompt or reference image. Soften wording around violence, real people, or restricted content and try again.",
      httpStatus: 422,
      retryable: false,
    };
  }

  if (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("deadline_exceeded") ||
    lower.includes("aborted")
  ) {
    return {
      code: "TIMEOUT",
      title: "Request timed out",
      message:
        "The request took too long to respond. For video jobs, retry polling or try a shorter clip duration or 360p draft resolution.",
      httpStatus: 504,
      retryable: true,
    };
  }

  if (
    lower.includes("not found") ||
    lower.includes("404") ||
    lower.includes("model is not supported") ||
    lower.includes("unknown model")
  ) {
    return {
      code: "NOT_FOUND",
      title: "Model or job not found",
      message:
        "The requested model ID or interaction job could not be found. Check your model selection in Settings.",
      httpStatus: 404,
      retryable: false,
    };
  }

  if (
    lower.includes("fetch failed") ||
    lower.includes("econnreset") ||
    lower.includes("network")
  ) {
    return {
      code: "NETWORK",
      title: "Network connection error",
      message:
        "Could not reach the Gemini API. Check your internet connection and retry.",
      httpStatus: 503,
      retryable: true,
    };
  }

  return {
    code: "UNKNOWN",
    title: "Generation failed",
    message: rawMessage.slice(0, 260) || "An unexpected error occurred.",
    httpStatus: 500,
    retryable: true,
  };
}
