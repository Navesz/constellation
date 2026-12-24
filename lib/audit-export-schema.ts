import {
  AUDIT_EXPORT_FORMAT,
  AUDIT_EXPORT_SCHEMA_URL,
  AUDIT_EXPORT_VERSION,
  FORMER_AUDIT_EXPORT_SCHEMA_URL,
} from "./audit-export.ts";
import { SCHEMA_URLS } from "./site.ts";

const commonProperties = {
  format: { const: AUDIT_EXPORT_FORMAT },
  exportedAt: { type: "string", format: "date-time" },
  shareUrl: {
    type: "string",
    format: "uri",
    pattern: "^https?://",
    description: "Canonical root route whose login and optional comparison match the embedded audits.",
  },
  privacy: {
    type: "object",
    additionalProperties: false,
    required: ["publicDataOnly", "includesLocalHistory"],
    properties: {
      publicDataOnly: { const: true },
      includesLocalHistory: { const: false },
    },
  },
  primary: { $ref: SCHEMA_URLS.audit },
  comparison: {
    anyOf: [{ $ref: SCHEMA_URLS.audit }, { type: "null" }],
  },
} as const;

const commonRequired = [
  "format",
  "version",
  "exportedAt",
  "shareUrl",
  "privacy",
  "primary",
  "comparison",
] as const;

export const legacyAuditExportJsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: SCHEMA_URLS.legacyExport,
  title: "Constellation audit export v1",
  description: "Legacy public-data export produced by Constellation before self-describing files.",
  type: "object",
  additionalProperties: false,
  required: commonRequired,
  properties: {
    ...commonProperties,
    version: { const: 1 },
  },
} as const;

export const auditExportJsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: AUDIT_EXPORT_SCHEMA_URL,
  title: `Constellation audit export v${AUDIT_EXPORT_VERSION}`,
  description: "A self-describing public-data export produced by Constellation without local browser history.",
  type: "object",
  additionalProperties: false,
  required: ["$schema", ...commonRequired],
  properties: {
    $schema: { enum: [AUDIT_EXPORT_SCHEMA_URL, FORMER_AUDIT_EXPORT_SCHEMA_URL] },
    ...commonProperties,
    version: { const: AUDIT_EXPORT_VERSION },
  },
} as const;

export const AUDIT_EXPORT_SCHEMA_ALIAS_PATH = "/api/export/schema";
