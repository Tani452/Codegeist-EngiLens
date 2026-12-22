import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Badge,
  Button,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text
} from '@forge/react';
import { invoke } from '@forge/bridge';

function severityAppearance(severity) {
  if (severity === 'high') return 'removed';
  if (severity === 'medium') return 'moved';
  return 'default';
}

const ProjectPageApp = () => {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);

  const loadDashboard = useCallback(async (forceScan = false) => {
    if (forceScan) {
      setScanning(true);
    } else {
      setLoading(true);
    }

    try {
      const result = await invoke('getProjectDashboard', { forceScan });
      setDashboard(result);
    } catch (err) {
      setDashboard({ error: err.message || 'Failed to load EngiLens Dashboard.' });
    } finally {
      setLoading(false);
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="large" />
        <Text>Loading EngiLens Dashboard...</Text>
      </Inline>
    );
  }

  if (dashboard?.error) {
    return (
      <SectionMessage appearance="error" title="Dashboard Error">
        <Text>{dashboard.error}</Text>
      </SectionMessage>
    );
  }

  const counts = dashboard?.counts || { total: 0, high: 0, medium: 0, low: 0 };
  const topRisks = dashboard?.topRisks || [];
  const newRisks = dashboard?.newRisks || [];

  const head = {
    cells: [
      { key: 'severity', content: 'Severity', isSortable: false },
      { key: 'type', content: 'Type', isSortable: false },
      { key: 'issues', content: 'Issues', isSortable: false },
      { key: 'summary', content: 'Risk & Evidence', isSortable: false },
      { key: 'action', content: 'Suggested Action', isSortable: false }
    ]
  };

  const rows = topRisks.map((risk, idx) => ({
    key: risk.id || String(idx),
    cells: [
      {
        key: 'severity',
        content: (
          <Lozenge appearance={severityAppearance(risk.severity)}>
            {(risk.severity || 'medium').toUpperCase()}
          </Lozenge>
        )
      },
      {
        key: 'type',
        content: <Text>{risk.type}</Text>
      },
      {
        key: 'issues',
        content: (
          <Inline space="space.050">
            {(risk.issueKeys || []).map((key) => (
              <Link key={key} href={`/browse/${key}`}>
                {key}
              </Link>
            ))}
          </Inline>
        )
      },
      {
        key: 'summary',
        content: (
          <Stack space="space.050">
            <Strong>{risk.title}</Strong>
            <Text>{(risk.evidence || []).join(' | ')}</Text>
          </Stack>
        )
      },
      {
        key: 'action',
        content: <Text>{risk.suggestedAction}</Text>
      }
    ]
  }));

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading size="large">
            EngiLens Dashboard — {dashboard?.projectKey || 'ENG'}
          </Heading>
          <Text>
            Last scan:{' '}
            {dashboard?.lastScanAt
              ? new Date(dashboard.lastScanAt).toLocaleString()
              : 'Not yet scanned'}
          </Text>
        </Stack>
        <Button
          appearance="primary"
          isDisabled={scanning}
          onClick={() => loadDashboard(true)}
        >
          {scanning ? 'Scanning...' : 'Run Scan Now'}
        </Button>
      </Inline>

      <Inline space="space.200" alignBlock="center">
        <Inline space="space.050" alignBlock="center">
          <Strong>Total Active:</Strong>
          <Badge appearance="primary">{counts.total}</Badge>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Lozenge appearance="removed">HIGH</Lozenge>
          <Badge appearance="important">{counts.high}</Badge>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Lozenge appearance="moved">MEDIUM</Lozenge>
          <Badge>{counts.medium}</Badge>
        </Inline>
        <Inline space="space.050" alignBlock="center">
          <Lozenge appearance="default">LOW</Lozenge>
          <Badge>{counts.low}</Badge>
        </Inline>
      </Inline>

      <Stack space="space.100">
        <Heading size="medium">New Since Last Scan ({newRisks.length})</Heading>
        {newRisks.length === 0 ? (
          <SectionMessage appearance="information">
            <Text>No new risks detected in the latest scan.</Text>
          </SectionMessage>
        ) : (
          newRisks.map((risk, idx) => (
            <Inline key={risk.id || idx} space="space.100" alignBlock="center">
              <Lozenge appearance={severityAppearance(risk.severity)}>
                {(risk.severity || 'medium').toUpperCase()}
              </Lozenge>
              <Text>{risk.title}</Text>
            </Inline>
          ))
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="medium">Top Project Risks</Heading>
        {topRisks.length === 0 ? (
          <EmptyState
            header="No active project risks"
            description="Your project looks healthy across Jira, Confluence, and Bitbucket."
          />
        ) : (
          <DynamicTable head={head} rows={rows} />
        )}
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectPageApp />
  </React.StrictMode>
);
