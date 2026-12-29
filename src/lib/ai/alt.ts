/**
 * Draft alt text for a picture with a vision model (scripts/fill-alts.ts).
 *
 * Workers AI first (free daily allowance; CLOUDFLARE_ACCOUNT_ID and
 * CLOUDFLARE_AI_API_KEY, through the AI Gateway when CLOUDFLARE_GATEWAY_ID is
 * set), else OpenRouter (OPENROUTER_API_KEY). Local scripts only: never
 * imported by pages or the Worker.
 */
import { generateText } from "ai";
import sharp from "sharp";
import { config } from "@/lib/config";
import { hasWorkersAi, openrouter, workersAi } from "./gateway";

/** Good Chinese, follows the rules; ~25–75 neurons a picture without thinking. */
const WORKERS_AI_MODEL = "@cf/qwen/qwen3.8-27b";
const OPENROUTER_MODEL = "qwen/qwen2.5-vl-32b-instruct:free";

/** Longest edge sent to the model: enough to read labels, fewer tokens. */
const MAX_EDGE = 1024;
const MAX_OUTPUT_TOKENS = 200;
const MAX_EXAMPLES = 4;

const SYSTEM = `你为视觉障碍读者写博客配图的替代文字（alt）。
要求：
- 一句中文，说清图里画了什么、想说明什么，不超过 60 字；
- 不写「图片」「照片」「这张图」这类词；
- 图里关键的文字、代码、英文术语照原样写；
- 只输出替代文字本身：不加引号，不加句号，不解释。`;

export interface AltRequest {
  /** Nearby text from the note. */
  context?: string;
  /** Alt text already written in the notes, as style examples. */
  examples?: readonly string[];
  image: Buffer;
  title?: string;
}

const chooseModel = () => {
  if (hasWorkersAi) {
    return {
      model: workersAi(WORKERS_AI_MODEL),
      name: WORKERS_AI_MODEL,
      // Qwen thinks by default: slower, twice the tokens, and an empty
      // answer when the thinking runs out of tokens.
      providerOptions: {
        cloudflare: { chat_template_kwargs: { enable_thinking: false } },
      },
    };
  }
  if (config.openrouter.apiKey) {
    return {
      model: openrouter(OPENROUTER_MODEL),
      name: OPENROUTER_MODEL,
      providerOptions: undefined,
    };
  }
  return null;
};

/** Which model will answer, or undefined when none is configured. */
export const altModelName = () => chooseModel()?.name;

const promptText = ({ context, examples, title }: AltRequest) => {
  const parts: string[] = [];
  if (title) {
    parts.push(`文章标题：${title}`);
  }
  if (context) {
    parts.push(`图片前面的正文：${context}`);
  }
  if (examples?.length) {
    const shown = examples.slice(0, MAX_EXAMPLES).map((alt) => `- ${alt}`);
    parts.push(`本站已有的替代文字，照这个风格写：\n${shown.join("\n")}`);
  }
  parts.push("请为这张配图写替代文字。");
  return parts.join("\n\n");
};

/** One line of alt text for `image`, as the model wrote it. */
export const draftAlt = async (request: AltRequest) => {
  const chosen = chooseModel();
  if (!chosen) {
    throw new Error(
      "没有配置看图模型：在 .env 里设置 CLOUDFLARE_ACCOUNT_ID 和 CLOUDFLARE_AI_API_KEY（或 OPENROUTER_API_KEY）"
    );
  }
  // PNG on white: models read flattened pictures best, and some reject webp,
  // avif or animated gif.
  const png = await sharp(request.image, { animated: false })
    .resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  const { text, usage } = await generateText({
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    messages: [
      {
        content: [
          { text: promptText(request), type: "text" },
          { data: png, mediaType: "image/png", type: "file" },
        ],
        role: "user",
      },
    ],
    model: chosen.model,
    providerOptions: chosen.providerOptions,
    system: SYSTEM,
  });
  return { text, tokens: usage.totalTokens };
};
