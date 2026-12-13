import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  FileCode2,
  FlaskConical,
  Github,
  GitBranch,
  Loader2,
  Plus,
  ScanLine,
  ShieldCheck,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import type {
  Dependency,
  GithubManifest,
  GithubInspectionResult,
  InputSource,
  InspectionInfo,
  ProjectConfig,
  RepoMeta,
  TargetEnvironment,
} from '@shared/types';
import { PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS as pythonManifestPreviewMaxCodePoints } from '@shared/types';
import { dedupeDependencies, detectSignals, lookupCatalog } from '@shared/catalog';
import { detectManifestKind, parseManifest, type ManifestKind } from '@shared/parser';
import { environmentCompleteness, missingEnvFields } from '@shared/environment';
import { DEMO_NOTE, demoProjectDraft, demoTarget } from '@shared/demo';
import { useToast } from '../components/Toast';
import { useData } from '../components/providers';
import { EnvironmentForm } from '../components/EnvironmentForm';
import {
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  Field,
  InlineAlert,
  Input,
  PageHeader,
  Segmented,
  Select,
  Textarea,
  Toggle,
} from '../components/ui';
import { Badge, PresetBadge, VendorBadge } from '../components/badges';
import { api, ApiError, type PythonAnalysisResponse, type PythonAnalyzeRequest } from '../lib/api';
import { formatPythonRiskLabel } from '../lib/pythonRisk';
import {
  buildGitHubPythonProjectRequest,
  isGitHubManifestPreviewable,
  resolvePastedPythonManifest,
} from '../lib/pythonManifest';
import { consumeAnalysisDraft, getCurrentEnvironment, getDefaultEnvironment } from '../lib/storage';
import { classNames } from '../lib/utils';

type SourceTab = 'github' | 'paste' | 'upload';
type PasteFormat = 'auto' | 'requirements' | 'pyproject';

const frameworkLabels: Record<string, string> = {
  pytorch: 'PyTorch',
  tensorflow: 'TensorFlow',
  jax: 'JAX',
  onnxruntime: 'ONNX Runtime',
  openvino: 'OpenVINO',
  paddle: 'PaddlePaddle',
  mxnet: 'MXNet',
};

const humanizeFilename = (name: string): string =>
  name
    .replace(/\.(txt|toml|py|ya?ml)$/i, '')
    .replace(/^requirements[-_.]?/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase()) || 'Untitled project';

const normalizeOperatingSystem = (value?: string): 'linux' | 'windows' | 'macos' | null => {
  const normalized = value?.trim().toLowerCase() ?? '';
  if (normalized.includes('windows')) return 'windows';
  if (normalized.includes('mac') || normalized.includes('darwin')) return 'macos';
  if (normalized.includes('linux') || normalized.includes('ubuntu') || normalized.includes('debian')) return 'linux';
  return null;
};

const createTransportId = (prefix: 'project' | 'target'): string => {
  const randomId = globalThis.crypto?.randomUUID?.();
  return randomId ? `${prefix}-${randomId}` : `${prefix}-${Date.now()}`;
};

