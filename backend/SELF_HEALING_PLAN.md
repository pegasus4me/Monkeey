# Monkee Self-Healing System - Implementation Plan

## 🎯 Goal
Build an autonomous system that can detect, diagnose, and fix deployment errors without human intervention.

---

## 📊 Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    DEPLOYMENT PIPELINE                       │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│  Stage 1: Clone → Analyze → Generate → Build → Deploy       │
└─────────────────────────────────────────────────────────────┘
         │
         ▼ (Error occurs?)
┌─────────────────────────────────────────────────────────────┐
│              ERROR DETECTION LAYER                           │
│  - Captures errors at each stage                            │
│  - Classifies error type (build, runtime, config, etc.)     │
│  - Extracts relevant context (logs, files, dependencies)    │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│              DIAGNOSIS AGENT (LLM-Powered)                   │
│  - Analyzes error with full context                         │
│  - Identifies root cause                                    │
│  - Generates fix strategy                                   │
│  - Searches knowledge base for similar past fixes           │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│              FIXER AGENT (Code Manipulation)                 │
│  - Modifies source files (package.json, configs, etc.)      │
│  - Applies fixes to repository                              │
│  - Commits changes                                          │
│  - Triggers retry                                           │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│              RETRY LOOP (Max 3 attempts)                     │
│  - Re-runs deployment with fixes                            │
│  - Tracks fix success/failure                               │
│  - Stores successful fixes in knowledge base                │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│              KNOWLEDGE BASE (Qdrant)                         │
│  - Stores successful fixes                                  │
│  - Error patterns → Solution mappings                       │
│  - Used for future similar errors (RAG)                     │
└─────────────────────────────────────────────────────────────┘
```

---

## 🔧 Implementation Phases

### **Phase 1: Error Detection & Classification**

#### 1.1 Error Capture System
Create a unified error handler that captures errors from all stages:

**File:** `src/agents/errorDetector.ts`

```typescript
interface ErrorContext {
  stage: 'clone' | 'analyze' | 'generate' | 'build' | 'deploy' | 'runtime';
  errorType: 'dependency' | 'syntax' | 'config' | 'permission' | 'runtime' | 'unknown';
  errorMessage: string;
  errorLogs: string[];
  affectedFiles: string[];
  timestamp: Date;
  deploymentId: string;
  repoPath: string;
}

async function detectAndClassifyError(error: any, context: any): Promise<ErrorContext>
```

**Error Types to Handle:**

1. **Build Errors:**
   - Missing dependencies (`npm install` failures)
   - Version conflicts
   - TypeScript/compilation errors
   - Build script failures
   - Docker build failures

2. **Configuration Errors:**
   - Wrong port
   - Missing environment variables
   - Invalid package.json scripts
   - Incompatible Node version

3. **Runtime Errors:**
   - Application crashes on startup
   - Health check failures
   - Out of memory
   - Timeout issues

4. **Deployment Errors:**
   - Permission issues
   - Resource limits
   - Network/connectivity

---

### **Phase 2: Diagnosis Agent (LLM-Powered)**

#### 2.1 Smart Error Analysis

**File:** `src/agents/diagnosisAgent.ts`

```typescript
interface DiagnosisResult {
  rootCause: string;
  confidence: number; // 0-1
  fixStrategy: FixStrategy;
  estimatedComplexity: 'simple' | 'medium' | 'complex';
  similarPastFixes: PastFix[];
}

interface FixStrategy {
  approach: string;
  filesToModify: string[];
  expectedChanges: Change[];
  risks: string[];
}

async function diagnoseError(errorContext: ErrorContext): Promise<DiagnosisResult>
```

**LLM Prompt Strategy:**

```typescript
const diagnosisPrompt = `
You are a senior DevOps engineer debugging a deployment failure.

## Error Context:
Stage: ${errorContext.stage}
Error Type: ${errorContext.errorType}
Error Message: ${errorContext.errorMessage}

## Build Logs (last 50 lines):
${errorContext.errorLogs.slice(-50).join('\n')}

## Repository Info:
Framework: ${repoInfo.framework}
Language: ${repoInfo.language}
Dependencies: ${JSON.stringify(repoInfo.dependencies)}

## Files in Repository:
${repoInfo.fileList}

## Task:
1. Identify the root cause of this error
2. Determine which files need to be modified
3. Provide specific fixes (exact code changes)
4. Rate your confidence (0-1)

## Output Format (JSON):
{
  "rootCause": "...",
  "confidence": 0.95,
  "fixStrategy": {
    "approach": "...",
    "filesToModify": ["package.json", "Dockerfile"],
    "expectedChanges": [
      {
        "file": "package.json",
        "action": "add_dependency",
        "details": { "package": "@types/node", "version": "^20.0.0" }
      }
    ]
  }
}
`;
```

#### 2.2 Knowledge Base Integration (RAG)

Search Qdrant for similar past errors:

```typescript
async function searchSimilarFixes(errorContext: ErrorContext): Promise<PastFix[]> {
  // Generate embedding for current error
  const errorEmbedding = await generateEmbedding(errorContext.errorMessage);

  // Search Qdrant for similar errors
  const similarErrors = await qdrant.search({
    collection: 'deployment_fixes',
    vector: errorEmbedding,
    limit: 5,
    filter: {
      must: [
        { key: 'stage', match: { value: errorContext.stage } },
        { key: 'success', match: { value: true } }
      ]
    }
  });

  return similarErrors.map(result => result.payload as PastFix);
}
```

---

### **Phase 3: Fixer Agent (Code Manipulation)**

#### 3.1 Automated Code Fixes

**File:** `src/agents/fixerAgent.ts`

```typescript
interface FixResult {
  success: boolean;
  filesModified: string[];
  changes: Change[];
  commitHash?: string;
  error?: string;
}

