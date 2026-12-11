import type { Analysis } from '../shared/types';

export function llmConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

export function llmModelName(): string {
  return process.env.OPENAI_MODEL || 'gpt-4o-mini';
}

/**
 * Optional explanation layer. It receives the deterministic findings and is
 * instructed not to change the verdict or introduce new compatibility facts.
 * The core product never depends on this function.
 */
export async function explainAnalysis(analysis: Analysis): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('LLM explanations are not configured. The rule-based report is fully available without a key.');
  }
  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = llmModelName();

  const compact = {
    project: analysis.project.name,
    target: analysis.target,
    verdict: analysis.verdict,
    risk: analysis.risks,
    findings: analysis.findings.map((finding) => ({
      title: finding.title,
      severity: finding.severity,
      component: finding.component,
      explanation: finding.explanation,
      evidence: finding.evidence,
      nextStep: finding.nextStep,
      confidence: finding.confidence,
      status: finding.status,
      mitigation: finding.mitigation
        ? {
            strategy: finding.mitigation.strategy,
            summary: finding.mitigation.summary,
            tradeoff: finding.mitigation.tradeoff,
          }
        : undefined,
    })),
    unknowns: analysis.unknowns,
    limitations: analysis.limitations,
  };

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 700,
        messages: [
          {
            role: 'system',
            content:
              'You are a cautious GPU compatibility engineer. Summarize the supplied deterministic AccelGuard findings for a developer. Use ONLY the provided evidence. Do not invent version support, performance numbers, or hardware facts. Do not change the verdict. Clearly separate confirmed evidence from items needing verification. Write 3 short paragraphs: (1) overall situation, (2) the most important blockers and why, (3) practical order of operations. Keep it under 220 words. No markdown headings.',
          },
          { role: 'user', content: JSON.stringify(compact) },
        ],
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    throw new Error(`Could not reach the LLM provider: ${(error as Error).message}`);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`LLM provider returned HTTP ${response.status}. ${detail.slice(0, 200)}`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('The LLM provider returned an empty explanation.');
  return text;
}
