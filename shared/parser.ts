import type { Dependency, DependencyGroup } from './types';
import { normalizeKey } from './catalog';

export type ManifestKind = 'requirements' | 'pyproject' | 'setup' | 'environment';

export function detectManifestKind(text: string, filename = ''): ManifestKind {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.toml')) return 'pyproject';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'environment';
  if (lower === 'setup.py' || lower.endsWith('/setup.py')) return 'setup';
  if (lower.includes('requirements') || lower.endsWith('.txt')) return 'requirements';
  if (/^\s*\[(project|tool\.poetry)\]/m.test(text)) return 'pyproject';
  if (/^\s*(name|channels|dependencies):/m.test(text)) return 'environment';
  return 'requirements';
}

const cleanRequirementName = (raw: string): string | null => {
  let value = raw.trim();
  if (!value || value.startsWith('#')) return null;
  if (/^(-r|--requirement|-c|--constraint|-e|--editable|--index-url|--extra-index-url|-i|--find-links|-f|--trusted-host|--no-binary|--only-binary)\b/.test(value)) {
    return null;
  }
  // git+https://...#egg=name
  const egg = value.match(/#egg=([A-Za-z0-9_.-]+)/);
  if (egg) return normalizeKey(egg[1]);
  // PEP 508 direct reference: name @ https://...
  const direct = value.match(/^([A-Za-z0-9_.-]+)\s*@\s*/);
  if (direct) return normalizeKey(direct[1]);
  const match = value.match(/^([A-Za-z0-9_.-]+)/);
  if (!match) return null;
  return normalizeKey(match[1]);
};

const extractSpec = (raw: string): string => {
  const cleaned = raw.trim();
  // Drop environment markers and trailing comments.
  const withoutMarker = cleaned.split(';')[0].trim();
  const match = withoutMarker.match(/^(?:[A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*(.*)$/);
  if (!match) return '';
  const rest = match[1].replace(/\s+#.*$/, '').trim();
  if (rest.startsWith('@')) return rest;
  return rest;
};

export function parseRequirements(text: string, source = 'requirements.txt', group: DependencyGroup = 'core'): Dependency[] {
  const joined = text.replace(/\\\r?\n/g, ' ');
  const deps: Dependency[] = [];
  for (const rawLine of joined.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^-r\s+/.test(line) || /^--requirement\s+/.test(line)) continue;
    const withoutComment = line.replace(/\s+#.*$/, '');
    const name = cleanRequirementName(withoutComment);
    if (!name) continue;
    deps.push({
      name,
      spec: extractSpec(withoutComment),
      raw: line,
      group,
      source,
    });
  }
  return deps;
}

const quotedStrings = (block: string): string[] =>
  [...block.matchAll(/"([^"]*)"|'([^']*)'/g)]
    .map((match) => match[1] ?? match[2])
    .filter((value): value is string => Boolean(value));

function collectArrayAfter(text: string, key: string): string | null {
  const index = text.indexOf(key);
  if (index === -1) return null;
  const start = text.indexOf('[', index);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '[') depth += 1;
    if (text[i] === ']') {
      depth -= 1;
      if (depth === 0) return text.slice(start + 1, i);
    }
  }
  return text.slice(start + 1);
}

export function parsePyproject(text: string, source = 'pyproject.toml'): Dependency[] {
  const deps: Dependency[] = [];

  const projectBlock = text.split(/^\[project\]\s*$/m)[1] ?? text;
  const coreBlock = collectArrayAfter(projectBlock, 'dependencies');
  if (coreBlock) {
    for (const req of quotedStrings(coreBlock)) {
      const name = cleanRequirementName(req);
      if (!name) continue;
      deps.push({ name, spec: extractSpec(req), raw: req, group: 'core', source });
    }
  }

  // [project.optional-dependencies] groups
  const optionalIndex = text.indexOf('[project.optional-dependencies]');
  if (optionalIndex !== -1) {
    const section = text.slice(optionalIndex + '[project.optional-dependencies]'.length);
    const nextSection = section.search(/^\[[^\]]+\]\s*$/m);
    const body = nextSection === -1 ? section : section.slice(0, nextSection);
    for (const line of body.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*\[(.*)$/);
      if (!match) continue;
      let block = match[2];
      if (!block.includes(']')) {
        const startIndex = body.indexOf(line) + line.length;
        const rest = body.slice(startIndex);
        const end = rest.indexOf(']');
        block += end === -1 ? rest : rest.slice(0, end);
      }
      for (const req of quotedStrings(block)) {
        const name = cleanRequirementName(req);
        if (!name) continue;
        deps.push({ name, spec: extractSpec(req), raw: req, group: 'optional', source: `${source} [${match[1]}]` });
      }
    }
  }

  // Poetry dependency tables
  const poetryMatch = text.match(/^\[tool\.poetry\.dependencies\]\s*$([\s\S]*?)(?=^\[[^\]]+\]|\Z)/m);
  if (poetryMatch) {
    for (const line of poetryMatch[1].split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*["']?([^"'#]+)["']?\s*$/);
      if (!match || match[1].toLowerCase() === 'python') continue;
      deps.push({
        name: normalizeKey(match[1]),
        spec: match[2].trim(),
        raw: line.trim(),
        group: 'core',
        source,
      });
    }
  }

  const devMatch = text.match(/^\[tool\.poetry\.group\.([A-Za-z0-9_.-]+)\.dependencies\]\s*$([\s\S]*?)(?=^\[[^\]]+\]|\Z)/m);
  if (devMatch) {
    for (const line of devMatch[1].split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_.-]+)\s*=\s*["']?([^"'#]+)["']?\s*$/);
      if (!match) continue;
      deps.push({
        name: normalizeKey(match[1]),
        spec: match[2].trim(),
        raw: line.trim(),
        group: devMatch[1].toLowerCase() === 'dev' ? 'dev' : 'optional',
        source,
      });
    }
  }

  return deps;
}

