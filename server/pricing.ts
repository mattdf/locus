import type { TokenUsage } from "./openai.ts";

interface ModelPrice {
  inputPerMillion: number;
  cachedInputPerMillion: number;
  outputPerMillion: number;
  longContextThreshold?: number;
}

const STANDARD_PRICES: Record<string, ModelPrice> = {
  // Standard rates per million tokens. Long-context multipliers are applied below.
  "openai:gpt-6.2-astra": { inputPerMillion: 8, cachedInputPerMillion: 0.4, outputPerMillion: 40, longContextThreshold: 272_000 },
  "openai:gpt-6.2-sol": { inputPerMillion: 2, cachedInputPerMillion: 0.1, outputPerMillion: 10, longContextThreshold: 272_000 },
  "openai:gpt-6.1-sol": { inputPerMillion: 2, cachedInputPerMillion: 0.1, outputPerMillion: 10, longContextThreshold: 272_000 },
  "openai:gpt-6.1-terra": { inputPerMillion: 1, cachedInputPerMillion: 0.05, outputPerMillion: 5, longContextThreshold: 272_000 },
  "openai:gpt-6-astra": { inputPerMillion: 10, cachedInputPerMillion: 1, outputPerMillion: 50, longContextThreshold: 272_000 },
  "openai:gpt-6-sol": { inputPerMillion: 2, cachedInputPerMillion: 0.2, outputPerMillion: 10, longContextThreshold: 272_000 },
  "openai:gpt-6-luna": { inputPerMillion: 0.1, cachedInputPerMillion: 0.01, outputPerMillion: 0.5, longContextThreshold: 272_000 },
  "openai:gpt-5.6-sol": {
    inputPerMillion: 5,
    cachedInputPerMillion: 0.5,
    outputPerMillion: 30,
    longContextThreshold: 272_000,
  },
  "openai:gpt-5.6-terra": {
    inputPerMillion: 2.5,
    cachedInputPerMillion: 0.25,
    outputPerMillion: 15,
    longContextThreshold: 272_000,
  },
  "openai:gpt-5.4": {
    inputPerMillion: 2.5,
    cachedInputPerMillion: 0.25,
    outputPerMillion: 15,
    longContextThreshold: 272_000,
  },
  "openai:gpt-5.4-mini": {
    inputPerMillion: 0.75,
    cachedInputPerMillion: 0.075,
    outputPerMillion: 4.5,
  },
  "deepseek:deepseek-v4-flash": {
    inputPerMillion: 0.14,
    cachedInputPerMillion: 0.0028,
    outputPerMillion: 0.28,
  },
  "deepseek:deepseek-v4-pro": {
    inputPerMillion: 0.435,
    cachedInputPerMillion: 0.003625,
    outputPerMillion: 0.87,
  },
};

export function hasGenerationPricing(provider: string, model: string): boolean {
  return provider === "openrouter" || (
    Object.prototype.hasOwnProperty.call(STANDARD_PRICES, `${provider}:${model}`)
  );
}

export interface GenerationCost {
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
}

export function calculateGenerationCost(
  provider: string,
  model: string,
  usage?: TokenUsage | null,
): GenerationCost | null {
  const price = STANDARD_PRICES[`${provider}:${model}`];
  if (!price || !usage) return null;

  const cachedInputTokens = Math.min(
    usage.inputTokens,
    Math.max(0, usage.cachedInputTokens),
  );
  const uncachedInputTokens = Math.max(0, usage.inputTokens - cachedInputTokens);
  const longContext = Boolean(
    price.longContextThreshold && usage.inputTokens > price.longContextThreshold,
  );
  const inputMultiplier = longContext ? 2 : 1;
  const outputMultiplier = longContext ? 1.5 : 1;
  const inputCostUsd =
    (uncachedInputTokens * price.inputPerMillion * inputMultiplier +
      cachedInputTokens * price.cachedInputPerMillion * inputMultiplier) /
    1_000_000;
  const outputCostUsd =
    (usage.outputTokens * price.outputPerMillion * outputMultiplier) / 1_000_000;

  return {
    inputCostUsd,
    outputCostUsd,
    totalCostUsd: inputCostUsd + outputCostUsd,
  };
}
