/**
 * The image service for the build (astro.config.mjs `image.service`): Astro's
 * sharp service, plus `widths` from Markdown pictures. Alt text is written in
 * the notes; `bun run alts` drafts the missing ones (scripts/fill-alts.ts).
 */
import type { ImageTransform, LocalImageService } from "astro";
import { baseService } from "astro/assets";
import sharpService from "astro/assets/services/sharp";

const service: LocalImageService = {
  ...baseService,
  ...sharpService,
  // Markdown pictures get `widths` from src/lib/markdown/plugins.ts
  // (responsivePictures), and Sätteri hands property values on as strings.
  validateOptions(options, imageConfig, logger) {
    const widths = options.widths
      ?.map(Number)
      .filter((width) => Number.isInteger(width) && width > 0);
    const next = widths ? ({ ...options, widths } as ImageTransform) : options;
    return baseService.validateOptions?.(next, imageConfig, logger) ?? next;
  },
};
export default service;
