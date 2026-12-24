import type { SkyData } from "./sky-data.ts";
import type { SkyTheme } from "./sky-draw.ts";
import { skyWords, type SkyLocale } from "./sky-text.ts";
import { PAGES_SITE_URL } from "./site.ts";

export const SKY_FORMATS = {
  poster: { width: 1200, height: 1500 },
  wide: { width: 1600, height: 900 },
  phone: { width: 648, height: 1200 },
} as const;
export type SkyFormat = keyof typeof SKY_FORMATS;

export function skyFilename(login: string, format: SkyFormat, theme: SkyTheme, extension: "svg" | "png") {
  const suffix = [format === "poster" ? "" : format, theme === "paper" ? "paper" : ""].filter(Boolean);
  return `${["sky", login.toLowerCase(), ...suffix].join("-")}.${extension}`;
}

/** Markdown for a profile README, with the picture linked to the live chart. */
export function skyReadmeSnippet(login: string, filename: string, locale: SkyLocale) {
  return `[![${skyWords(locale).title(login)}](./${filename})](${PAGES_SITE_URL}/?login=${encodeURIComponent(login)})`;
}

/**
 * The drawings of a README, in the order a browser tries them; the last one is the `<img>`.
 *
 * For readers who fixed the theme of GitHub, its script replaces the whole `media` of every
 * source where it finds "prefers-color-scheme: dark", with that space, and the width would be
 * lost: a computer would get the narrow sheet. Without the space the script leaves the source
 * alone, and browsers read both the same way.
 */
export const README_SHEETS: readonly { format: SkyFormat; theme: SkyTheme; media?: string }[] = [
  { format: "phone", theme: "night", media: "(max-width: 640px) and (prefers-color-scheme:dark)" },
  { format: "phone", theme: "paper", media: "(max-width: 640px)" },
  { format: "wide", theme: "night", media: "(prefers-color-scheme: dark)" },
  { format: "wide", theme: "paper" },
];

/** HTML for a README: a sheet for each theme and width, linked to the live chart. */
export function skyReadmePicture(data: SkyData, folder: string, locale: SkyLocale) {
  const { login, repositories, total } = data;
  const address = (format: SkyFormat, theme: SkyTheme) => `${folder}/${skyFilename(login, format, theme, "svg")}`;
  const sheets = README_SHEETS.map(({ format, theme, media }) => (media
    ? `    <source media="${media}" srcset="${address(format, theme)}">`
    : `    <img src="${address(format, theme)}" alt="${skyWords(locale).description(login, repositories.length, total)}">`));
  return [
    `<a href="${PAGES_SITE_URL}/?login=${encodeURIComponent(login)}">`,
    "  <picture>",
    ...sheets,
    "  </picture>",
    "</a>",
  ].join("\n");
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
    if (!blob) throw new Error("The browser did not make the image.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
