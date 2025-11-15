import { triggerDeploymentWorkflow } from './deploymentWorkflow';
import { detectAndClassifyError, isFixable, getFixConfidence } from '../agents/errorDetector';
import { diagnoseError } from '../agents/diagnosisAgent';
import { applyFixes } from '../agents/fixerAgent';
import { startMonitoring, CrashEvent, getMonitor } from '../agents/monitoringAgent';

interface DeploymentConfig {
  deploymentId: string;
  repoFullName: string;
  branch: string;
  githubToken: string;
}

interface FixAttempt {
  attempt: number;
  errorType: string;
  errorMessage: string;
  diagnosis: string;
  fixesApplied: string[];
  success: boolean;
}

/**
 * Deploy with self-healing capabilities
 * Automatically detects and fixes common errors up to 3 times
 */
export async function deployWithSelfHealing(config: DeploymentConfig): Promise<any> {
  const maxAttempts = 3;
  let attempt = 0;
  const fixHistory: FixAttempt[] = [];

  console.log('🤖 Starting self-healing deployment...');

  while (attempt < maxAttempts) {
    attempt++;
    console.log(`\n📍 Deployment attempt ${attempt}/${maxAttempts}`);

    try {
      // Run normal deployment workflow
      const result = await triggerDeploymentWorkflow(config);

      // Success!
      if (fixHistory.length > 0) {
        console.log(`\n✅ Deployment succeeded after ${fixHistory.length} fix(es)!`);
        console.log('Fix history:', fixHistory.map(f => f.diagnosis).join(', '));

        // TODO: Store successful fixes in Qdrant for learning
      } else {
        console.log('\n✅ Deployment succeeded on first attempt!');
      }

      // Start continuous monitoring for runtime crashes
      if (result.serviceUrl) {
        console.log('\n👀 Starting continuous monitoring for runtime issues...');

        await startMonitoring(
          {
            serviceUrl: result.serviceUrl,
            serviceName: result.serviceName || config.repoFullName.split('/')[1],
            deploymentId: config.deploymentId,
            repoPath: `./temp/${config.deploymentId}/repo`,
            gcpProject: process.env.GCP_PROJECT_ID || '',
            gcpRegion: process.env.GCP_REGION || 'us-central1'
          },
          // On crash callback - try to auto-fix runtime issues
          async (crash: CrashEvent) => {
            console.log(`\n🚨 Runtime crash detected! Attempting auto-fix...`);

            try {
              // Detect runtime error
              const errorContext = await detectAndClassifyError(
                new Error(crash.errorMessage),
                {
                  stage: 'runtime',
                  deploymentId: config.deploymentId,
                  repoPath: `./temp/${config.deploymentId}/repo`,
                  logs: crash.errorLogs
                }
              );

              // Only attempt fix if confidence is high
              const confidence = getFixConfidence(errorContext);
              if (confidence < 0.7) {
                console.log(`⚠️  Low confidence (${(confidence * 100).toFixed(0)}%) - escalating to human`);
                // TODO: Send alert to user
                return;
              }

              // Diagnose and fix
              const diagnosis = await diagnoseError(errorContext);
              console.log(`🧠 Diagnosis: ${diagnosis.rootCause}`);

              const fixResult = await applyFixes(
                `./temp/${config.deploymentId}/repo`,
                diagnosis.fixStrategy
              );

              if (fixResult.success) {
                console.log(`✅ Applied fixes, redeploying...`);

                // Trigger redeployment
                await triggerDeploymentWorkflow(config);

                console.log(`✅ Auto-recovery complete!`);
              }
            } catch (error) {
              console.error(`❌ Auto-fix failed:`, error);
              // TODO: Alert user
            }
          }
        );

        console.log('✅ Monitoring started - will auto-fix crashes');
      }

      return result;

    } catch (error: any) {
      console.log(`\n❌ Deployment attempt ${attempt} failed: ${error.message}`);

      // If we've exhausted retries, give up
      if (attempt >= maxAttempts) {
        console.log(`\n💔 Failed after ${maxAttempts} attempts`);
        if (fixHistory.length > 0) {
          console.log('Attempted fixes:', fixHistory);
        }
        throw new Error(
          `Deployment failed after ${maxAttempts} attempts. ` +
          `Fix history: ${JSON.stringify(fixHistory, null, 2)}`
        );
      }

      // Detect and classify the error
      console.log('\n🔍 Analyzing error...');
      const errorContext = await detectAndClassifyError(error, {
        stage: determineStage(error),
        deploymentId: config.deploymentId,
        repoPath: `./temp/${config.deploymentId}/repo`,
        logs: extractLogs(error)
      });

      console.log(`📊 Error type: ${errorContext.errorType}`);
      console.log(`📊 Error message: ${errorContext.errorMessage}`);

      // Check if error is fixable
      if (!isFixable(errorContext)) {
        console.log('⚠️  Error type is not auto-fixable, escalating to human...');
        throw new Error(
          `Cannot auto-fix ${errorContext.errorType} error. Manual intervention required: ${error.message}`
        );
      }

      // Get confidence score
      const confidence = getFixConfidence(errorContext);
      console.log(`📊 Fix confidence: ${(confidence * 100).toFixed(0)}%`);

      if (confidence < 0.6) {
        console.log('⚠️  Low confidence in fix ability, escalating to human...');
        throw new Error(
          `Low confidence (${(confidence * 100).toFixed(0)}%) in fixing this error. Manual intervention required: ${error.message}`
        );
      }

      // Diagnose the error
      console.log('\n🧠 Diagnosing error with AI...');
      const diagnosis = await diagnoseError(errorContext);

      console.log(`📋 Root cause: ${diagnosis.rootCause}`);
      console.log(`📋 Fix approach: ${diagnosis.fixStrategy.approach}`);
      console.log(`📋 Complexity: ${diagnosis.estimatedComplexity}`);
      console.log(`📋 Confidence: ${(diagnosis.confidence * 100).toFixed(0)}%`);

      // Check diagnosis confidence
      if (diagnosis.confidence < 0.7) {
        console.log('⚠️  Diagnosis confidence too low, escalating to human...');
        throw new Error(
          `Cannot confidently diagnose error (${(diagnosis.confidence * 100).toFixed(0)}% confidence). ` +
          `Root cause: ${diagnosis.rootCause}`
        );
      }

      // Show risks if any
      if (diagnosis.fixStrategy.risks.length > 0) {
        console.log('⚠️  Potential risks:', diagnosis.fixStrategy.risks);
      }

      // Apply fixes
      console.log('\n🔧 Applying fixes...');
      const fixResult = await applyFixes(
        `./temp/${config.deploymentId}/repo`,
        diagnosis.fixStrategy
      );

      if (!fixResult.success) {
        console.log('❌ Failed to apply fixes:', fixResult.error);
        throw new Error(`Failed to apply fixes: ${fixResult.error}`);
      }

      console.log(`✅ Applied ${fixResult.changes.length} changes to ${fixResult.filesModified.length} files`);
      fixResult.changes.forEach(change => console.log(`  - ${change}`));

      // Record this fix attempt
      const fixAttempt = {
        attempt,
        errorType: errorContext.errorType,
        errorMessage: errorContext.errorMessage,
        diagnosis: diagnosis.rootCause,
        fixesApplied: fixResult.changes,
        success: false // Will be updated if next attempt succeeds
      };

      fixHistory.push(fixAttempt);

      // Record auto-fix event in monitor if it exists
      const monitor = getMonitor(config.deploymentId);
      if (monitor) {
        monitor.recordAutoFix({
          timestamp: new Date(),
          type: errorContext.stage === 'build' ? 'build_fix' : 'deploy_fix',
          errorType: errorContext.errorType,
          diagnosis: diagnosis.rootCause,
          fixesApplied: fixResult.changes,
          success: false, // Will be true if next attempt succeeds
          attemptNumber: attempt
        });
      }

      // Wait a bit before retrying
      console.log(`\n⏳ Waiting 3 seconds before retry...`);
      await new Promise(resolve => setTimeout(resolve, 3000));
      console.log('🔄 Retrying deployment with fixes...');
    }
  }

  // Should never reach here
  throw new Error('Unexpected end of retry loop');
}

/**
 * Determine which stage the error occurred in
 */
function determineStage(error: any): 'clone' | 'analyze' | 'generate' | 'build' | 'deploy' | 'runtime' {
  const message = error.message?.toLowerCase() || '';

  if (message.includes('clone') || message.includes('git')) {
    return 'clone';
  }

  if (message.includes('analysis') || message.includes('analyze')) {
    return 'analyze';
  }

  if (message.includes('dockerfile') || message.includes('generate')) {
    return 'generate';
  }

  if (message.includes('build') || message.includes('docker') || message.includes('cloud build')) {
    return 'build';
  }

  if (message.includes('deploy') || message.includes('cloud run')) {
    return 'deploy';
  }

  return 'runtime';
}

/**
 * Extract logs from error if available
 */
function extractLogs(error: any): string[] {
  const logs: string[] = [];

  // Check if error has stack trace
  if (error.stack) {
    logs.push(error.stack);
  }

  // Check if error has additional details
  if (error.details) {
    logs.push(String(error.details));
  }

  // Check if error has cause
  if (error.cause) {
    logs.push(String(error.cause));
  }

  return logs;
}
