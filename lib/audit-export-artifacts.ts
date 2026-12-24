import {
  auditDataFilename,
  serializeAuditDataExport,
  type ParsedAuditDataExport,
} from "./audit-export.ts";
import { auditHtmlReportFilename, buildAuditHtml } from "./audit-html-report.ts";
import { localizeAudit } from "./audit-language.ts";
import { auditReportFilename, buildAuditMarkdown } from "./audit-report.ts";
import type { Locale } from "./i18n/locale.ts";
import { wordsFor } from "./i18n/words.ts";

export type AuditExportArtifact = {
  format: "markdown" | "html" | "json";
  label: string;
  filename: string;
  mimeType: string;
  contents: string;
};

/**
 * The reports follow the language of the reader, whatever the file was written in.
 * The JSON is the validated file itself, so its sentences stay as they came.
 */
export function buildAuditExportArtifacts(
  parsed: ParsedAuditDataExport,
  locale: Locale,
): AuditExportArtifact[] {
  const words = wordsFor(locale).docs.validator;
  const { primary, comparison, shareUrl, exportedAt } = parsed.data;
  const primaryLogin = primary.profile.login;
  const comparisonLogin = comparison?.profile.login;
  const reportOptions = {
    audit: localizeAudit(primary, locale),
    comparison: comparison && localizeAudit(comparison, locale),
    shareUrl,
    locale,
  };

  return [
    {
      format: "markdown",
      label: words.markdown,
      filename: auditReportFilename(primaryLogin, comparisonLogin),
      mimeType: "text/markdown;charset=utf-8",
      contents: buildAuditMarkdown(reportOptions),
    },
    {
      format: "html",
      label: words.html,
      filename: auditHtmlReportFilename(primaryLogin, comparisonLogin),
      mimeType: "text/html;charset=utf-8",
      contents: buildAuditHtml(reportOptions),
    },
    {
      format: "json",
      label: parsed.sourceVersion === 1 ? words.jsonUpgrade : words.json,
      filename: auditDataFilename(primaryLogin, comparisonLogin),
      mimeType: "application/json;charset=utf-8",
      contents: serializeAuditDataExport({
        audit: primary,
        comparison,
        shareUrl,
        exportedAt,
      }),
    },
  ];
}
