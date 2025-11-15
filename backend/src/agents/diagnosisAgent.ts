import { Mistral } from '@mistralai/mistralai';
import { ErrorContext } from './errorDetector';
import fs from 'fs/promises';
import path from 'path';

const mistral = new Mistral({
  apiKey: process.env.MISTRAL_API || ''
});

export interface DiagnosisResult {
  rootCause: string;
  confidence: number; // 0-1
  fixStrategy: FixStrategy;
  estimatedComplexity: 'simple' | 'medium' | 'complex';
}

export interface FixStrategy {
  approach: string;
  filesToModify: FileModification[];
  risks: string[];
}

export interface FileModification {
  file: string;
  action: 'modify' | 'create' | 'delete';
  changes: Change[];
}

export interface Change {
  type: 'add_dependency' | 'add_script' | 'modify_json' | 'replace_line' | 'add_line';
  details: any;
}

/**
 * Diagnose error using LLM
 */
export async function diagnoseError(errorContext: ErrorContext): Promise<DiagnosisResult> {
  console.log(`🔍 Diagnosing ${errorContext.errorType} error...`);

  // For simple, well-known errors, use rule-based fixes
  if (errorContext.errorType === 'dependency' && errorContext.parsedDetails?.missingPackage) {
    return diagnoseDependencyError(errorContext);
  }

  if (errorContext.errorType === 'build_script' && errorContext.parsedDetails?.missingScript) {
    return diagnoseBuildScriptError(errorContext);
  }

  if (errorContext.errorType === 'env_var') {
    return diagnoseEnvVarError(errorContext);
  }

  // For complex errors, use LLM
  return diagnoseLLM(errorContext);
}

/**
 * Rule-based diagnosis for missing dependencies
 */
async function diagnoseDependencyError(errorContext: ErrorContext): Promise<DiagnosisResult> {
  const missingPackage = errorContext.parsedDetails!.missingPackage!;

  // Try to determine the correct package version
  let version = 'latest';

  // Check if it's a TypeScript types package
  if (missingPackage.startsWith('@types/')) {
    version = 'latest';
  }

  // Common package version mappings
  const commonPackages: Record<string, string> = {
    'react': '^18.0.0',
    'react-dom': '^18.0.0',
    '@types/react': '^18.0.0',
    '@types/react-dom': '^18.0.0',
    '@types/node': '^20.0.0',
    'typescript': '^5.0.0',
    'vite': '^5.0.0'
  };

  if (commonPackages[missingPackage]) {
    version = commonPackages[missingPackage];
  }

  return {
    rootCause: `Missing dependency: ${missingPackage}`,
    confidence: 0.95,
    fixStrategy: {
      approach: `Install missing package '${missingPackage}' in package.json`,
      filesToModify: [
        {
          file: 'package.json',
          action: 'modify',
          changes: [
            {
              type: 'add_dependency',
              details: {
                package: missingPackage,
                version,
                devDependency: missingPackage.startsWith('@types/')
              }
            }
          ]
        }
      ],
      risks: ['Package version might not be compatible']
    },
    estimatedComplexity: 'simple'
  };
}

/**
 * Rule-based diagnosis for missing build scripts
 */
async function diagnoseBuildScriptError(errorContext: ErrorContext): Promise<DiagnosisResult> {
  const missingScript = errorContext.parsedDetails!.missingScript!;

  // Common script mappings based on project type
  const scriptMappings: Record<string, string> = {
    'build': 'vite build', // Will be detected from package.json dependencies
    'start': 'node index.js',
    'dev': 'vite',
    'test': 'vitest'
  };

  let scriptCommand = scriptMappings[missingScript] || '';

  // Try to detect from dependencies in package.json
  try {
    const packageJsonPath = path.join(errorContext.repoPath, 'package.json');
    const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf-8'));
    const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };

    if (missingScript === 'build') {
      if (deps['vite']) scriptCommand = 'vite build';
      else if (deps['next']) scriptCommand = 'next build';
      else if (deps['webpack']) scriptCommand = 'webpack';
      else if (deps['tsc']) scriptCommand = 'tsc';
    }

    if (missingScript === 'start') {
      if (deps['next']) scriptCommand = 'next start';
      else scriptCommand = 'node index.js';
    }
  } catch (error) {
    console.warn('Could not read package.json for script detection');
  }

  return {
    rootCause: `Missing npm script: '${missingScript}'`,
    confidence: 0.9,
    fixStrategy: {
      approach: `Add '${missingScript}' script to package.json`,
      filesToModify: [
        {
          file: 'package.json',
          action: 'modify',
          changes: [
            {
              type: 'add_script',
              details: {
                name: missingScript,
                command: scriptCommand
              }
            }
          ]
        }
      ],
      risks: ['Script command might not be correct for this project']
    },
    estimatedComplexity: 'simple'
  };
}