async function applyFixes(
  repoPath: string,
  fixStrategy: FixStrategy
): Promise<FixResult>
```

**Fix Actions:**

1. **Dependency Fixes:**
   ```typescript
   async function fixDependency(file: string, pkg: string, version: string) {
     const packageJson = await readJSON(file);
     packageJson.dependencies[pkg] = version;
     await writeJSON(file, packageJson);
   }
   ```

2. **Configuration Fixes:**
   ```typescript
   async function fixPackageScript(file: string, script: string, command: string) {
     const packageJson = await readJSON(file);
     packageJson.scripts[script] = command;
     await writeJSON(file, packageJson);
   }
   ```

3. **Code Fixes (Simple):**
   ```typescript
   async function fixTypescriptError(file: string, lineNumber: number, fix: string) {
     const content = await readFile(file);
     const lines = content.split('\n');
     lines[lineNumber - 1] = fix;
     await writeFile(file, lines.join('\n'));
   }
   ```

4. **Dockerfile Fixes:**
   ```typescript
   async function fixDockerfile(file: string, fixes: DockerFix[]) {
     let dockerfile = await readFile(file);
     for (const fix of fixes) {
       if (fix.type === 'change_node_version') {
         dockerfile = dockerfile.replace(/FROM node:.*/, `FROM node:${fix.version}`);
       }
       // ... more fix types
     }
     await writeFile(file, dockerfile);
   }
   ```

#### 3.2 Git Integration (Optional but Recommended)

```typescript
async function commitFix(repoPath: string, fixDescription: string): Promise<string> {
  await execAsync(`git -C ${repoPath} add .`);
  const commitMsg = `🤖 Auto-fix: ${fixDescription}\n\nApplied by Monkee AI`;
  await execAsync(`git -C ${repoPath} commit -m "${commitMsg}"`);

  const { stdout } = await execAsync(`git -C ${repoPath} rev-parse HEAD`);
  return stdout.trim();
}
```

---

### **Phase 4: Retry Loop with Learning**

#### 4.1 Intelligent Retry System

**File:** `src/services/selfHealingWorkflow.ts`

```typescript
async function deployWithSelfHealing(config: DeploymentConfig) {
  const maxAttempts = 3;
  let attempt = 0;
  const fixHistory: FixAttempt[] = [];

  while (attempt < maxAttempts) {
    attempt++;

    try {
      // Run normal deployment
      const result = await triggerDeploymentWorkflow(config);

      // Success! Store the journey in knowledge base
      if (fixHistory.length > 0) {
        await storeSuccessfulFix({
          originalError: fixHistory[0].error,
          fixes: fixHistory.map(f => f.fix),
          finalSuccess: true
        });
      }

      return result;

    } catch (error) {
      console.log(`❌ Deployment attempt ${attempt} failed`);

      if (attempt >= maxAttempts) {
        throw new Error(`Failed after ${maxAttempts} attempts. Fix history: ${JSON.stringify(fixHistory)}`);
      }

      // Detect and classify error
      const errorContext = await detectAndClassifyError(error, config);

      // Diagnose with LLM
      const diagnosis = await diagnoseError(errorContext);

      if (diagnosis.confidence < 0.7) {
        console.log('⚠️  Low confidence in fix, escalating to human...');
        throw new Error(`Unable to auto-fix with confidence. ${diagnosis.rootCause}`);
      }

      // Apply fixes
      const fixResult = await applyFixes(config.repoPath, diagnosis.fixStrategy);

      fixHistory.push({
        attempt,
        error: errorContext,
        diagnosis,
        fix: fixResult
      });

      console.log(`🔧 Applied fix, retrying... (Attempt ${attempt + 1}/${maxAttempts})`);

      // Wait a bit before retry
      await sleep(5000);
    }
  }
}
```

---

### **Phase 5: Knowledge Base & Learning**

#### 5.1 Store Successful Fixes

**Qdrant Schema:**

```typescript
interface FixRecord {
  id: string;
  timestamp: Date;

  // Error info
  errorStage: string;
  errorType: string;
  errorMessage: string;
  errorLogs: string[];

  // Repository context
  framework: string;
  language: string;
  dependencies: Record<string, string>;

