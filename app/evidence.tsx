"use client";

import type { AuditResponse } from "@/lib/achievements";
import { buildAuditEvidenceSources, type AuditEvidenceSource } from "@/lib/audit-sources";
import { badgesOutOfReach } from "@/lib/github-audit";
import { useLanguage } from "./language";

function SourceList({ audit }: { audit: AuditResponse }) {
  const { locale } = useLanguage();
  const state = ({ id, status }: AuditEvidenceSource) => {
    if (status === "available") return "is-available";
    return id === "achievements" && badgesOutOfReach(audit) ? "is-left-out" : "is-unavailable";
  };
  return (
    <ol>
      {buildAuditEvidenceSources(audit, locale).map((source) => (
        <li className={state(source)} key={source.id}>
          <h3>{source.label}</h3>
          <p className="evidence-result">
            <span className="evidence-status" aria-hidden="true"><i /></span>
            <span>{source.result}</span>
          </p>
          <p className="evidence-method">{source.method}. {source.detail}</p>
          <a href={source.url} target="_blank" rel="noreferrer">
            {source.urlLabel} <span aria-hidden="true">↗</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

export function EvidenceLedger({ audit, comparison }: {
  audit: AuditResponse;
  comparison: AuditResponse | null;
}) {
  const { evidence } = useLanguage().words;
  return (
    <section className="evidence-ledger" aria-labelledby="evidence-ledger-title">
      <div className="section-heading">
        <h2 id="evidence-ledger-title">{evidence.title}</h2>
        <p>{evidence.intro}</p>
      </div>
      {comparison ? <h3 className="evidence-subject">{evidence.of(audit.profile.login)}</h3> : null}
      <SourceList audit={audit} />
      {comparison ? (
        <>
          <h3 className="evidence-subject">{evidence.of(comparison.profile.login)}</h3>
          <SourceList audit={comparison} />
        </>
      ) : null}
    </section>
  );
}
