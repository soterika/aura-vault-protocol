const INCIDENT_LABEL = 'nightly-build-failure';

function buildIncidentMarker(workflow, branch) {
  return `<!-- nightly-incident: workflow=${workflow}; branch=${branch} -->`;
}

function buildAttemptMarker(runId, runAttempt) {
  return `<!-- run:${runId}:${runAttempt} -->`;
}

function getFailingStages(stages = {}) {
  const failed = Object.entries(stages)
    .filter(([, outcome]) => outcome === 'failure')
    .map(([name]) => name);
  return failed.length > 0 ? failed.join(', ') : 'unknown';
}

async function listOpenIncidents(github, repo) {
  const params = { ...repo, state: 'open', labels: INCIDENT_LABEL, per_page: 100 };
  if (typeof github.paginate === 'function') {
    return github.paginate(github.rest.issues.listForRepo, params);
  }
  const res = await github.rest.issues.listForRepo(params);
  return res.data || [];
}

async function handleNightlyIncident({
  github,
  repo,
  workflow,
  branch,
  status,
  runId,
  runNumber,
  runAttempt = 1,
  runUrl,
  stages = {},
}) {
  const incidentMarker = buildIncidentMarker(workflow, branch);
  const attemptMarker = buildAttemptMarker(runId, runAttempt);
  const openIssues = await listOpenIncidents(github, repo);

  const matching = openIssues.filter(
    (issue) =>
      Array.isArray(issue.labels) &&
      issue.labels.some((l) => (typeof l === 'string' ? l : l.name) === INCIDENT_LABEL) &&
      typeof issue.body === 'string' &&
      issue.body.includes(incidentMarker)
  );

  if (status === 'failure') {
    const failingStages = getFailingStages(stages);
    const entry = `- Run [#${runNumber} (attempt ${runAttempt})](${runUrl}) — failing stage(s): ${failingStages} ${attemptMarker}`;

    if (matching.length === 0) {
      const title = `Nightly build failing on ${branch} (${workflow})`;
      const body = [
        incidentMarker,
        `Automated incident for consecutive \`${workflow}\` failures on \`${branch}\`.`,
        '',
        '### Failed runs',
        entry,
      ].join('\n');

      const created = await github.rest.issues.create({
        ...repo,
        title,
        body,
        labels: [INCIDENT_LABEL],
      });
      return { action: 'created', issueNumber: created.data.number };
    }

    const incident = matching[0];
    if (incident.body.includes(attemptMarker)) {
      return { action: 'duplicate_skipped', issueNumber: incident.number };
    }

    await github.rest.issues.update({
      ...repo,
      issue_number: incident.number,
      body: `${incident.body}\n${entry}`,
    });
    return { action: 'appended', issueNumber: incident.number };
  }

  if (status === 'success') {
    if (matching.length === 0) {
      return { action: 'noop' };
    }

    const closed = [];
    for (const incident of matching) {
      const recoveryBody = `Recovered on run [#${runNumber} (attempt ${runAttempt})](${runUrl}). ${attemptMarker}`;
      await github.rest.issues.createComment({
        ...repo,
        issue_number: incident.number,
        body: recoveryBody,
      });
      await github.rest.issues.update({
        ...repo,
        issue_number: incident.number,
        state: 'closed',
        state_reason: 'completed',
      });
      closed.push(incident.number);
    }
    return { action: 'closed', issueNumbers: closed };
  }

  return { action: 'ignored' };
}

module.exports = {
  INCIDENT_LABEL,
  buildIncidentMarker,
  buildAttemptMarker,
  getFailingStages,
  handleNightlyIncident,
};