  // Fix info
  diagnosisApproach: string;
  filesModified: string[];
  changes: Change[];

  // Outcome
  success: boolean;
  attemptsNeeded: number;

  // For similarity search
  errorEmbedding: number[]; // Vector from LLM
}
```

#### 5.2 RAG-Enhanced Diagnosis

When a new error occurs:

1. Generate embedding of the error message
2. Search Qdrant for top 5 similar errors
3. Filter for successful fixes only
4. Include past fix strategies in the LLM diagnosis prompt

```typescript
const enhancedPrompt = `
## Current Error:
${errorContext.errorMessage}

## Similar Past Fixes (from knowledge base):
${similarFixes.map((fix, i) => `
### Past Fix ${i + 1} (${(fix.similarity * 100).toFixed(0)}% similar):
Error: ${fix.errorMessage}
Solution: ${fix.diagnosisApproach}
Files Modified: ${fix.filesModified.join(', ')}
Success: ${fix.success ? 'Yes' : 'No'}
`).join('\n')}

## Your Task:
Learn from the past fixes above and provide a solution for the current error.
`;
```

---

## 🎯 Example Fix Scenarios

### **Scenario 1: Missing Dependency**

```
Error: Module not found: '@types/react'
Stage: build
Type: dependency
```

**Auto-Fix:**
1. Detect missing package from error log
2. LLM identifies it's a TypeScript type definition
3. Add to package.json: `"@types/react": "^18.0.0"`
4. Retry build
5. Success! Store in knowledge base

---

### **Scenario 2: Port Configuration**

```
Error: Port 3000 already in use
Stage: runtime
Type: config
```

**Auto-Fix:**
1. Detect port conflict
2. LLM suggests changing to port 8080 (Cloud Run standard)
3. Modify Dockerfile: `EXPOSE 8080`
4. Update start command to use PORT env var
5. Retry deployment
6. Success!

---

### **Scenario 3: Build Script Missing**

```
Error: npm ERR! missing script: build
Stage: build
Type: config
```

**Auto-Fix:**
1. Detect missing build script
2. Analyze package.json and detect Vite
3. Add to package.json scripts: `"build": "vite build"`
4. Retry build
5. Success!

---

## 📈 Success Metrics

Track these metrics:

1. **Fix Success Rate:** % of errors fixed autonomously
2. **Average Fix Time:** Time from error to successful deployment
3. **Knowledge Base Growth:** # of successful fixes stored
4. **Fix Reuse Rate:** % of fixes using past knowledge
5. **Escalation Rate:** % of errors requiring human intervention

---

## 🚀 Implementation Priority

### **Phase 1 (Week 1):** Core Error Detection
- [ ] Error detection layer
- [ ] Error classification
- [ ] Basic retry loop

### **Phase 2 (Week 2):** LLM Diagnosis
- [ ] Diagnosis agent with Claude/GPT-4
- [ ] Prompt engineering for different error types
- [ ] Confidence scoring

### **Phase 3 (Week 3):** Automated Fixes
- [ ] Fixer agent for common errors
- [ ] File modification tools
- [ ] Git integration (optional)

### **Phase 4 (Week 4):** Learning & Knowledge Base
- [ ] Qdrant integration for fix storage
- [ ] RAG-enhanced diagnosis
- [ ] Fix success tracking

### **Phase 5 (Week 5):** Polish & Scale
- [ ] Dashboard for fix history
- [ ] Human-in-the-loop for low confidence
- [ ] Multi-language support (Python, Go, etc.)

---

## 💡 Advanced Features (Future)

1. **Fix Confidence UI:** Show users what Monkee is doing
2. **Human Approval Mode:** Ask user before applying risky fixes
3. **Fix Suggestions:** Show proposed fixes before applying
4. **A/B Testing Fixes:** Try multiple fix strategies in parallel
5. **Community Knowledge Base:** Share anonymous fix patterns across all Monkee users
6. **Predictive Fixes:** Analyze repos before deployment and proactively fix issues

---

## 🔐 Safety Considerations

1. **Sandbox Testing:** Test fixes in isolated environment first
2. **Rollback Capability:** Keep original files for rollback
3. **Change Limits:** Limit # of files that can be modified
4. **Human Escalation:** Low confidence fixes go to humans
5. **Audit Trail:** Log all changes for transparency

---

## 📚 Tech Stack

- **LLM:** Claude 3.5 Sonnet (primary), GPT-4 (fallback)
- **Vector DB:** Qdrant (already integrated)
- **Embeddings:** Mistral Embed or OpenAI text-embedding-3
- **File Manipulation:** Node fs/promises
- **Git:** simple-git npm package
- **Monitoring:** Custom logging + metrics

---

## 🎓 Learning Sources

Monkee will learn from:
1. **Own deployments:** Every fix it applies
2. **Error patterns:** Common failure modes
3. **Framework docs:** (future) RAG over official docs
4. **Stack Overflow:** (future) Search for similar errors
5. **Community:** (future) Shared knowledge base

---

This is Monkee's path to true autonomy! 🐒🚀
