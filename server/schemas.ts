import { z } from 'zod';
import { VENDORS } from '../shared/types';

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