/**
 * Rule-based diagnosis for env var errors
 */
async function diagnoseEnvVarError(errorContext: ErrorContext): Promise<DiagnosisResult> {
  return {
    rootCause: 'Reserved environment variable (PORT) provided to Cloud Run',
    confidence: 0.98,
    fixStrategy: {
      approach: 'Remove PORT from environment variables in deployment config',
      filesToModify: [], // This will be handled in deployment workflow
      risks: []
    },
    estimatedComplexity: 'simple'
  };
}

/**
 * LLM-based diagnosis for complex errors
 */
async function diagnoseLLM(errorContext: ErrorContext): Promise<DiagnosisResult> {
  console.log('🤖 Using LLM for complex error diagnosis...');

  // Read package.json for context
  let packageJson: any = {};
  try {
    const packageJsonPath = path.join(errorContext.repoPath, 'package.json');
    packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf-8'));
  } catch (error) {
    console.warn('Could not read package.json');
  }

  const prompt = `You are a senior DevOps engineer debugging a deployment failure.

## Error Information:
Stage: ${errorContext.stage}
Error Type: ${errorContext.errorType}
Error Message: ${errorContext.errorMessage}

## Recent Logs (last 20 lines):
${errorContext.errorLogs.slice(-20).join('\n')}

## Project Context:
Framework: ${packageJson.name || 'Unknown'}
Dependencies: ${JSON.stringify(packageJson.dependencies || {}, null, 2)}
Dev Dependencies: ${JSON.stringify(packageJson.devDependencies || {}, null, 2)}
Scripts: ${JSON.stringify(packageJson.scripts || {}, null, 2)}

## Task:
Analyze this error and provide a fix strategy. Be specific about:
1. Root cause of the error
2. Which files to modify (package.json, Dockerfile, etc.)
3. Exact changes needed
4. Your confidence level (0-1)

## Output Format (JSON only, no markdown):
{
  "rootCause": "Description of the root cause",
  "confidence": 0.85,
  "fixStrategy": {
    "approach": "High-level approach to fix",
    "filesToModify": [
      {
        "file": "package.json",
        "action": "modify",
        "changes": [
          {
            "type": "add_dependency",
            "details": {
              "package": "package-name",
              "version": "^1.0.0"
            }
          }
        ]
      }
    ],
    "risks": ["Potential risk 1", "Potential risk 2"]
  },
  "estimatedComplexity": "simple"
}`;

  try {
    const response = await mistral.chat.complete({
      model: 'mistral-small-latest',
      messages: [{ role: 'user', content: prompt }],
      responseFormat: { type: 'json_object' }
    });

    const result = JSON.parse(response.choices?.[0]?.message?.content || '{}');

    return {
      rootCause: result.rootCause || 'Unknown error',
      confidence: result.confidence || 0.5,
      fixStrategy: result.fixStrategy || { approach: 'Manual fix needed', filesToModify: [], risks: [] },
      estimatedComplexity: result.estimatedComplexity || 'complex'
    };
  } catch (error) {
    console.error('LLM diagnosis failed:', error);

    // Fallback to basic diagnosis
    return {
      rootCause: errorContext.errorMessage,
      confidence: 0.3,
      fixStrategy: {
        approach: 'Manual intervention required',
        filesToModify: [],
        risks: ['Could not auto-diagnose this error']
      },
      estimatedComplexity: 'complex'
    };
  }
}
