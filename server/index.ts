import express, { type NextFunction, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Load optional .env configuration without extra dependencies (Node 20.12+).
try {
  const loader = (process as NodeJS.Process & { loadEnvFile?: (file?: string) => void }).loadEnvFile;
  loader?.();
} catch {
  // No .env file: the rule engine works with defaults.
}
import { analyzeProject } from '../shared/rules';
import { profileProject } from '../shared/catalog';
import { analysisToMarkdown, reportFilename } from '../shared/report';
import { ENGINE_VERSION, RULE_ENGINE_VERSION } from '../shared/types';
import type { Analysis } from '../shared/types';
import {
  addAnalysis,
  clearAnalyses,
  deleteAnalysis,
  getAnalysis,
  initStore,
  listAnalyses,
  replaceWithDemo,
  updateAnalysis,
} from './store';
import { seedDemoAnalyses } from './seed';
import {
  analyzeSchema,
  explainSchema,
  formatZodError,
  githubInspectSchema,
  pythonAnalyzeSchema,
} from './schemas';
import { GithubInspectionError, inspectGithubRepository } from './github';
import { explainAnalysis, llmConfigured, llmModelName } from './llm';
import { getPythonServiceMode, PythonServiceError, runPythonAnalysis } from './pythonService';

const app = express();
const PORT = Number(process.env.PORT) || 8787;

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const asyncRoute =
  (handler: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    engineVersion: ENGINE_VERSION,
    ruleEngineVersion: RULE_ENGINE_VERSION,
    llmConfigured: llmConfigured(),
    llmModel: llmConfigured() ? llmModelName() : undefined,
    storage: 'json-file',
    pythonMode: getPythonServiceMode(),
  });
});

app.get('/api/analyses', (_req, res) => {
  res.json({ analyses: listAnalyses() });
});

app.get('/api/analyses/:id', (req, res) => {
  const analysis = getAnalysis(req.params.id);
  if (!analysis) {
    res.status(404).json({ error: 'Analysis not found.' });
    return;
  }
  res.json(analysis);
});

app.get('/api/analyses/:id/report.md', (req, res) => {
  const analysis = getAnalysis(req.params.id);
  if (!analysis) {
    res.status(404).json({ error: 'Analysis not found.' });
    return;
  }
  const markdown = analysisToMarkdown(analysis);
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${reportFilename(analysis.project.name, analysis.createdAt)}"`);
  res.send(markdown);
});

app.post(
  '/api/analyze',
  asyncRoute(async (req, res) => {
    const parsed = analyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const { project, target } = parsed.data;
    if (project.dependencies.length === 0) {
      // Allowed: the engine returns "insufficient information" instead of pretending.
    }
    const profile = profileProject({
      name: project.name,
      description: project.description,
      repoUrl: project.repoUrl,
      source: project.source,
      dependencies: project.dependencies,
      config: project.config,
      inspection: project.inspection,
    });
    const analysis = analyzeProject(profile, target);
    analysis.id = randomUUID();
    analysis.createdAt = new Date().toISOString();
    await addAnalysis(analysis);
    res.status(201).json(analysis);
  }),
);


app.post('/api/python/analyze', asyncRoute(async (req, res) => {
  const parsed = pythonAnalyzeSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      status: 'error',
      error: formatZodError(parsed.error),
    });
    return;
  }

  try {
    const result = await runPythonAnalysis(parsed.data);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof PythonServiceError) {
      res.status(error.status).json({
        status: 'error',
        error: error.message,
        mode: getPythonServiceMode(),
      });
      return;
    }
    console.error('[api] Unexpected Python integration error:', error);
    res.status(500).json({
      status: 'error',
      error: 'Python analysis could not be started.',
      mode: getPythonServiceMode(),
    });
  }
}));

app.delete(
  '/api/analyses/:id',
  asyncRoute(async (req, res) => {
    const removed = await deleteAnalysis(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Analysis not found.' });
      return;
    }
    res.status(204).end();
  }),
);

app.post(
  '/api/analyses/:id/explain',
  asyncRoute(async (req, res) => {
    const parsed = explainSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const analysis = getAnalysis(req.params.id);
    if (!analysis) {
      res.status(404).json({ error: 'Analysis not found.' });
      return;
    }
    if (!llmConfigured()) {
      res.status(503).json({
        error: 'LLM explanations are not configured. Set OPENAI_API_KEY on the server to enable this optional feature.',
        ruleEngineAvailable: true,
      });
      return;
    }
    try {
      const text = await explainAnalysis(analysis);
      const updated = await updateAnalysis(analysis.id, (current) => ({
        ...current,
        llm: { status: 'generated', text },
      }));
      res.json(updated);
    } catch (error) {
      const message = (error as Error).message;
      const updated = await updateAnalysis(analysis.id, (current) => ({
        ...current,
        llm: { status: 'error', error: message },
      }));
      res.status(502).json({ error: message, analysis: updated });
    }
  }),
);

app.post(
  '/api/inspect/github',
  asyncRoute(async (req, res) => {
    const parsed = githubInspectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    try {
      const result = await inspectGithubRepository(parsed.data.url);
      res.json(result);
    } catch (error) {
      if (error instanceof GithubInspectionError) {
        res.status(error.status).json({ error: error.message, hint: error.hint, fallback: 'manual-input' });
        return;
      }
      throw error;
    }
  }),
);

app.post(
  '/api/data/clear',
  asyncRoute(async (_req, res) => {
    await clearAnalyses();
    res.json({ ok: true, analyses: [] });
  }),
);

app.post(
  '/api/data/seed',
  asyncRoute(async (_req, res) => {
    const analyses = await replaceWithDemo(seedDemoAnalyses);
    res.json({ ok: true, analyses });
  }),
);

// Serve the built SPA in production. In development, Vite serves the UI.
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text')
      .send('AccelGuard API is running. Start the UI with `npm run dev` (Vite) or build it with `npm run build`.');
  });
}

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'API route not found.' });
    return;
  }
  res.status(404).type('text').send('Not found');
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[api] Unhandled error:', error);
  if (res.headersSent) return;
  if (error instanceof SyntaxError && 'body' in error) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  res.status(500).json({ error: 'Internal server error. Check the server console for details.' });
});

async function start(): Promise<void> {
  await initStore(seedDemoAnalyses);
  const server = app.listen(PORT, () => {
    const count = listAnalyses().length;
    console.log(`\n  AccelGuard API · http://localhost:${PORT}`);
    console.log(`  Engine ${ENGINE_VERSION} · ${RULE_ENGINE_VERSION}`);
    console.log(`  Stored analyses: ${count}`);
    console.log(`  LLM explanations: ${llmConfigured() ? `enabled (${llmModelName()})` : 'disabled (rule engine only)'}`);
    if (fs.existsSync(path.join(distDir, 'index.html'))) {
      console.log(`  Serving built UI from ${distDir}\n`);
    } else {
      console.log('  UI not built. Run `npm run dev` for the Vite dev server.\n');
    }
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`[server] Port ${PORT} is already in use. Set PORT to another value.`);
    } else {
      console.error('[server] Failed to start:', error);
    }
    process.exit(1);
  });
}

start().catch((error) => {
  console.error('[server] Startup failed:', error);
  process.exit(1);
});

export type { Analysis };
