import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { config } from "@/lib/config";

export const maashub = createOpenAICompatible({
  apiKey: config.maashub.apiKey,
  baseURL: "https://fjlaskvlskslwkeldkmasldkf.maashub.cn/api/v1",
  includeUsage: true,
  name: "maashub",
});

const { accountId, ai } = config.cloudflare;

/** Through the AI Gateway (logs, caching) when a gateway is configured. */
const viaGateway = Boolean(ai.gatewayId);

/** Workers AI needs an account and an API token with Workers AI access. */
export const hasWorkersAi = Boolean(accountId && ai.apiKey);

export const cloudflare = createOpenAICompatible({
  apiKey: ai.apiKey,
  baseURL: viaGateway
    ? `https://gateway.ai.cloudflare.com/v1/${accountId}/${ai.gatewayId}/compat`
    : `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
  headers:
    viaGateway && ai.auth
      ? { "cf-aig-authorization": `Bearer ${ai.auth}` }
      : undefined,
  includeUsage: true,
  name: "cloudflare",
});

/**
 * A Workers AI model by its `@cf/…` id. The gateway's compat endpoint routes
 * by provider, so there it is `workers-ai/@cf/…`.
 */
export const workersAi = (model: `@cf/${string}`) =>
  cloudflare(viaGateway ? `workers-ai/${model}` : model);

export const openrouter = createOpenAICompatible({
  apiKey: config.openrouter.apiKey,
  baseURL: "https://openrouter.ai/api/v1",
  includeUsage: true,
  name: "openrouter",
});
