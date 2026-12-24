import type { SkyTheme } from "./sky-draw.ts";
import type { SkyLocale } from "./sky-text.ts";
import { PAGES_SITE_URL } from "./site.ts";

export const SKY_FORMATS = {
  poster: { width: 1200, height: 1500 },
  wide: { width: 1600, height: 900 },
} as const;
export type SkyFormat = keyof typeof SKY_FORMATS;

export function skyFilename(login: string, format: SkyFormat, theme: SkyTheme, extension: "svg" | "png") {
  const suffix = [format === "wide" ? "wide" : "", theme === "paper" ? "paper" : ""].filter(Boolean);
  return `${["sky", login.toLowerCase(), ...suffix].join("-")}.${extension}`;
}

/** Markdown for a profile README, with the picture linked to the live chart. */
export function skyReadmeSnippet(login: string, filename: string, locale: SkyLocale) {
  const alt = locale === "en" ? `The sky of @${login}` : `O céu de @${login}`;
  return `[![${alt}](./${filename})](${PAGES_SITE_URL}/?login=${encodeURIComponent(login)})`;
}

/** Draws the finished SVG on a canvas; the lettering travels inside the file. */
export async function skyPng(svg: string, width: number, height: number, scale = 2) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("O navegador não gerou a imagem.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
