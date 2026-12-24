"use client";

import { ChangeEvent, useState } from "react";
import {
  isOfficialAuditShareUrl,
  readAuditDataExport,
  type ParsedAuditDataExport,
} from "@/lib/audit-export";
import { buildAuditExportArtifacts } from "@/lib/audit-export-artifacts";
import { downloadTextFile } from "@/lib/browser-download";
import { formatMoment } from "@/lib/i18n/format";
import { Prose, useLanguage } from "../language";

const MAX_EXPORT_FILE_BYTES = 512 * 1024;

type ValidatorState =
  | { status: "idle" | "reading" }
  | { status: "valid"; filename: string; parsed: ParsedAuditDataExport }
  | { status: "error"; reason: "tooLarge" | "invalid" };

export function ExportValidator() {
  const { locale, words } = useLanguage();
  const text = words.docs.validator;
  const [state, setState] = useState<ValidatorState>({ status: "idle" });

  async function validateFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setState({ status: "reading" });
    try {
      if (file.size > MAX_EXPORT_FILE_BYTES) {
        setState({ status: "error", reason: "tooLarge" });
        return;
      }

      const parsed = readAuditDataExport(await file.text());
      setState({ status: "valid", filename: file.name, parsed });
    } catch {
      setState({ status: "error", reason: "invalid" });
    } finally {
      input.value = "";
    }
  }

  const valid = state.status === "valid" ? state : null;
  const officialShareUrl = valid
    ? isOfficialAuditShareUrl(valid.parsed.data.shareUrl)
    : false;
  const shareOrigin = valid
    ? new URL(valid.parsed.data.shareUrl).origin
    : null;
  const artifacts = valid
    ? buildAuditExportArtifacts(valid.parsed, locale)
    : [];

  return (
    <section className="docs-section docs-export-validator" aria-labelledby="export-validator-title">
      <div className="docs-export-validator-copy">
        <p className="eyebrow">{text.kind}</p>
        <h2 id="export-validator-title">{text.title}</h2>
        <p><Prose>{text.text}</Prose></p>
        <p className="docs-export-privacy" id="export-validator-note"><Prose>{text.limits}</Prose></p>
      </div>

      <div className="docs-export-validator-tool">
        <label className={state.status === "reading" ? "is-reading" : undefined}>
          <input
            type="file"
            accept="application/json,.json"
            aria-describedby="export-validator-note"
            disabled={state.status === "reading"}
            onChange={validateFile}
          />
          <span>{state.status === "reading" ? text.reading : text.choose}</span>
          <small>{text.local}</small>
        </label>

        {state.status === "idle" || state.status === "reading" ? (
          <p className="docs-export-validator-empty" aria-live="polite">
            {state.status === "reading" ? text.readingFile : text.empty}
          </p>
        ) : null}

        {state.status === "error" ? (
          <div className="docs-export-validator-result is-error" role="alert">
            <span>{text.rejected}</span>
            <h3>{text.rejectedTitle}</h3>
            <p>{text[state.reason]}</p>
          </div>
        ) : null}

        {valid ? (
          <div className="docs-export-validator-result is-valid" role="status" aria-live="polite">
            <span>{text.valid(valid.parsed.sourceVersion)}</span>
            <h3>@{valid.parsed.data.primary.profile.login}</h3>
            <p>
              {valid.parsed.data.comparison
                ? text.comparison(valid.parsed.data.comparison.profile.login)
                : text.single}
            </p>
            <dl>
              <div><dt>{text.file}</dt><dd>{valid.filename}</dd></div>
              <div><dt>{text.exported}</dt><dd>{formatMoment(valid.parsed.data.exportedAt, locale)}</dd></div>
              <div><dt>{text.privacy}</dt><dd>{text.privacyValue}</dd></div>
            </dl>
            <p className="docs-export-artifact-note">{text.artifacts}</p>
            <div
              className="docs-export-artifacts"
              role="group"
              aria-label={text.artifactsLabel}
            >
              {artifacts.map((artifact) => (
                <button
                  type="button"
                  key={artifact.format}
                  onClick={() => downloadTextFile(
                    artifact.contents,
                    artifact.mimeType,
                    artifact.filename,
                  )}
                >
                  {artifact.label}
                </button>
              ))}
            </div>
            {officialShareUrl ? (
              <a href={valid.parsed.data.shareUrl} target="_blank" rel="noreferrer">
                {text.openOfficial} <span aria-hidden="true">↗</span>
              </a>
            ) : (
              <p className="docs-export-origin-warning">
                <strong>{text.foreignTitle}</strong>{" "}
                <Prose>{text.foreign(shareOrigin ?? "")}</Prose>
              </p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
