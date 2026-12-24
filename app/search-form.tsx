"use client";

import type { FormEvent } from "react";
import type { RecentAuditProfile } from "@/lib/audit-history";
import { sitePath } from "@/lib/site";
import { useLanguage } from "./language";

export function SearchForm({ login = "", busy = false, invalid = false, recentProfiles = [], onSubmit }: {
  login?: string;
  busy?: boolean;
  invalid?: boolean;
  recentProfiles?: RecentAuditProfile[];
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const { search } = useLanguage().words;
  return (
    <form className="search" action={sitePath("/")} onSubmit={onSubmit}>
      <label htmlFor="github-login">{search.label}</label>
      <div className="search-row">
        <span aria-hidden="true">@</span>
        <input
          id="github-login"
          name="login"
          defaultValue={login}
          placeholder="octocat"
          // Room for the address of a profile, which is pasted whole.
          maxLength={200}
          list="recent-github-profiles"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={invalid ? "github-login-note github-login-error" : "github-login-note"}
        />
        <button type="submit">{busy ? search.busy : search.submit}</button>
      </div>
      <datalist id="recent-github-profiles">
        {recentProfiles.map((profile) => (
          <option
            key={profile.login.toLowerCase()}
            value={profile.login}
            label={search.localReadings(profile.observationCount)}
          />
        ))}
      </datalist>
      {invalid ? <p className="search-error" id="github-login-error" role="alert">{search.invalid}</p> : null}
      <p id="github-login-note">{search.note}</p>
    </form>
  );
}
