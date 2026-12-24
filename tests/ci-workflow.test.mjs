import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const folder = new URL("../.github/workflows/", import.meta.url);
const workflows = new Map(await Promise.all((await readdir(folder)).map(async (name) => [
  name,
  (await readFile(new URL(name, folder), "utf8")).replaceAll("\r\n", "\n"),
])));
const workflow = workflows.get("ci.yml");
const pages = workflows.get("pages.yml");

function workflowActions(source) {
  return [...source.matchAll(
    /^\s*uses:\s+([^@\s]+)@([^\s#]+)\s+#\s+(v\d+\.\d+\.\d+)\s*$/gm,
  )].map((match) => ({
    source: match[1],
    reference: match[2],
    version: match[3],
  }));
}

test("pins every CI action to an immutable commit with release provenance", () => {
  for (const [name, source] of workflows) {
    const declaredActions = [...source.matchAll(/^\s*uses:\s+(.+)$/gm)];
    const pinnedActions = workflowActions(source);

    assert.ok(declaredActions.length > 0, name);
    assert.equal(pinnedActions.length, declaredActions.length, name);
    for (const action of pinnedActions) {
      assert.match(action.reference, /^[0-9a-f]{40}$/);
    }
  }
});

test("keeps the core GitHub actions on the modern runtime generation", () => {
  const actions = new Map(
    workflowActions(workflow).map((action) => [action.source, action]),
  );

  for (const source of ["actions/checkout", "actions/setup-node"]) {
    const action = actions.get(source);
    assert.ok(action, `${source} must remain in the workflow`);
    assert.ok(Number(action.version.slice(1).split(".")[0]) >= 7);
  }
});

function workflowJobs(source) {
  const jobs = source.slice(source.indexOf("\njobs:\n") + "\njobs:\n".length);
  const starts = [...jobs.matchAll(/^ {2}([a-z][\w-]*):$/gm)];
  return new Map(starts.map((match, index) => [
    match[1],
    jobs.slice(match.index, starts[index + 1]?.index),
  ]));
}

test("keeps the name that branch protection requires", () => {
  const verify = workflowJobs(workflow).get("verify");

  assert.ok(verify);
  assert.match(verify, /^ {4}name: Verify application$/m);
  assert.doesNotMatch(verify, /^ {4}if:/m);
  for (const command of ["npm ci", "npm run lint", "npx tsc --noEmit", "npm test"]) {
    assert.match(verify, new RegExp(`^ {8}run: ${command}$`, "m"));
  }
});

test("audits production dependencies in a visible job that also runs weekly", () => {
  const jobs = workflowJobs(workflow);
  const audit = jobs.get("audit");

  assert.ok(audit);
  assert.match(audit, /^ {4}name: Audit production dependencies$/m);
  assert.match(audit, /^ {8}run: npm audit --omit=dev --audit-level=high$/m);
  assert.doesNotMatch(audit, /continue-on-error|\|\| true/);
  assert.doesNotMatch(jobs.get("verify"), /npm audit/);
  assert.match(workflow, /^ {2}schedule:\n(?: {4}#.*\n)* {4}- cron: "\d+ \d+ \* \* [0-6]"$/m);
});

test("builds the static site on every pull request and publishes it only from main", () => {
  const jobs = workflowJobs(pages);
  const [build, deploy] = [jobs.get("build"), jobs.get("deploy")];

  assert.match(pages, /^ {2}pull_request:$/m);
  assert.match(pages, /^permissions:\n {2}contents: read\n/m);
  assert.match(build, /run: npm run build:pages/);
  assert.match(build, /run: node scripts\/check-pages\.mjs \.pages\/out/);
  assert.match(build, /run: npm run check:screen/);
  assert.doesNotMatch(build, /pages: write|id-token|continue-on-error/);
  assert.match(deploy, /^ {4}if: github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'$/m);
  assert.match(deploy, /^ {4}needs: build$/m);
  assert.match(deploy, /^ {6}pages: write\n {6}id-token: write$/m);
});

test("gives the token of the workflow to the reading of the examples and to nothing else", () => {
  assert.equal([...pages.matchAll(/github\.token|secrets\./g)].length, 1);
  assert.match(pages, /run: npm run featured\n {8}env:\n {10}GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
});
