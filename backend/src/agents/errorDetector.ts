export interface ErrorContext {
  stage: 'clone' | 'analyze' | 'generate' | 'build' | 'deploy' | 'runtime';
  errorType: 'dependency' | 'build_script' | 'config' | 'port' | 'env_var' | 'unknown';
  errorMessage: string;
  errorLogs: string[];
  affectedFiles: string[];
  timestamp: Date;
  deploymentId: string;
  repoPath: string;

  // Parsed details
  parsedDetails?: {
    missingPackage?: string;
    missingScript?: string;
    suggestedFix?: string;
  };
}

/**
 * Detects and classifies deployment errors
 */
export async function detectAndClassifyError(
  error: any,
  context: {
    stage: ErrorContext['stage'];
    deploymentId: string;
    repoPath: string;
    logs?: string[];
  }
): Promise<ErrorContext> {
  const errorMessage = error.message || String(error);
  const errorLogs = context.logs || [];

  // Combine error message and logs for analysis
  const fullErrorText = [errorMessage, ...errorLogs].join('\n');

  // Classify error type and extract details
  const classification = classifyError(fullErrorText);

  return {
    stage: context.stage,
    errorType: classification.type,
    errorMessage,
    errorLogs,
    affectedFiles: [],
    timestamp: new Date(),
    deploymentId: context.deploymentId,
    repoPath: context.repoPath,
    parsedDetails: classification.details
  };
}

/**
 * Classify error based on patterns
 */
function classifyError(errorText: string): {
  type: ErrorContext['errorType'];
  details: ErrorContext['parsedDetails'];
} {
  const lowerError = errorText.toLowerCase();

  // 1. Missing Dependency
  const missingModuleMatch = errorText.match(/Cannot find module ['"]([^'"]+)['"]/i) ||
                              errorText.match(/Module not found: (?:Error: )?Can't resolve ['"]([^'"]+)['"]/i) ||
                              errorText.match(/Error: Cannot find package ['"]([^'"]+)['"]/i);

  if (missingModuleMatch) {
    return {
      type: 'dependency',
      details: {
        missingPackage: missingModuleMatch[1],
        suggestedFix: `Install missing package: ${missingModuleMatch[1]}`
      }
    };
  }

  // 2. Missing npm script
  const missingScriptMatch = errorText.match(/missing script: ([a-z]+)/i);
  if (missingScriptMatch) {
    return {
      type: 'build_script',
      details: {
        missingScript: missingScriptMatch[1],
        suggestedFix: `Add '${missingScriptMatch[1]}' script to package.json`
      }
    };
  }

  // 3. Command not found (bare command like 'vite')
  if (lowerError.includes('command not found') ||
      lowerError.includes('not found') && errorText.includes('/bin/sh')) {
    const commandMatch = errorText.match(/([a-z0-9-]+): (?:command )?not found/i);
    if (commandMatch) {
      return {
        type: 'build_script',
        details: {
          suggestedFix: `Use 'npm run ${commandMatch[1]}' instead of bare '${commandMatch[1]}' command`
        }
      };
    }
  }

  // 4. Port issues
  if (lowerError.includes('port') && (lowerError.includes('in use') || lowerError.includes('already'))) {
    return {
      type: 'port',
      details: {
        suggestedFix: 'Change port or use PORT environment variable'
      }
    };
  }

  // 5. Reserved env var (PORT in Cloud Run)
  if (lowerError.includes('reserved env') && lowerError.includes('port')) {
    return {
      type: 'env_var',
      details: {
        suggestedFix: 'Remove PORT from environment variables (Cloud Run sets it automatically)'
      }
    };
  }

  // 6. Build command failures
  if (lowerError.includes('build failed') ||
      lowerError.includes('returned a non-zero code') ||
      lowerError.includes('exited with code')) {
    return {
      type: 'build_script',
      details: {
        suggestedFix: 'Fix build script or Dockerfile build command'
      }
    };
  }

  // 7. Config errors
  if (lowerError.includes('config') || lowerError.includes('configuration')) {
    return {
      type: 'config',
      details: {
        suggestedFix: 'Check configuration files'
      }
    };
  }

  // Unknown error
  return {
    type: 'unknown',
    details: {}
  };
}

/**
 * Check if error is fixable by the system
 */
export function isFixable(errorContext: ErrorContext): boolean {
  // These error types can be auto-fixed
  const fixableTypes: ErrorContext['errorType'][] = [
    'dependency',
    'build_script',
    'port',
    'env_var',
    'config'
  ];

  return fixableTypes.includes(errorContext.errorType);
}

/**
 * Get confidence score for fixing this error (0-1)
 */
export function getFixConfidence(errorContext: ErrorContext): number {
  switch (errorContext.errorType) {
    case 'dependency':
      // High confidence if we know the exact package
      return errorContext.parsedDetails?.missingPackage ? 0.95 : 0.7;

    case 'build_script':
      // High confidence for missing scripts
      return errorContext.parsedDetails?.missingScript ? 0.9 : 0.75;

    case 'env_var':
      // Very high confidence (we know exactly what to remove)
      return 0.98;

    case 'port':
      // Medium-high confidence
      return 0.85;

    case 'config':
      // Medium confidence
      return 0.7;

    case 'unknown':
      // Low confidence - need LLM analysis
      return 0.3;

    default:
      return 0.5;
  }
}
