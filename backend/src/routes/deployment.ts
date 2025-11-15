import { Router, Request, Response } from 'express';
import { DeploymentRequest } from '../types';
import { authMiddleware } from '../middleware/auth';
import { triggerDeploymentWorkflow, getDeploymentProgress } from '../services/deploymentWorkflow';
import { deployWithSelfHealing } from '../services/selfHealingWorkflow';
import { getMonitor, getAllMonitors } from '../agents/monitoringAgent';

const router = Router();

// In-memory deployment tracking (use database in production)
const deployments = new Map<string, any>();

// Start deployment
router.post('/deploy', authMiddleware, async (req: Request, res: Response) => {
  const { repoFullName, branch, selfHealing } = req.body as DeploymentRequest & { selfHealing?: boolean };
  const user = (req as any).user;

  if (!repoFullName) {
    return res.status(400).json({ error: 'Repository name is required' });
  }

  try {
    const deploymentId = `deploy_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    // Store deployment info
    deployments.set(deploymentId, {
      id: deploymentId,
      repoFullName,
      branch: branch || 'main',
      userId: user.userId,
      username: user.username,
      status: 'pending',
      createdAt: new Date().toISOString(),
      progress: 0,
      selfHealing: selfHealing !== false // Default to true
    });

    // Return immediately
    res.json({
      deploymentId,
      status: 'pending',
      message: `Deployment initiated${selfHealing !== false ? ' with self-healing' : ''}`,
      selfHealing: selfHealing !== false
    });

    const config = {
      deploymentId,
      repoFullName,
      branch: branch || 'main',
      githubToken: user.githubToken
    };

    // Use self-healing deployment by default (can be disabled with selfHealing: false)
    const deployFunc = selfHealing !== false ? deployWithSelfHealing : triggerDeploymentWorkflow;

    // Trigger the agent workflow asynchronously
    deployFunc(config).catch(error => {
      console.error('Deployment workflow error:', error);
      deployments.set(deploymentId, {
        ...deployments.get(deploymentId),
        status: 'failed',
        error: error.message
      });
    });

  } catch (error) {
    console.error('Deployment error:', error);
    res.status(500).json({ error: 'Deployment failed to start' });
  }
});

// Get deployment status
router.get('/status/:deploymentId', authMiddleware, async (req: Request, res: Response) => {
  const { deploymentId } = req.params;

  const deployment = deployments.get(deploymentId);

  if (!deployment) {
    return res.status(404).json({ error: 'Deployment not found' });
  }

  // Get real-time progress from workflow
  const progress = getDeploymentProgress(deploymentId);

  res.json({
    ...deployment,
    ...(progress || {})
  });
});

// List user's deployments
router.get('/list', authMiddleware, async (req: Request, res: Response) => {
  const user = (req as any).user;

  const userDeployments = Array.from(deployments.values())
    .filter(d => d.userId === user.userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({ deployments: userDeployments });
});

// Get monitoring stats for a deployment (detailed)
router.get('/monitor/:deploymentId', authMiddleware, async (req: Request, res: Response) => {
  const { deploymentId } = req.params;

  const monitor = getMonitor(deploymentId);
  const deployment = deployments.get(deploymentId);

  if (!monitor) {
    return res.status(404).json({
      error: 'No active monitoring for this deployment',
      deployment: deployment || null
    });
  }

  const stats = monitor.getStats();
  const chartData = monitor.getChartData();

  res.json({
    deploymentId,
    deployment: deployment || null,
    monitoring: {
      ...stats,
      status: stats.isMonitoring ? 'active' : 'stopped',
      healthStatus: stats.lastCheck?.healthy ? 'healthy' : 'unhealthy',
      lastCheckTime: stats.lastCheck?.timestamp,
      nextCheckIn: 30 // seconds
    },
    chartData, // Historical data for charts
    watchdog: {
      enabled: true,
      checkInterval: '30s',
      crashThreshold: 3,
      autoFixEnabled: true,
      maxFixAttempts: 3
    }
  });
});

// Get all active monitors
router.get('/monitors/active', authMiddleware, async (req: Request, res: Response) => {
  const monitors = getAllMonitors();

  const activeMonitoring = Array.from(monitors.entries()).map(([deploymentId, monitor]) => ({
    deploymentId,
    stats: monitor.getStats()
  }));

  res.json({
    totalMonitors: activeMonitoring.length,
    monitors: activeMonitoring
  });
});

export default router;