export function NewAnalysis() {
  const navigate = useNavigate();
  const { push } = useToast();
  const { reload } = useData();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [source, setSource] = useState<InputSource>('manual');
  const [sourceTab, setSourceTab] = useState<SourceTab>('github');
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [manifestText, setManifestText] = useState('');
  const [githubManifests, setGithubManifests] = useState<GithubManifest[]>([]);
  const [selectedGithubManifestPath, setSelectedGithubManifestPath] = useState('');
  const [config, setConfig] = useState<ProjectConfig>({});
  const [inspection, setInspection] = useState<InspectionInfo | null>(null);
  const [repoMeta, setRepoMeta] = useState<RepoMeta | null>(null);
  const [cuFileCount, setCuFileCount] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [target, setTarget] = useState<TargetEnvironment>(() => getCurrentEnvironment() ?? getDefaultEnvironment());

  const [inspecting, setInspecting] = useState(false);
  const [githubError, setGithubError] = useState<{ message: string; hint?: string } | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [pasteFormat, setPasteFormat] = useState<PasteFormat>('auto');
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [uploadedFile, setUploadedFile] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [depName, setDepName] = useState('');
  const [depSpec, setDepSpec] = useState('');
  const [depError, setDepError] = useState<string | null>(null);
  const [demoLoaded, setDemoLoaded] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pythonResult, setPythonResult] = useState<PythonAnalysisResponse | null>(null);
  const [pythonSubmitting, setPythonSubmitting] = useState(false);

  useEffect(() => {
    const draft = consumeAnalysisDraft();
    if (!draft) return;
    if (draft.target) setTarget(draft.target);
    if (draft.project) {
      const project = draft.project;
      setName(project.name ?? '');
      setDescription(project.description ?? '');
      setRepoUrl(project.repoUrl ?? '');
      if (project.dependencies) setDependencies(project.dependencies);
      if (project.config) setConfig(project.config);
      if (project.source) setSource(project.source);
      if (project.inspection) {
        setInspection({
          method: project.inspection.method ?? 'manual',
          inspectedAt: project.inspection.inspectedAt ?? new Date().toISOString(),
          files: project.inspection.files ?? [],
          limitations: project.inspection.limitations ?? [],
          repo: project.inspection.repo,
        });
        if (project.inspection.repo) setRepoMeta(project.inspection.repo);
      }
    }
    if (draft.sourceTab) setSourceTab(draft.sourceTab);
    if (draft.demo) setDemoLoaded(true);
  }, []);

  const signals = useMemo(() => detectSignals(dependencies, config), [dependencies, config]);
  const completeness = environmentCompleteness(target);
  const missing = missingEnvFields(target);
  const nameError = submitted && !name.trim() ? 'Project name is required.' : undefined;
  const targetNameError = submitted && !target.name.trim() ? 'Target environment label is required.' : undefined;
  const isGitHubPythonPreview = source === 'github' && sourceTab === 'github';
  const selectedGithubManifest = githubManifests.find(
    (manifest) => manifest.path === selectedGithubManifestPath,
  );
  const selectedGithubManifestIsPreviewable = isGitHubManifestPreviewable(selectedGithubManifest);
  const githubPythonPreviewMessage = (() => {
    if (selectedGithubManifest?.previewStatus === 'too_large') {
      return `${selectedGithubManifest.path} exceeds the ${pythonManifestPreviewMaxCodePoints.toLocaleString()}-code-point Python preview limit. Choose another manifest or paste a smaller section.`;
    }
    if (selectedGithubManifest?.previewStatus === 'source_path_too_long') {
      return `${selectedGithubManifest.path} exceeds the source path limit and cannot be sent for Python preview.`;
    }
    if (selectedGithubManifest?.previewStatus === 'unsupported') {
      return `${selectedGithubManifest.path} is not supported by the Python preview. setup.py remains available for dependency inspection only.`;
    }
    if (selectedGithubManifest?.previewStatus === 'empty') {
      return `${selectedGithubManifest.path} is empty and cannot be sent for Python preview.`;
    }
    if (selectedGithubManifestIsPreviewable) {
      return `Only ${selectedGithubManifest?.path} will be sent; other manifests will not be combined.`;
    }
    if (githubManifests.length === 0) {
      return 'Inspect a repository to load original manifest content for Python preview.';
    }
    const hasPreviewableManifest = githubManifests.some(isGitHubManifestPreviewable);
    if (!hasPreviewableManifest) {
      const limitations: string[] = [];
      if (githubManifests.some((manifest) => manifest.previewStatus === 'too_large')) {
        limitations.push(`files over ${pythonManifestPreviewMaxCodePoints.toLocaleString()} Unicode code points are unavailable`);
      }
      if (githubManifests.some((manifest) => manifest.previewStatus === 'source_path_too_long')) {
        limitations.push('one or more manifest paths exceed the Python source path limit');
      }
      if (githubManifests.some((manifest) => manifest.previewStatus === 'unsupported')) {
        limitations.push('setup.py is unsupported for Python preview');
      }
      if (githubManifests.some((manifest) => manifest.previewStatus === 'empty')) {
        limitations.push('empty manifests cannot be previewed');
      }
      const reason = limitations.length > 0 ? ` ${limitations.join('; ')}.` : '';
      return `No supported manifest is available for Python preview.${reason} Paste a supported manifest instead.`;
    }
    return 'Select one supported manifest for Python preview. Multiple manifest files are never combined.';
  })();

  const applyManifestText = (text: string, kind: ManifestKind, fileName: string, method: 'manual' | 'file-upload') => {
    const parsed = parseManifest(text, kind, fileName);
    setManifestText(text);
    setGithubManifests([]);
    setSelectedGithubManifestPath('');
    setDependencies(parsed);

    setConfig({});
    setSource(kind === 'pyproject' ? 'pyproject' : 'requirements');
    setInspection({
      method,
      inspectedAt: new Date().toISOString(),
      files: [fileName],
      limitations: [
        method === 'file-upload'
          ? `Dependencies were parsed from the uploaded file ${fileName}; no repository or source code was inspected.`
          : `Dependencies were parsed from pasted manifest content (${fileName}); no repository was inspected.`,
        'Only declared Python dependencies were parsed. Build scripts, source imports, and system packages were not analyzed.',
      ],
    });
    setRepoMeta(null);
    setCuFileCount(0);
    setWarnings([]);
    setGithubError(null);
    setDemoLoaded(false);
    if (parsed.length === 0) {
      push({
        title: 'No dependencies parsed',
        message: 'Check the manifest format or add dependencies manually.',
        tone: 'warning',
      });
    } else {
      push({ title: `${parsed.length} dependencies parsed`, message: `Source: ${fileName}`, tone: 'success' });
    }
  };

  const handleGithubInspect = async () => {
    if (!repoUrl.trim()) {
      setGithubError({ message: 'Enter a public GitHub repository URL first.' });
      return;
    }
    setInspecting(true);
    setSource('github');
    setGithubManifests([]);
    setSelectedGithubManifestPath('');
    setManifestText('');
    setGithubError(null);
    setWarnings([]);
    try {
      const result: GithubInspectionResult = await api.inspectGithub(repoUrl.trim());
      setRepoMeta(result.repo);
      setCuFileCount(result.cuFileCount);
      setWarnings(result.warnings);
      setInspection(result.project.inspection);
      setName(result.project.name);
      setDescription(result.project.description ?? '');
      setDependencies(result.project.dependencies);
      setGithubManifests(result.project.manifests);
      setSelectedGithubManifestPath('');
      setManifestText('');
      setConfig(result.project.config);
      setSource('github');
      setRepoUrl(result.repo.htmlUrl);
      setSourceTab('github');
      setDemoLoaded(false);
      push({
        title: result.project.dependencies.length > 0 ? `Repository inspected` : 'Repository read, but no dependencies found',
        message: `${result.project.dependencies.length} dependencies parsed from ${result.project.inspection.files.length} manifest file(s).`,
        tone: result.project.dependencies.length > 0 ? 'success' : 'warning',
      });
    } catch (error) {
      const apiError = error as ApiError;
      setGithubError({ message: apiError.message, hint: apiError.hint });
      push({ title: 'Repository inspection failed', message: apiError.message, tone: 'error' });
    } finally {
      setInspecting(false);
    }
  };

  const handlePasteParse = () => {
    setPasteError(null);
    const pastedManifest = resolvePastedPythonManifest(pasteText, pasteFormat);
    if (!pastedManifest) {
      setPasteError('Paste a supported Python manifest first.');
      return;
    }
    applyManifestText(pastedManifest.content, pastedManifest.kind, pastedManifest.fileName, 'manual');
  };

  const handleFile = async (file: File) => {
    setUploadError(null);
    if (file.size > 1024 * 1024) {
      setUploadError('File is larger than 1 MB. Paste the relevant dependency section instead.');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setUploadError('The file is empty.');
        return;
      }
      const kind = detectManifestKind(text, file.name);
      applyManifestText(text, kind, file.name, 'file-upload');
      setUploadedFile(file.name);
      if (!name.trim()) setName(humanizeFilename(file.name));
      setSourceTab('upload');
    } catch {
      setUploadError('Could not read this file. Try a UTF-8 text file.');
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const markManualDependencyEdit = () => {
    setInspection((current) => {
      if (!current) return current;
      const note = 'Dependencies were edited manually after profiling; the listed dependency set may differ from the inspected manifest.';
      if (current.limitations.includes(note)) return current;
      return { ...current, limitations: [...current.limitations, note] };
    });
  };

  const addDependency = () => {
    setDepError(null);
    if (!depName.trim()) {
      setDepError('Dependency name is required.');
      return;
    }
    const entry: Dependency = {
      name: depName.trim(),
      spec: depSpec.trim(),
      raw: `${depName.trim()}${depSpec.trim()}`,
      group: 'core',
      source: 'manual',
    };
    setDependencies((current) => dedupeDependencies([...current, entry]));
    markManualDependencyEdit();
    setDepName('');
    setDepSpec('');
  };

  const removeDependency = (key: string) => {
    setDependencies((current) => current.filter((dep) => dep.name !== key));
    markManualDependencyEdit();
  };

  const loadDemo = () => {
    const project = demoProjectDraft();
    setName(project.name);
    setDescription(project.description ?? '');
    setDependencies(project.dependencies);
    setGithubManifests([]);
    setSelectedGithubManifestPath('');
    setConfig(project.config);
    setSource(project.source);
    setSourceTab('paste');
    setPasteFormat('requirements');
    setPasteText(project.dependencies.map((dep) => `${dep.name}${dep.spec}`).join('\n'));
    setManifestText(project.dependencies.map((dep) => `${dep.name}${dep.spec}`).join('\n'));
    setInspection({
      method: 'file-upload',
      inspectedAt: new Date().toISOString(),
      files: ['requirements.txt', 'requirements-optional.txt'],
      limitations: ['Demonstration scenario: manifest contents were constructed for this example.'],
    });
    setRepoMeta(null);
    setRepoUrl('');
    setCuFileCount(0);
    setWarnings([]);
    setGithubError(null);
    setPasteError(null);
    setUploadError(null);
    setUploadedFile(null);
    setDemoLoaded(true);
    setTarget(demoTarget());
    push({ title: 'Demo scenario loaded', message: 'PyTorch CUDA project → Intel XPU target. Review the inputs, then run the analysis.', tone: 'info' });
  };

  const handleSubmit = async () => {
    setSubmitted(true);
    setSubmitError(null);
    if (!name.trim() || !target.name.trim()) {
      setSubmitError('Complete the required project and environment fields.');
      return;
    }
    setSubmitting(true);
    try {
      const inspectionInfo: InspectionInfo = inspection ?? {
        method: 'manual',
        inspectedAt: new Date().toISOString(),
        files: [],
        limitations: ['Dependencies were entered manually; no repository was inspected.'],
      };
      const analysis = await api.analyze({
        project: {
          name: name.trim(),
          description: description.trim() || undefined,
          repoUrl: repoUrl.trim() || undefined,
          source,
          dependencies,
          config,
          inspection: inspectionInfo,
        },
        target: { ...target, name: target.name.trim() },
      });
      await reload();
      push({ title: 'Analysis complete', message: `${analysis.findings.length} findings generated for ${target.name}.`, tone: 'success' });
      navigate(`/reports/${analysis.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Analysis failed.';
      setSubmitError(message);
      push({ title: 'Analysis failed', message, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePythonSubmit = async () => {
    setSubmitted(true);
    setSubmitError(null);
    setPythonResult(null);
    if (!name.trim() || !target.name.trim()) {
      setSubmitError('Complete the required project and environment fields.');
      return;
    }

    let projectRequest: PythonAnalyzeRequest['project'];
    if (isGitHubPythonPreview) {
      const selectedProject = buildGitHubPythonProjectRequest(
        githubManifests,
        selectedGithubManifestPath,
        createTransportId('project'),
        name.trim(),
      );
      if (!selectedProject) {
        setSubmitError(githubPythonPreviewMessage);
        return;
      }
      projectRequest = selectedProject;
    } else {
      const pastedManifest = sourceTab === 'paste'
        ? resolvePastedPythonManifest(pasteText, pasteFormat)
        : null;
      const fileName = inspection?.files?.[0] ?? '';
      const rawManifestText = sourceTab === 'paste'
        ? pastedManifest?.content ?? pasteText
        : manifestText
          || (source === 'github'
            ? ''
            : dependencies.map((dep) => dep.raw || `${dep.name}${dep.spec}`).join('\n'));
      if (!rawManifestText.trim()) {
        setSubmitError('Add dependencies or provide manifest text before running the Python preview.');
        return;
      }

      const detectedKind = pastedManifest?.kind ?? detectManifestKind(rawManifestText, fileName);
      const manifestType = pastedManifest?.manifestType
        ?? (source === 'pyproject' || detectedKind === 'pyproject'
          ? 'pyproject.toml'
          : detectedKind === 'environment'
            ? 'environment.yml'
            : 'requirements.txt');
      projectRequest = {
        project_id: createTransportId('project'),
        project_name: name.trim(),
        manifest_type: manifestType,
        requirements_text: rawManifestText,
      };
    }

    let computeBackend: string | null = null;
    if (target.cudaVersion?.trim()) {
      computeBackend = 'CUDA';
    } else if (target.rocmVersion?.trim()) {
      computeBackend = 'ROCm';
    } else if (target.xpuVersion?.trim() || target.oneApiVersion?.trim()) {
      computeBackend = 'XPU';
    }

    const request: PythonAnalyzeRequest = {
      schema_version: '1.0',
      project: projectRequest,
      hardware: {
        target_id: target.id?.trim() || createTransportId('target'),
        name: target.name.trim(),
        vendor: target.vendor,
        compute_backend: computeBackend,
        operating_system: normalizeOperatingSystem(target.os),
        os_version: null,
        device_name: target.gpuModel?.trim() || null,
        driver_version: target.driverVersion?.trim() || null,
        python_version: target.pythonVersion?.trim() || null,
        framework_versions: target.torchVersion?.trim()
          ? { pytorch: target.torchVersion.trim() }
          : {},
        preset_id: target.presetId?.trim() || null,
      },
    };

    setPythonSubmitting(true);
    try {
      const response = await api.analyzeWithPython(request);
      setPythonResult(response);
      push({
        title: response.mode === 'mock' ? 'Python preview complete (mock)' : 'Python analysis complete',
        message: `${response.result.verdict} · ${formatPythonRiskLabel(response.result.risk_level)}`,
        tone: response.mode === 'mock' ? 'warning' : 'success',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Python analysis failed.';
      setSubmitError(message);
      push({ title: 'Python analysis failed', message, tone: 'error' });
    } finally {
      setPythonSubmitting(false);
    }
  };

  const repositoryNotInspected = Boolean(repoUrl.trim()) && inspection?.method !== 'github-api';

  return (
    <div>
      <PageHeader
        eyebrow="New analysis"
        title="Profile a project and target"
        description="Provide dependency evidence and a target environment. AccelGuard applies deterministic rules; it never executes or modifies the project."
        actions={
          <>
            <Button variant="secondary" size="md" icon={<FlaskConical className="h-4 w-4" />} onClick={loadDemo}>
              Load demo scenario
            </Button>
            <ButtonLink to="/reports" variant="ghost" size="md">
              Cancel
            </ButtonLink>
          </>
        }
      />

      {demoLoaded ? (
        <InlineAlert tone="info" title="Demonstration scenario loaded" className="mb-4">
          {DEMO_NOTE} Review the constructed dependencies and target below, then run the analysis to reproduce the Intel XPU example.
        </InlineAlert>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <span className="font-mono text-2xs text-ink-500">01</span> Project profile
                </span>
              }
              subtitle="Inspect a public repository, parse a manifest, or enter dependencies manually."
              icon={<FileCode2 className="h-4 w-4" />}
            />
            <CardBody className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Project name" htmlFor="project-name" required error={nameError}>
                  <Input
                    id="project-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="e.g. SparseAttention Research Kit"
                  />
                </Field>
                <Field label="Repository URL (optional)" htmlFor="project-repo" hint="Public GitHub repositories can be inspected at manifest level.">
                  <Input
                    id="project-repo"
                    value={repoUrl}
                    onChange={(event) => {
                      setRepoUrl(event.target.value);
                      if (source === 'github') {
                        setGithubManifests([]);
                        setSelectedGithubManifestPath('');
                        setManifestText('');
                      }
                    }}
                    placeholder="https://github.com/owner/repository"
                  />
                </Field>
                <Field label="Description (optional)" htmlFor="project-description" className="sm:col-span-2">
                  <Textarea
                    id="project-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="What the project does, original environment, and any known constraints."
                    className="min-h-[70px]"
                  />
                </Field>
              </div>

              <Segmented<SourceTab>
                value={sourceTab}
                onChange={setSourceTab}
                options={[
                  { value: 'github', label: 'GitHub URL', icon: <Github className="h-3.5 w-3.5" /> },
                  { value: 'paste', label: 'Paste manifest', icon: <ClipboardPaste className="h-3.5 w-3.5" /> },
                  { value: 'upload', label: 'Upload file', icon: <Upload className="h-3.5 w-3.5" /> },
                ]}
              />

              {sourceTab === 'github' ? (
                <div className="rounded-lg border border-line/70 bg-base-950/30 p-3.5">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={repoUrl}
                      onChange={(event) => {
                        setRepoUrl(event.target.value);
                        if (source === 'github') {
                          setGithubManifests([]);
                          setSelectedGithubManifestPath('');
                          setManifestText('');
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void handleGithubInspect();
                      }}
                      placeholder="https://github.com/owner/repository"
                      aria-label="GitHub repository URL"
                    />
                    <Button variant="primary" loading={inspecting} icon={<ScanLine className="h-4 w-4" />} onClick={() => void handleGithubInspect()} className="shrink-0">
                      Inspect repository
                    </Button>
                  </div>
                  <p className="hint">
                    Reads public manifest files (requirements*.txt, pyproject.toml, setup.py, environment.yml) and repository tree metadata. It does not clone or execute the project. Rate limits may apply.
                  </p>

                  {githubError ? (
                    <InlineAlert
                      tone="warning"
                      title="Repository inspection unavailable"
                      className="mt-3"
                      action={
                        <Button size="sm" variant="secondary" onClick={() => { setSourceTab('paste'); setGithubError(null); }}>
                          Use manual input
                        </Button>
                      }
                    >
                      <p>{githubError.message}</p>
                      {githubError.hint ? <p className="mt-1 font-mono text-2xs text-ink-500">{githubError.hint}</p> : null}
                      <p className="mt-1.5 text-ink-400">AccelGuard never treats an uninspected repository as analyzed. Provide dependencies manually to continue.</p>
                    </InlineAlert>
                  ) : null}

                  {inspection?.method === 'github-api' && repoMeta ? (
                    <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="border-emerald-500/25 bg-emerald-500/10 text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" /> Manifest-level inspection
                            </Badge>
                            <Badge>{repoMeta.defaultBranch}</Badge>
                          </div>
                          <a
                            href={repoMeta.htmlUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 flex items-center gap-1 text-xs font-medium text-ink-100 hover:text-accent-blue"
                          >
                            {repoMeta.fullName} <ExternalLink className="h-3 w-3" />
                          </a>
                          {repoMeta.description ? <p className="mt-1 line-clamp-2 text-2xs text-ink-400">{repoMeta.description}</p> : null}
                        </div>
                        <div className="flex items-center gap-3 text-2xs text-ink-500">
                          <span className="flex items-center gap-1"><Star className="h-3 w-3" /> {repoMeta.stars}</span>
                          <span className="flex items-center gap-1"><GitBranch className="h-3 w-3" /> {repoMeta.language || 'unknown'}</span>
                        </div>
                      </div>
                      <div className="mt-2.5 grid gap-2 border-t border-emerald-500/15 pt-2.5 text-2xs sm:grid-cols-2">
                        <div>
                          <p className="font-semibold uppercase tracking-wider text-ink-500">Manifest files</p>
                          <p className="mt-0.5 font-mono text-ink-300">{inspection.files.join(', ') || 'none found'}</p>
                        </div>
                        <div>
                          <p className="font-semibold uppercase tracking-wider text-ink-500">CUDA source files</p>
                          <p className="mt-0.5 text-ink-300">{cuFileCount > 0 ? `${cuFileCount} .cu/.cuh detected (not inspected)` : 'None detected in tree'}</p>
                        </div>
                      </div>
                      {warnings.length > 0 ? (
                        <div className="mt-2.5 border-t border-amber-500/15 pt-2">
                          {warnings.map((warning, index) => (
                            <p key={index} className="flex gap-1.5 text-2xs leading-relaxed text-amber-200/90">
                              <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" /> {warning}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      <p className="mt-2 text-2xs leading-relaxed text-ink-500">
                        Only declared dependencies were read. This is not a full repository analysis, build, or execution.
                      </p>
                    </div>
                  ) : null}
                  {inspection?.method === 'github-api' ? (
                    <div className="mt-3 border-t border-line/60 pt-3">
                      <Field
                        label="Manifest for Python preview"
                        htmlFor="github-python-manifest"
                        hint="Choose exactly one file. Other discovered manifests remain available for dependency inspection but are not combined."
                      >
                        <Select
                          id="github-python-manifest"
                          value={selectedGithubManifestPath}
                          onChange={(event) => setSelectedGithubManifestPath(event.target.value)}
                          disabled={!githubManifests.some(isGitHubManifestPreviewable)}
                          className="mt-1"
                        >
                          <option value="">Select a supported manifest...</option>
                          {githubManifests.map((manifest) => {
                            const selectable = isGitHubManifestPreviewable(manifest);
                            const detail = manifest.previewStatus === 'too_large'
                              ? `exceeds ${pythonManifestPreviewMaxCodePoints.toLocaleString()} Unicode code points`
                              : manifest.previewStatus === 'source_path_too_long'
                                ? 'path exceeds Python source path limit'
                              : manifest.previewStatus === 'unsupported'
                                ? 'unsupported for Python preview'
                                : manifest.previewStatus === 'empty'
                                  ? 'empty'
                                  : manifest.manifestType;
                            return (
                              <option key={manifest.path} value={manifest.path} disabled={!selectable}>
                                {manifest.path} — {detail}
                              </option>
                            );
                          })}
                        </Select>
                      </Field>
                      <p className="mt-1.5 text-2xs leading-relaxed text-ink-400">
                        {githubPythonPreviewMessage}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {sourceTab === 'paste' ? (
                <div className="rounded-lg border border-line/70 bg-base-950/30 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-ink-200">Paste dependency manifest</p>
                    <Segmented<PasteFormat>
                      size="sm"
                      value={pasteFormat}
                      onChange={setPasteFormat}
                      options={[
                        { value: 'auto', label: 'Auto-detect' },
                        { value: 'requirements', label: 'requirements.txt' },
                        { value: 'pyproject', label: 'pyproject.toml' },
                      ]}
                    />
                  </div>
                  <Textarea
                    value={pasteText}
                    onChange={(event) => setPasteText(event.target.value)}
                    placeholder={'torch==2.3.1+cu121\ntransformers==4.44.2\nflash-attn==2.6.3'}
                    className="min-h-[150px] font-mono text-xs"
                    spellCheck={false}
                  />
                  {pasteError ? <p className="mt-1.5 text-xs text-accent-red">{pasteError}</p> : null}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="primary" icon={<ClipboardPaste className="h-3.5 w-3.5" />} onClick={handlePasteParse}>
                      Parse dependencies
                    </Button>
                    <span className="text-2xs text-ink-500">Parsed locally, then analyzed on the AccelGuard server.</span>
                  </div>
                </div>
              ) : null}

              {sourceTab === 'upload' ? (
                <div className="rounded-lg border border-line/70 bg-base-950/30 p-3.5">
                  <div
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={handleDrop}
                    className={classNames(
                      'flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center transition-colors',
                      dragActive ? 'border-accent-blue/60 bg-accent-blue/5' : 'border-line bg-base-950/30',
                    )}
                  >
                    <Upload className="h-5 w-5 text-ink-500" />
                    <p className="mt-2 text-xs font-medium text-ink-200">Drop a manifest file here</p>
                    <p className="mt-0.5 text-2xs text-ink-500">requirements.txt, pyproject.toml, setup.py, or environment.yml · max 1 MB</p>
                    <Button size="sm" variant="secondary" className="mt-3" onClick={() => fileInputRef.current?.click()}>
                      Choose file
                    </Button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.toml,.py,.yml,.yaml"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void handleFile(file);
                        event.target.value = '';
                      }}
                    />
                  </div>
                  {uploadedFile ? (
                    <p className="mt-2 flex items-center gap-1.5 text-2xs text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Parsed {uploadedFile}
                    </p>
                  ) : null}
                  {uploadError ? <p className="mt-1.5 text-xs text-accent-red">{uploadError}</p> : null}
                  <p className="hint">The file is read in your browser. Only the parsed dependency list is sent to the analysis API.</p>
                </div>
              ) : null}

              <div className="border-t border-line/60 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-ink-200">Dependencies</p>
                    <p className="mt-0.5 text-2xs text-ink-500">
                      {dependencies.length} entries · {signals.frameworks.length} recognized framework{signals.frameworks.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {signals.cuda ? <Badge tone="border-emerald-500/25 bg-emerald-500/10 text-emerald-300">CUDA</Badge> : null}
                    {signals.rocm ? <Badge tone="border-red-500/25 bg-red-500/10 text-red-300">ROCm</Badge> : null}
                    {signals.xpu ? <Badge tone="border-cyan-500/25 bg-cyan-500/10 text-cyan-300">XPU</Badge> : null}
                    {signals.sycl ? <Badge tone="border-cyan-500/25 bg-cyan-500/10 text-cyan-300">SYCL</Badge> : null}
                    {signals.triton ? <Badge tone="border-violet-500/25 bg-violet-500/10 text-violet-300">Triton</Badge> : null}
                    {signals.customExtensions ? <Badge tone="border-orange-500/25 bg-orange-500/10 text-orange-300">Custom kernels</Badge> : null}
                    {signals.frameworks.map((framework) => (
                      <Badge key={framework} tone="border-accent-blue/25 bg-accent-blue/10 text-accent-blue">
                        {frameworkLabels[framework] || framework}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="mt-2.5 overflow-hidden rounded-lg border border-line/70">
                  <div className="max-h-[290px] overflow-auto">
                    <table className="table-base min-w-[560px]">
                      <thead className="sticky top-0 bg-base-900">
                        <tr>
                          <th>Package</th>
                          <th>Specifier</th>
                          <th>Group</th>
                          <th>Catalog</th>
                          <th className="w-8" />
                        </tr>
                      </thead>
                      <tbody>
                        {dependencies.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-6 text-center text-xs text-ink-500">
                              No dependencies yet. Inspect a repository, parse a manifest, or add one below.
                            </td>
                          </tr>
                        ) : (
                          dependencies.map((dep) => {
                            const catalog = lookupCatalog(dep.name);
                            return (
                              <tr key={dep.name}>
                                <td className="font-mono text-xs text-ink-100">{dep.name}</td>
                                <td className="font-mono text-2xs text-ink-400">{dep.spec || '—'}</td>
                                <td>
                                  <Badge tone={dep.group === 'optional' ? 'border-violet-500/20 bg-violet-500/5 text-violet-300' : dep.group === 'dev' ? 'border-slate-500/20 bg-slate-500/5 text-slate-300' : 'border-line bg-base-850 text-ink-400'}>
                                    {dep.group}
                                  </Badge>
                                </td>
                                <td className="text-2xs text-ink-400">
                                  {catalog ? (
                                    <span className="flex items-center gap-1.5">
                                      {catalog.label}
                                      {catalog.vendor !== 'any' ? <Badge tone="border-line bg-base-850 text-ink-500">{catalog.vendor.toUpperCase()}</Badge> : null}
                                    </span>
                                  ) : (
                                    <span className="text-ink-500">Not cataloged</span>
                                  )}
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    onClick={() => removeDependency(dep.name)}
                                    className="rounded p-1 text-ink-500 hover:bg-red-500/10 hover:text-red-300"
                                    aria-label={`Remove ${dep.name}`}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                  <Input value={depName} onChange={(event) => setDepName(event.target.value)} placeholder="Package name, e.g. flash-attn" className="sm:flex-1" aria-label="Dependency name" />
                  <Input value={depSpec} onChange={(event) => setDepSpec(event.target.value)} placeholder="Specifier, e.g. ==2.6.3" className="sm:w-48" aria-label="Dependency specifier" />
                  <Button variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={addDependency} className="shrink-0">
                    Add
                  </Button>
                </div>
                {depError ? <p className="mt-1.5 text-xs text-accent-red">{depError}</p> : null}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <span className="font-mono text-2xs text-ink-500">02</span> Project configuration
                </span>
              }
              subtitle="Optional signals that dependency names alone may not reveal."
              icon={<ShieldCheck className="h-4 w-4" />}
            />
            <CardBody className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <Toggle
                  checked={Boolean(config.usesCustomCudaExtension)}
                  onChange={(checked) => setConfig((current) => ({ ...current, usesCustomCudaExtension: checked }))}
                  label="Custom CUDA extension"
                  description="Project compiles or imports CUDA kernels."
                />
                <Toggle
                  checked={Boolean(config.requiresGpu)}
                  onChange={(checked) => setConfig((current) => ({ ...current, requiresGpu: checked }))}
                  label="GPU required"
                  description="Project cannot reasonably run on CPU."
                />
                <Toggle
                  checked={Boolean(config.usesDistributed)}
                  onChange={(checked) => setConfig((current) => ({ ...current, usesDistributed: checked }))}
                  label="Distributed training"
                  description="Multi-GPU or multi-node communication."
                />
              </div>
              <Field label="Configuration notes (optional)" htmlFor="config-notes">
                <Textarea
                  id="config-notes"
                  value={config.notes ?? ''}
                  onChange={(event) => setConfig((current) => ({ ...current, notes: event.target.value }))}
                  placeholder="Original environment, optional optimizations, known unsupported operators, etc."
                  className="min-h-[70px]"
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <span className="font-mono text-2xs text-ink-500">03</span> Target environment
                </span>
              }
              subtitle="Choose an example preset or enter the target host configuration."
              icon={<ShieldCheck className="h-4 w-4" />}
              actions={target.source === 'preset' ? <PresetBadge /> : <Badge tone="border-amber-500/20 bg-amber-500/5 text-amber-200">Manual · unverified</Badge>}
            />
            <CardBody>
              <EnvironmentForm value={target} onChange={setTarget} />
              {targetNameError ? <p className="mt-2 text-xs text-accent-red">{targetNameError}</p> : null}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-20">
          <Card>
            <CardHeader title="Analysis summary" subtitle="Review before running the rule engine" icon={<ScanLine className="h-4 w-4" />} />
            <CardBody className="space-y-3">
              <div className="space-y-2 text-xs">
                <SummaryRow label="Project" value={name.trim() || 'Not named'} />
                <SummaryRow label="Dependencies" value={`${dependencies.length} parsed`} />
                <SummaryRow label="Frameworks" value={signals.frameworks.map((framework) => frameworkLabels[framework] || framework).join(', ') || 'None recognized'} />
                <SummaryRow label="Inspection" value={inspection ? (inspection.method === 'github-api' ? 'GitHub manifest-level' : inspection.method === 'file-upload' ? `Uploaded ${inspection.files[0] || 'file'}` : 'Manual / pasted') : 'Not inspected'} />
                <div className="border-t border-line/60 pt-2">
                  <SummaryRow label="Target" value={target.name || 'Not named'} />
                  <div className="mt-1.5 flex items-center gap-2">
                    <VendorBadge vendor={target.vendor} />
                    <span className="text-2xs text-ink-500">{target.source === 'preset' ? 'Example preset' : 'Manual entry'}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-line/60 pt-2">
                  <span className="text-ink-500">Environment completeness</span>
                  <span className={classNames('font-mono text-xs', completeness >= 80 ? 'text-emerald-300' : completeness >= 50 ? 'text-amber-300' : 'text-red-300')}>{completeness}%</span>
                </div>
                {missing.length > 0 ? (
                  <p className="text-2xs leading-relaxed text-ink-500">Missing: {missing.map((field) => field.label).join(', ')}</p>
                ) : null}
              </div>

              {dependencies.length === 0 ? (
                <InlineAlert tone="warning" title="No dependencies" className="text-2xs">
                  The engine will return Insufficient Information rather than a compatibility verdict.
                </InlineAlert>
              ) : null}
              {repositoryNotInspected ? (
                <InlineAlert tone="info" title="Repository not inspected" className="text-2xs">
                  A repository URL is present, but inspection has not succeeded. The analysis will rely only on the dependency list shown.
                </InlineAlert>
              ) : null}
              {dependencies.length > 0 && signals.frameworks.length === 0 ? (
                <InlineAlert tone="warning" title="No recognized framework" className="text-2xs">
                  Add the actual AI framework (for example torch or tensorflow) to improve the analysis.
                </InlineAlert>
              ) : null}
              {submitError ? <InlineAlert tone="danger" title="Could not run analysis">{submitError}</InlineAlert> : null}

              <Button
                variant="primary"
                size="lg"
                loading={submitting}
                icon={<ScanLine className="h-4 w-4" />}
                className="w-full"
                onClick={() => void handleSubmit()}
              >
                Run compatibility analysis
              </Button>
              <Button
                variant="secondary"
                size="lg"
                loading={pythonSubmitting}
                disabled={isGitHubPythonPreview && !selectedGithubManifestIsPreviewable}
                icon={<FlaskConical className="h-4 w-4" />}
                className="mt-2 w-full"
                onClick={() => void handlePythonSubmit()}
              >
                Run Python engine preview
              </Button>
              {pythonResult ? (
                <div className="mt-3 rounded-lg border border-line/70 bg-base-950/30 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-ink-100">
                      {pythonResult.mode === 'mock' ? 'Python preview (mock mode)' : 'Python analysis'}
                    </p>
                    <Badge tone={pythonResult.mode === 'mock' ? 'border-amber-500/25 bg-amber-500/10 text-amber-300' : undefined}>
                      {formatPythonRiskLabel(pythonResult.result.risk_level)}
                    </Badge>
                  </div>
                  <p className="mt-1.5 font-mono text-2xs text-accent-blue">
                    {pythonResult.result.verdict}
                  </p>
                  {pythonResult.result.recommendations.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-2xs leading-relaxed text-ink-400">
                      {pythonResult.result.recommendations.map((recommendation, index) => (
                        <li key={`${index}-${recommendation}`}>• {recommendation}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              <p className="text-2xs leading-relaxed text-ink-500">
                The rule engine analyzes declared dependencies and target fields. No code is executed, and no mitigation is applied automatically.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="What gets checked" icon={<ShieldCheck className="h-4 w-4" />} />
            <CardBody>
              <ul className="space-y-2">
                {[
                  'Framework and wheel backend alignment',
                  'CUDA / ROCm / XPU-specific dependencies',
                  'Custom kernels and Triton paths',
                  'Runtime, driver, and version signals',
                  'Optional optimizations and unknowns',
                ].map((item) => (
                  <li key={item} className="flex gap-2 text-2xs leading-relaxed text-ink-400">
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400/80" />
                    {item}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-ink-500">{label}</span>
      <span className="min-w-0 truncate text-right text-ink-200">{value}</span>
    </div>
  );
}