export function parseSetupPy(text: string, source = 'setup.py'): Dependency[] {
  const deps: Dependency[] = [];
  const install = text.match(/install_requires\s*=\s*\[([\s\S]*?)\]/);
  if (install) {
    for (const req of quotedStrings(install[1])) {
      const name = cleanRequirementName(req);
      if (!name) continue;
      deps.push({ name, spec: extractSpec(req), raw: req, group: 'core', source });
    }
  }
  const extras = text.match(/extras_require\s*=\s*\{([\s\S]*?)\n\s*\}/);
  if (extras) {
    for (const group of extras[1].matchAll(/["']([^"']+)["']\s*:\s*\[([\s\S]*?)\]/g)) {
      for (const req of quotedStrings(group[2])) {
        const name = cleanRequirementName(req);
        if (!name) continue;
        deps.push({ name, spec: extractSpec(req), raw: req, group: 'optional', source });
      }
    }
  }
  return deps;
}

export function parseEnvironmentYml(text: string, source = 'environment.yml'): Dependency[] {
  const deps: Dependency[] = [];
  let inDeps = false;
  let inPip = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trimEnd();
    if (!line.trim()) continue;
    if (/^dependencies:\s*$/.test(line)) {
      inDeps = true;
      continue;
    }
    if (inDeps && /^\S/.test(line) && !/^\s*-/.test(line)) {
      inDeps = false;
      inPip = false;
      continue;
    }
    if (!inDeps) continue;
    if (/^\s*-\s*pip:\s*$/.test(line)) {
      inPip = true;
      continue;
    }
    const item = line.match(/^\s*-\s*(.+)$/);
    if (!item) continue;
    const value = item[1].trim();
    if (value === 'pip') {
      inPip = true;
      continue;
    }
    if (!inPip) continue;
    const name = cleanRequirementName(value);
    if (!name) continue;
    deps.push({
      name,
      spec: extractSpec(value),
      raw: value,
      group: 'core',
      source,
    });
  }
  return deps;
}

export function parseManifest(text: string, kind?: ManifestKind, source = 'input'): Dependency[] {
  const resolved = kind ?? detectManifestKind(text, source);
  switch (resolved) {
    case 'pyproject':
      return parsePyproject(text, source);
    case 'setup':
      return parseSetupPy(text, source);
    case 'environment':
      return parseEnvironmentYml(text, source);
    default:
      return parseRequirements(text, source);
  }
}
