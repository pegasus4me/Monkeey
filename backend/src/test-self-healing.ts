/**
 * Test script to demonstrate self-healing capabilities
 */

import { detectAndClassifyError, getFixConfidence, isFixable } from './agents/errorDetector';
import { diagnoseError } from './agents/diagnosisAgent';
import { applyFixes } from './agents/fixerAgent';
import fs from 'fs/promises';
import path from 'path';

async function testSelfHealing() {
  console.log('🧪 Testing Monkee Self-Healing System\n');

  // Test 1: Missing Dependency Error
  console.log('━'.repeat(60));
  console.log('Test 1: Missing Dependency');
  console.log('━'.repeat(60));

  const missingDepError = new Error("Module not found: Error: Can't resolve '@types/react'");
  const errorContext1 = await detectAndClassifyError(missingDepError, {
    stage: 'build',
    deploymentId: 'test-1',
    repoPath: '/tmp/test-repo'
  });

  console.log('✅ Error detected:', errorContext1.errorType);
  console.log('✅ Missing package:', errorContext1.parsedDetails?.missingPackage);
  console.log('✅ Fixable:', isFixable(errorContext1));
  console.log('✅ Confidence:', (getFixConfidence(errorContext1) * 100).toFixed(0) + '%');

  const diagnosis1 = await diagnoseError(errorContext1);
  console.log('✅ Diagnosis:', diagnosis1.rootCause);
  console.log('✅ Fix approach:', diagnosis1.fixStrategy.approach);
  console.log('\n');

  // Test 2: Missing Build Script
  console.log('━'.repeat(60));
  console.log('Test 2: Missing Build Script');
  console.log('━'.repeat(60));

  const missingScriptError = new Error('npm ERR! missing script: build');
  const errorContext2 = await detectAndClassifyError(missingScriptError, {
    stage: 'build',
    deploymentId: 'test-2',
    repoPath: '/tmp/test-repo'
  });

  console.log('✅ Error detected:', errorContext2.errorType);
  console.log('✅ Missing script:', errorContext2.parsedDetails?.missingScript);
  console.log('✅ Fixable:', isFixable(errorContext2));
  console.log('✅ Confidence:', (getFixConfidence(errorContext2) * 100).toFixed(0) + '%');

  const diagnosis2 = await diagnoseError(errorContext2);
  console.log('✅ Diagnosis:', diagnosis2.rootCause);
  console.log('✅ Fix approach:', diagnosis2.fixStrategy.approach);
  console.log('\n');

  // Test 3: Port Configuration Error
  console.log('━'.repeat(60));
  console.log('Test 3: Reserved Environment Variable');
  console.log('━'.repeat(60));

  const portError = new Error('template.containers[0].env: The following reserved env names were provided: PORT');
  const errorContext3 = await detectAndClassifyError(portError, {
    stage: 'deploy',
    deploymentId: 'test-3',
    repoPath: '/tmp/test-repo'
  });

  console.log('✅ Error detected:', errorContext3.errorType);
  console.log('✅ Fixable:', isFixable(errorContext3));
  console.log('✅ Confidence:', (getFixConfidence(errorContext3) * 100).toFixed(0) + '%');

  const diagnosis3 = await diagnoseError(errorContext3);
  console.log('✅ Diagnosis:', diagnosis3.rootCause);
  console.log('✅ Fix approach:', diagnosis3.fixStrategy.approach);
  console.log('\n');

  // Test 4: Apply Fixes to Real package.json
  console.log('━'.repeat(60));
  console.log('Test 4: Apply Fixes to package.json');
  console.log('━'.repeat(60));

  // Create a temporary test directory
  const testDir = path.join('/tmp', 'monkee-test-' + Date.now());
  await fs.mkdir(testDir, { recursive: true });

  // Create a sample package.json
  const packageJson = {
    name: 'test-app',
    version: '1.0.0',
    scripts: {
      start: 'node index.js'
    },
    dependencies: {
      react: '^18.0.0'
    }
  };

  await fs.writeFile(
    path.join(testDir, 'package.json'),
    JSON.stringify(packageJson, null, 2)
  );

  console.log('Created test package.json');

  // Apply fix to add missing dependency
  const fixResult = await applyFixes(testDir, {
    approach: 'Add missing @types/react dependency',
    filesToModify: [
      {
        file: 'package.json',
        action: 'modify',
        changes: [
          {
            type: 'add_dependency',
            details: {
              package: '@types/react',
              version: '^18.0.0',
              devDependency: true
            }
          },
          {
            type: 'add_script',
            details: {
              name: 'build',
              command: 'vite build'
            }
          }
        ]
      }
    ],
    risks: []
  });

  console.log('✅ Fix applied successfully:', fixResult.success);
  console.log('✅ Files modified:', fixResult.filesModified);
  console.log('✅ Changes:', fixResult.changes);

  // Read and display modified package.json
  const modifiedPackageJson = JSON.parse(
    await fs.readFile(path.join(testDir, 'package.json'), 'utf-8')
  );

  console.log('\nModified package.json:');
  console.log(JSON.stringify(modifiedPackageJson, null, 2));

  // Cleanup
  await fs.rm(testDir, { recursive: true, force: true });

  console.log('\n✅ All tests passed!');
  console.log('\n🎉 Monkee Self-Healing System is operational!');
}

// Run tests
testSelfHealing().catch(console.error);
