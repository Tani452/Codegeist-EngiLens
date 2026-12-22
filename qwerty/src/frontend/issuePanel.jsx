import React, { useEffect, useState, useCallback } from 'react';
import ForgeReconciler, {
  Button,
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

function prStateAppearance(state) {
  const s = (state || '').toUpperCase();
  if (s === 'MERGED') return 'success';
  if (s === 'OPEN') return 'inprogress';
  return 'default';
}

const IssuePanelApp = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadIntelligence = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const result = await invoke('getIssueIntelligence', {});
      setData(result);
    } catch (err) {
      setData({ error: err.message || 'Failed to load EngiLens analysis.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadIntelligence(false);
  }, [loadIntelligence]);

  if (loading) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" />
        <Text>Analyzing issue across Jira, Confluence, and Bitbucket...</Text>
      </Inline>
    );
  }

  if (data?.error) {
    return (
      <SectionMessage appearance="error" title="EngiLens Error">
        <Text>{data.error}</Text>
      </SectionMessage>
    );
  }

  const risks = data?.risks || [];
  const relatedPages = data?.relatedPages || [];
  const pullRequests = data?.pullRequests || [];
  const warnings = data?.warnings || [];

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="small">EngiLens Intelligence ({data?.issueKey})</Heading>
        <Button
          appearance="primary"
          isDisabled={refreshing}
          onClick={() => loadIntelligence(true)}
        >
          {refreshing ? 'Re-analyzing...' : 'Re-analyze'}
        </Button>
      </Inline>

      {warnings.length > 0 && (
        <SectionMessage appearance="warning" title="Source Warnings">
          <Stack space="space.050">
            {warnings.map((w, idx) => (
              <Text key={idx}>{w}</Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Strong>Detected Risks ({risks.length})</Strong>
        {risks.length === 0 ? (
          <SectionMessage appearance="confirmation">
            <Text>No risks detected for this issue.</Text>
          </SectionMessage>
        ) : (
          risks.map((risk, idx) => (
            <Stack key={idx} space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={severityAppearance(risk.severity)}>
                  {(risk.severity || 'medium').toUpperCase()}
                </Lozenge>
                <Strong>{risk.title}</Strong>
              </Inline>
              {(risk.evidence || []).map((ev, eIdx) => (
                <Text key={eIdx}>• {ev}</Text>
              ))}
            </Stack>
          ))
        )}
      </Stack>

      <Stack space="space.100">
        <Strong>Related Confluence Pages ({relatedPages.length})</Strong>
        {relatedPages.length === 0 ? (
          <Text>No Confluence pages in Engineering mention {data?.issueKey}.</Text>
        ) : (
          relatedPages.map((page) => (
            <Text key={page.id}>• {page.title}</Text>
          ))
        )}
      </Stack>

      <Stack space="space.100">
        <Strong>Related Bitbucket Pull Requests ({pullRequests.length})</Strong>
        {pullRequests.length === 0 ? (
          <Text>No Bitbucket pull requests mention {data?.issueKey}.</Text>
        ) : (
          pullRequests.map((pr) => (
            <Inline key={pr.id} space="space.100" alignBlock="center">
              <Lozenge appearance={prStateAppearance(pr.state)}>{pr.state}</Lozenge>
              {pr.url ? (
                <Link href={pr.url} openNewTab>
                  PR #{pr.id}: {pr.title}
                </Link>
              ) : (
                <Text>
                  PR #{pr.id}: {pr.title}
                </Text>
              )}
            </Inline>
          ))
        )}
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
