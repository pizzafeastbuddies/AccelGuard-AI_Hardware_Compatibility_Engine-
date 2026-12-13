import { z } from 'zod';
import {
  countUnicodeCodePoints,
  isUnicodeWhitespaceOnly,
  PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
  PYTHON_SOURCE_FILE_MAX_CODE_POINTS,
  VENDORS,
} from '../shared/types';

const dependencySchema = z.object({
  name: z.string().trim().min(1, 'Dependency name cannot be empty').max(160),
  spec: z.string().max(240).default(''),
  raw: z.string().max(600).default(''),
  group: z.enum(['core', 'optional', 'dev', 'unknown']).default('core'),
  source: z.string().max(240).optional(),
});

const inspectionSchema = z.object({
  method: z.enum(['manual', 'file-upload', 'github-api']).default('manual'),
  inspectedAt: z.string().max(60).optional(),
  files: z.array(z.string().max(240)).max(30).default([]),
  limitations: z.array(z.string().max(600)).max(30).default([]),
  repo: z
    .object({
      fullName: z.string().max(200),
      stars: z.number().int().nonnegative(),
      language: z.string().max(80).nullable(),
      defaultBranch: z.string().max(120),
      description: z.string().max(2000).nullable(),
      htmlUrl: z.string().max(500),
      fetchedAt: z.string().max(60),
    })
    .optional(),
});

export const projectDraftSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(140),
  description: z.string().max(4000).optional(),
  repoUrl: z.string().max(500).optional(),
  source: z.enum(['github', 'manual', 'requirements', 'pyproject']).default('manual'),
  dependencies: z.array(dependencySchema).max(500).default([]),
  config: z
    .object({
      usesCustomCudaExtension: z.boolean().optional(),
      requiresGpu: z.boolean().optional(),
      usesDistributed: z.boolean().optional(),
      notes: z.string().max(4000).optional(),
    })
    .default({}),
  inspection: inspectionSchema.optional(),
});

export const targetSchema = z.object({
  id: z.string().max(120).optional(),
  name: z.string().trim().min(1, 'Target environment name is required').max(160),
  vendor: z.enum(VENDORS),
  gpuModel: z.string().max(240).optional(),
  os: z.string().max(160).optional(),
  driverVersion: z.string().max(120).optional(),
  pythonVersion: z.string().max(60).optional(),
  torchVersion: z.string().max(80).optional(),
  cudaVersion: z.string().max(60).optional(),
  rocmVersion: z.string().max(60).optional(),
  xpuVersion: z.string().max(80).optional(),
  oneApiVersion: z.string().max(80).optional(),
  source: z.enum(['preset', 'manual']).default('manual'),
  presetId: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
});

export const analyzeSchema = z.object({
  project: projectDraftSchema,
  target: targetSchema,
});

export const githubInspectSchema = z.object({
  url: z.string().trim().min(1, 'GitHub repository URL is required').max(500),
});

export const explainSchema = z.object({
  tone: z.enum(['concise', 'detailed']).optional(),
});

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ');
}


export const pythonAnalyzeSchema = z.object({
  schema_version: z.literal('1.0'),
  project: z.object({
    project_id: z.string().trim().min(1).max(160),
    project_name: z.string().trim().min(1).max(140),
    manifest_type: z.enum(['requirements.txt', 'pyproject.toml', 'environment.yml']),
    source_file: z.string()
      .min(1)
      .refine((value) => !isUnicodeWhitespaceOnly(value), 'source_file cannot be whitespace-only')
      .refine(
        (value) => countUnicodeCodePoints(value) <= PYTHON_SOURCE_FILE_MAX_CODE_POINTS,
        `source_file cannot exceed ${PYTHON_SOURCE_FILE_MAX_CODE_POINTS} Unicode code points`,
      )
      .nullable()
      .optional(),
    requirements_text: z.string()
      .min(1)
      .refine(
        (value) => countUnicodeCodePoints(value) <= PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS,
        `requirements_text cannot exceed ${PYTHON_MANIFEST_PREVIEW_MAX_CODE_POINTS} Unicode code points`,
      ),
  }),
  hardware: z.object({
    target_id: z.string().trim().min(1).max(160),
    name: z.string().trim().min(1).max(160),
    vendor: z.string().trim().min(1).max(80),
    compute_backend: z.string().nullable().optional(),
    operating_system: z.enum(['linux', 'windows', 'macos']).nullable().optional(),
    os_version: z.string().max(120).nullable().optional(),
    architecture: z.string().max(120).nullable().optional(),
    device_name: z.string().max(240).nullable().optional(),
    driver_version: z.string().max(120).nullable().optional(),
    python_version: z.string().max(60).nullable().optional(),
    framework_versions: z.record(z.string(), z.string()).optional(),
    preset_id: z.string().max(120).nullable().optional(),
  }),
});

const pythonAnalyzeResultSchema = z.object({
  analysis_id: z.string().trim().min(1),
  target_id: z.string().trim().min(1),
  verdict: z.enum([
    'compatible',
    'incompatible',
    'needs_validation',
    'insufficient_information',
  ]),
  risk_level: z.enum(['low', 'medium', 'high', 'critical']).nullable(),
  findings: z.array(z.object({
    finding_id: z.string().trim().min(1),
    rule_id: z.string().trim().min(1),
    category: z.string().trim().min(1),
    severity: z.enum(['info', 'low', 'medium', 'high', 'critical', 'unknown']),
    evidence_type: z.enum([
      'manifest',
      'hardware_profile',
      'user_input',
      'system_metadata',
      'unknown',
    ]).optional(),
    message: z.string().trim().min(1),
    evidence: z.array(z.object({
      evidence_type: z.enum([
        'manifest',
        'hardware_profile',
        'user_input',
        'system_metadata',
        'unknown',
      ]),
      source: z.string().trim().min(1),
      description: z.string().trim().min(1),
      observed_value: z.string().nullable().optional(),
      metadata: z.record(z.string(), z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.null(),
      ])).optional(),
    })).optional(),
    recommendation: z.string().nullable().optional(),
    confidence: z.enum(['low', 'medium', 'high', 'unknown']).optional(),
    affected_dependencies: z.array(z.string()).optional(),
  })).default([]),
  recommendations: z.array(z.string()).default([]),
  analysis_metadata: z.record(z.string(), z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
  ])).optional(),
  validation_status: z.enum([
    'not_run',
    'passed',
    'partial',
    'failed',
    'not_applicable',
  ]),
}).superRefine((result, context) => {
  const assessment = result.analysis_metadata?.risk_assessment;
  if (result.risk_level === null && assessment !== 'not_performed') {
    context.addIssue({
      code: 'custom',
      path: ['analysis_metadata', 'risk_assessment'],
      message: "A null risk_level requires risk_assessment='not_performed'.",
    });
  }
  if (assessment === 'not_performed' && result.risk_level !== null) {
    context.addIssue({
      code: 'custom',
      path: ['risk_level'],
      message: "risk_level must be null when risk_assessment is 'not_performed'.",
    });
  }
});

export const pythonAnalyzeResponseSchema = z.object({
  schema_version: z.literal('1.0'),
  status: z.literal('ok'),
  mode: z.enum(['mock', 'real']).optional(),
  result: pythonAnalyzeResultSchema,
});
