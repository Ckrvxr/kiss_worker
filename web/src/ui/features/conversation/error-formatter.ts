export interface FormattedAgentError {
  title: string;
  detail: string;
  tip?: string;
  category: "quota" | "cooldown" | "auth" | "network" | "model" | "general";
}

export function parseAgentError(
  rawMessage: string,
  t: (key: string, params?: Record<string, any>) => string,
): FormattedAgentError {
  if (!rawMessage || typeof rawMessage !== "string") {
    return {
      title: t("conversation.errorTitle"),
      detail: t("conversation.toolFailedWithoutMessage"),
      tip: t("conversation.errorTips.general"),
      category: "general",
    };
  }

  const trimmed = rawMessage.trim();

  let parsedCode = "";
  let parsedMsg = "";
  let statusCode = "";

  const statusMatch = trimmed.match(
    /\b(400|401|403|404|429|500|502|503|504)\b/,
  );
  if (statusMatch) {
    statusCode = statusMatch[1] ?? "";
  }

  const jsonStart = trimmed.indexOf("{");
  const jsonEnd = trimmed.lastIndexOf("}");
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    try {
      const jsonStr = trimmed.slice(jsonStart, jsonEnd + 1);
      const parsed = JSON.parse(jsonStr);
      parsedCode = String(
        parsed.code || parsed.error?.code || parsed.error?.type || "",
      );
      parsedMsg = String(parsed.message || parsed.error?.message || "");
    } catch {
      // ignore JSON parse error
    }
  }

  // 1. Model cooldown / rate limit / quota
  if (
    parsedCode === "model_cooldown" ||
    trimmed.includes("cooling down") ||
    trimmed.includes("cooldown")
  ) {
    return {
      title: t("conversation.errorCategory.cooldown"),
      detail: parsedMsg || trimmed,
      tip: t("conversation.errorTips.cooldown"),
      category: "cooldown",
    };
  }

  if (
    statusCode === "402" ||
    parsedCode === "insufficient_quota" ||
    trimmed.includes("insufficient_quota") ||
    trimmed.includes("quota") ||
    trimmed.includes("exceeded your current quota") ||
    trimmed.includes("requires a subscription") ||
    trimmed.includes("extra usage") ||
    trimmed.includes("upgrade for access") ||
    trimmed.includes("额度超限") ||
    trimmed.includes("余额不足")
  ) {
    return {
      title: t("conversation.errorCategory.quota"),
      detail: parsedMsg || trimmed,
      tip: t("conversation.errorTips.quota"),
      category: "quota",
    };
  }

  if (
    statusCode === "429" ||
    parsedCode === "rate_limit_exceeded" ||
    trimmed.includes("rate_limit") ||
    trimmed.includes("Too Many Requests")
  ) {
    return {
      title: t("conversation.errorCategory.rateLimit"),
      detail: parsedMsg || trimmed,
      tip: t("conversation.errorTips.quota"),
      category: "quota",
    };
  }

  // 2. Authentication / API key
  if (
    statusCode === "401" ||
    parsedCode === "invalid_api_key" ||
    trimmed.includes("No API key found") ||
    trimmed.includes("Incorrect API key") ||
    trimmed.includes("Unauthorized") ||
    trimmed.includes("Authentication required")
  ) {
    return {
      title: t("conversation.errorCategory.auth"),
      detail: parsedMsg || trimmed,
      tip: t("conversation.errorTips.auth"),
      category: "auth",
    };
  }

  // 3. Network / Connection
  if (
    trimmed.includes("ECONNREFUSED") ||
    trimmed.includes("fetch failed") ||
    trimmed.includes("ETIMEDOUT") ||
    trimmed.includes("NetworkError") ||
    statusCode === "502" ||
    statusCode === "503" ||
    statusCode === "504"
  ) {
    return {
      title: t("conversation.errorCategory.network"),
      detail: parsedMsg || trimmed,
      tip: t("conversation.errorTips.network"),
      category: "network",
    };
  }

  // 4. Model not found
  if (
    statusCode === "404" ||
    parsedCode === "model_not_found" ||
    trimmed.includes("model_not_found") ||
    trimmed.includes("does not exist")
  ) {
    return {
      title: t("conversation.errorCategory.model"),
      detail: parsedMsg || trimmed,
      tip: t("conversation.errorTips.model"),
      category: "model",
    };
  }

  return {
    title: t("conversation.errorTitle"),
    detail: parsedMsg || trimmed,
    tip: t("conversation.errorTips.general"),
    category: "general",
  };
}
