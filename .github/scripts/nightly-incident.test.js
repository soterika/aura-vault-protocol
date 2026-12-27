const test = require('node:test');
const assert = require('node:assert/strict');
const { handleNightlyIncident, INCIDENT_LABEL } = require('./nightly-incident');

function createMockGitHub(initialIssues = []) {
  const issues = initialIssues.map((issue) => ({ ...issue }));
  const comments = [];
  let nextNumber = issues.reduce((max, i) => Math.max(max, i.number), 100) + 1;

  const github = {
    rest: {
      issues: {
        async listForRepo({ state }) {
          return { data: issues.filter((i) => !state || i.state === state) };
        },
        async create({ title, body, labels }) {
          const created = { number: nextNumber++, state: 'open', title, body, labels };
          issues.push(created);
          return { data: created };
        },
        async update({ issue_number, body, state, state_reason }) {
          const target = issues.find((i) => i.number === issue_number);
          assert.ok(target, `Issue #${issue_number} not found`);
          if (body !== undefined) target.body = body;
          if (state !== undefined) target.state = state;
          if (state_reason !== undefined) target.state_reason = state_reason;
          return { data: target };
        },
        async createComment({ issue_number, body }) {
          comments.push({ issue_number, body });
          return { data: { issue_number, body } };
        },
      },
    },
    _issues: issues,
    _comments: comments,
  };

  return github;
}

test('groups consecutive nightly failures, deduplicates retries, recovers, and leaves unrelated issues untouched', async () => {
  const unrelatedHuman = {
    number: 1,
    state: 'open',
    title: 'Manual bug report',
    body: 'User reported issue',
    labels: ['bug'],
  };
  const unrelatedBranch = {
    number: 2,
    state: 'open',
    title: 'Nightly build failing on release (Nightly deployable build)',
    body: '<!-- nightly-incident: workflow=Nightly deployable build; branch=release -->\nFailed',
    labels: [INCIDENT_LABEL],
  };

  const github = createMockGitHub([unrelatedHuman, unrelatedBranch]);
  const repo = { owner: 'soterika', repo: 'aura-vault-protocol' };
  const base = { github, repo, workflow: 'Nightly deployable build', branch: 'main' };

  // 1. Initial failure creates one incident
  const r1 = await handleNightlyIncident({
    ...base,
    status: 'failure',
    runId: 1001,
    runNumber: 10,
    runAttempt: 1,
    runUrl: 'https://github.com/soterika/aura-vault-protocol/actions/runs/1001',
    stages: { backend: 'success', frontend: 'failure', vault: 'skipped', migration: 'skipped' },
  });
  assert.equal(r1.action, 'created');

  // 2. Duplicate delivery for same runId + attempt is skipped
  const r2 = await handleNightlyIncident({
    ...base,
    status: 'failure',
    runId: 1001,
    runNumber: 10,
    runAttempt: 1,
    runUrl: 'https://github.com/soterika/aura-vault-protocol/actions/runs/1001',
    stages: { backend: 'success', frontend: 'failure', vault: 'skipped', migration: 'skipped' },
  });
  assert.equal(r2.action, 'duplicate_skipped');
  assert.equal(r2.issueNumber, r1.issueNumber);

  // 3. Another failure appends to the same incident
  const r3 = await handleNightlyIncident({
    ...base,
    status: 'failure',
    runId: 1002,
    runNumber: 11,
    runAttempt: 1,
    runUrl: 'https://github.com/soterika/aura-vault-protocol/actions/runs/1002',
    stages: { backend: 'success', frontend: 'success', vault: 'failure', migration: 'skipped' },
  });
  assert.equal(r3.action, 'appended');
  assert.equal(r3.issueNumber, r1.issueNumber);

  const incident = github._issues.find((i) => i.number === r1.issueNumber);
  assert.match(incident.body, /failing stage\(s\): frontend/);
  assert.match(incident.body, /failing stage\(s\): vault/);

  // 4. First green run records recovery and closes only the matching incident
  const r4 = await handleNightlyIncident({
    ...base,
    status: 'success',
    runId: 1003,
    runNumber: 12,
    runAttempt: 1,
    runUrl: 'https://github.com/soterika/aura-vault-protocol/actions/runs/1003',
  });
  assert.equal(r4.action, 'closed');
  assert.deepEqual(r4.issueNumbers, [r1.issueNumber]);
  assert.equal(incident.state, 'closed');
  assert.equal(github._comments.length, 1);
  assert.match(github._comments[0].body, /Recovered on run \[#12 \(attempt 1\)\]/);

  // 5. Unrelated issues remain open and untouched
  assert.equal(unrelatedHuman.state, 'open');
  assert.equal(unrelatedBranch.state, 'open');
});
