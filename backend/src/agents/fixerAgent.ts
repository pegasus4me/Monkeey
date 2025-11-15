import fs from 'fs/promises';
import path from 'path';
import { FixStrategy, FileModification, Change } from './diagnosisAgent';

export interface FixResult {
  success: boolean;
  filesModified: string[];
  changes: string[];
  error?: string;
}

/**
 * Apply fixes to the repository
 */
export async function applyFixes(
  repoPath: string,
  fixStrategy: FixStrategy
): Promise<FixResult> {
  console.log(`🔧 Applying fixes: ${fixStrategy.approach}`);

  const filesModified: string[] = [];
  const changes: string[] = [];

  try {
    for (const fileModification of fixStrategy.filesToModify) {
      const filePath = path.join(repoPath, fileModification.file);

      console.log(`📝 Modifying ${fileModification.file}...`);

      for (const change of fileModification.changes) {
        await applyChange(filePath, change);
        changes.push(`${fileModification.file}: ${change.type}`);
      }

      filesModified.push(fileModification.file);
    }

    console.log(`✅ Successfully applied ${changes.length} changes to ${filesModified.length} files`);

    return {
      success: true,
      filesModified,
      changes
    };
  } catch (error: any) {
    console.error('❌ Fix application failed:', error);
    return {
      success: false,
      filesModified,
      changes,
      error: error.message
    };
  }
}

/**
 * Apply a single change to a file
 */
async function applyChange(filePath: string, change: Change): Promise<void> {
  switch (change.type) {
    case 'add_dependency':
      await addDependency(filePath, change.details);
      break;

    case 'add_script':
      await addScript(filePath, change.details);
      break;

    case 'modify_json':
      await modifyJSON(filePath, change.details);
      break;

    case 'replace_line':
      await replaceLine(filePath, change.details);
      break;

    case 'add_line':
      await addLine(filePath, change.details);
      break;

    default:
      console.warn(`Unknown change type: ${change.type}`);
  }
}

/**
 * Add dependency to package.json
 */
async function addDependency(
  filePath: string,
  details: { package: string; version: string; devDependency?: boolean }
): Promise<void> {
  const content = await fs.readFile(filePath, 'utf-8');
  const packageJson = JSON.parse(content);

  const depKey = details.devDependency ? 'devDependencies' : 'dependencies';

  if (!packageJson[depKey]) {
    packageJson[depKey] = {};
  }

  packageJson[depKey][details.package] = details.version;

  console.log(`  ✅ Added ${details.package}@${details.version} to ${depKey}`);

  await fs.writeFile(filePath, JSON.stringify(packageJson, null, 2) + '\n');
}

/**
 * Add script to package.json
 */
async function addScript(
  filePath: string,
  details: { name: string; command: string }
): Promise<void> {
  const content = await fs.readFile(filePath, 'utf-8');
  const packageJson = JSON.parse(content);

  if (!packageJson.scripts) {
    packageJson.scripts = {};
  }

  packageJson.scripts[details.name] = details.command;

  console.log(`  ✅ Added script '${details.name}': '${details.command}'`);

  await fs.writeFile(filePath, JSON.stringify(packageJson, null, 2) + '\n');
}

/**
 * Modify JSON file generically
 */
async function modifyJSON(
  filePath: string,
  details: { path: string[]; value: any }
): Promise<void> {
  const content = await fs.readFile(filePath, 'utf-8');
  const json = JSON.parse(content);

  // Navigate to the nested path
  let current = json;
  for (let i = 0; i < details.path.length - 1; i++) {
    if (!current[details.path[i]]) {
      current[details.path[i]] = {};
    }
    current = current[details.path[i]];
  }

  // Set the value
  const lastKey = details.path[details.path.length - 1];
  current[lastKey] = details.value;

  console.log(`  ✅ Modified JSON at path: ${details.path.join('.')}`);

  await fs.writeFile(filePath, JSON.stringify(json, null, 2) + '\n');
}

/**
 * Replace a line in a file
 */
async function replaceLine(
  filePath: string,
  details: { search: string | RegExp; replace: string }
): Promise<void> {
  const content = await fs.readFile(filePath, 'utf-8');

  let newContent: string;
  if (typeof details.search === 'string') {
    newContent = content.replace(details.search, details.replace);
  } else {
    newContent = content.replace(details.search, details.replace);
  }

  console.log(`  ✅ Replaced line in file`);

  await fs.writeFile(filePath, newContent);
}

/**
 * Add a line to a file
 */
async function addLine(
  filePath: string,
  details: { line: string; after?: string; before?: string; atEnd?: boolean }
): Promise<void> {
  const content = await fs.readFile(filePath, 'utf-8');
  const lines = content.split('\n');

  if (details.atEnd) {
    lines.push(details.line);
  } else if (details.after) {
    const index = lines.findIndex(l => l.includes(details.after!));
    if (index !== -1) {
      lines.splice(index + 1, 0, details.line);
    } else {
      lines.push(details.line);
    }
  } else if (details.before) {
    const index = lines.findIndex(l => l.includes(details.before!));
    if (index !== -1) {
      lines.splice(index, 0, details.line);
    } else {
      lines.unshift(details.line);
    }
  }

  console.log(`  ✅ Added line to file`);

  await fs.writeFile(filePath, lines.join('\n'));
}

/**
 * Helper: Check if package.json exists
 */
export async function packageJsonExists(repoPath: string): Promise<boolean> {
  try {
    await fs.access(path.join(repoPath, 'package.json'));
    return true;
  } catch {
    return false;
  }
}

/**
 * Helper: Read package.json
 */
export async function readPackageJson(repoPath: string): Promise<any> {
  const filePath = path.join(repoPath, 'package.json');
  const content = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(content);
}
