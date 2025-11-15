import axios from 'axios';
import { google } from 'googleapis';

export interface MonitoringConfig {
  serviceUrl: string;
  serviceName: string;
  deploymentId: string;
  repoPath: string;
  gcpProject: string;
  gcpRegion: string;
}

export interface HealthStatus {
  healthy: boolean;
  responseTime?: number;
  statusCode?: number;
  error?: string;
  timestamp: Date;
}

export interface CrashEvent {
  timestamp: Date;
  errorMessage: string;
  errorLogs: string[];
  crashCount: number;
}

export interface AutoFixEvent {
  timestamp: Date;
  type: 'build_fix' | 'deploy_fix' | 'runtime_fix';
  errorType: string;
  diagnosis: string;
  fixesApplied: string[];
  success: boolean;
  attemptNumber: number;
}

export interface MonitoringEvent {
  timestamp: Date;
  type: 'health_check' | 'crash' | 'auto_fix' | 'recovery';
  data: any;
}

/**
 * Continuously monitor a deployed service for crashes and errors
 */
export class ContinuousMonitor {
  private config: MonitoringConfig;
  private monitoring: boolean = false;
  private healthHistory: HealthStatus[] = [];
  private crashEvents: CrashEvent[] = [];
  private autoFixEvents: AutoFixEvent[] = [];
  private allEvents: MonitoringEvent[] = [];
  private checkInterval: number = 30000; // 30 seconds
  private intervalId?: NodeJS.Timeout;

  // Callbacks
  private onHealthy?: (status: HealthStatus) => void;
  private onUnhealthy?: (status: HealthStatus) => void;
  private onCrash?: (crash: CrashEvent) => Promise<void>;
  private onEvent?: (event: MonitoringEvent) => void;

  constructor(config: MonitoringConfig) {
    this.config = config;
  }

  /**
   * Start continuous monitoring
   */
  async start(callbacks?: {
    onHealthy?: (status: HealthStatus) => void;
    onUnhealthy?: (status: HealthStatus) => void;
    onCrash?: (crash: CrashEvent) => Promise<void>;
    onEvent?: (event: MonitoringEvent) => void;
  }): Promise<void> {
    if (this.monitoring) {
      console.log('⚠️  Monitor already running');
      return;
    }

    console.log(`👀 Starting continuous monitoring for ${this.config.serviceName}`);

    this.onHealthy = callbacks?.onHealthy;
    this.onUnhealthy = callbacks?.onUnhealthy;
    this.onCrash = callbacks?.onCrash;
    this.onEvent = callbacks?.onEvent;

    this.monitoring = true;

    // Initial health check
    await this.checkHealth();

    // Set up interval
    this.intervalId = setInterval(async () => {
      if (this.monitoring) {
        await this.checkHealth();
      }
    }, this.checkInterval);
  }

  /**
   * Stop monitoring
   */
  stop(): void {
    console.log(`🛑 Stopping monitoring for ${this.config.serviceName}`);
    this.monitoring = false;

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = undefined;
    }
  }

  /**
   * Check service health
   */
  private async checkHealth(): Promise<void> {
    const status = await this.performHealthCheck();

    // Store in history (keep last 100)
    this.healthHistory.push(status);
    if (this.healthHistory.length > 100) {
      this.healthHistory.shift();
    }

    if (status.healthy) {
      console.log(`✅ Health check passed (${status.responseTime}ms)`);
      this.onHealthy?.(status);

      // Emit health check event
      this.emitEvent({
        type: 'health_check',
        data: status
      });
    } else {
      console.log(`❌ Health check failed: ${status.error}`);
      this.onUnhealthy?.(status);

      // Emit unhealthy event
      this.emitEvent({
        type: 'health_check',
        data: status
      });

      // Check if this is a crash (multiple consecutive failures)
      await this.detectCrash(status);
    }
  }

  /**
   * Perform health check on the service
   */
  private async performHealthCheck(): Promise<HealthStatus> {
    const startTime = Date.now();

    try {
      // Try health endpoint first
      let response;
      try {
        response = await axios.get(`${this.config.serviceUrl}/health`, {
          timeout: 10000,
          validateStatus: () => true // Don't throw on any status
        });
      } catch {
        // Health endpoint might not exist, try root
        response = await axios.get(this.config.serviceUrl, {
          timeout: 10000,
          validateStatus: () => true
        });
      }

      const responseTime = Date.now() - startTime;

      // 2xx and 3xx are considered healthy, 404 is ok (no /health endpoint)
      const healthy = response.status < 500 || response.status === 404;

      return {
        healthy,
        responseTime,
        statusCode: response.status,
        timestamp: new Date()
      };
    } catch (error: any) {
      return {
        healthy: false,
        error: error.message || 'Service unreachable',
        timestamp: new Date()
      };
    }
  }

  /**
   * Detect if service has crashed (3+ consecutive failures)
   */
  private async detectCrash(currentStatus: HealthStatus): Promise<void> {
    // Get last 3 health checks
    const recentChecks = this.healthHistory.slice(-3);

    // If all 3 are unhealthy, it's a crash
    const allUnhealthy = recentChecks.length >= 3 &&
                         recentChecks.every(check => !check.healthy);

    if (allUnhealthy) {
      // Fetch logs from Cloud Run
      const logs = await this.fetchCloudRunLogs();

      const crashEvent: CrashEvent = {
        timestamp: new Date(),
        errorMessage: currentStatus.error || 'Service crashed',
        errorLogs: logs,
        crashCount: this.crashEvents.length + 1
      };

      this.crashEvents.push(crashEvent);

      console.log(`\n🚨 CRASH DETECTED! (Crash #${crashEvent.crashCount})`);
      console.log(`Error: ${crashEvent.errorMessage}`);
      console.log(`Recent logs (last 10 lines):`);
      logs.slice(-10).forEach(log => console.log(`  ${log}`));

      // Emit crash event
      this.emitEvent({
        type: 'crash',
        data: crashEvent
      });

      // Trigger crash callback (will attempt auto-fix)
      if (this.onCrash) {
        await this.onCrash(crashEvent);
      }
    }
  }

  /**
   * Fetch logs from Cloud Run
   */
  private async fetchCloudRunLogs(): Promise<string[]> {
    try {
      const auth = new google.auth.GoogleAuth({
        keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
        scopes: ['https://www.googleapis.com/auth/cloud-platform']
      });

      const logging = google.logging({ version: 'v2', auth });

      // Get logs from last 5 minutes
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();

      const filter = `
        resource.type="cloud_run_revision"
        resource.labels.service_name="${this.config.serviceName}"
        timestamp >= "${fiveMinutesAgo}"
        severity >= ERROR
      `.trim();

      const response = await logging.entries.list({
        filter,
        orderBy: 'timestamp desc',
        pageSize: 50,
        resourceNames: [`projects/${this.config.gcpProject}`]
      } as any); // API typing issue - resourceNames is valid but not in types

      const logs = response.data.entries?.map((entry: any) => {
        return entry.textPayload || entry.jsonPayload?.message || JSON.stringify(entry.jsonPayload);
      }) || [];

      return logs;
    } catch (error) {
      console.error('Failed to fetch Cloud Run logs:', error);
      return ['Failed to fetch logs'];
    }
  }

  /**
   * Record an auto-fix event
   */
  recordAutoFix(autoFix: AutoFixEvent): void {
    this.autoFixEvents.push(autoFix);

    // Emit auto-fix event
    this.emitEvent({
      type: 'auto_fix',
      data: autoFix
    });

    // If successful, emit recovery event
    if (autoFix.success) {
      this.emitEvent({
        type: 'recovery',
        data: {
          timestamp: new Date(),
          fixEvent: autoFix
        }
      });
    }
  }

  /**
   * Emit a monitoring event
   */
  private emitEvent(event: Omit<MonitoringEvent, 'timestamp'>): void {
    const fullEvent: MonitoringEvent = {
      ...event,
      timestamp: new Date()
    };

    this.allEvents.push(fullEvent);

    // Keep only last 500 events
    if (this.allEvents.length > 500) {
      this.allEvents.shift();
    }

    // Call callback if provided
    this.onEvent?.(fullEvent);
  }

  /**
   * Get monitoring statistics
   */
  getStats() {
    const totalChecks = this.healthHistory.length;
    const healthyChecks = this.healthHistory.filter(h => h.healthy).length;
    const uptime = totalChecks > 0 ? (healthyChecks / totalChecks) * 100 : 0;

    const avgResponseTime = this.healthHistory
      .filter(h => h.responseTime)
      .reduce((sum, h) => sum + (h.responseTime || 0), 0) / healthyChecks || 0;

    // Get last health check
    const lastHealthCheck = this.healthHistory[this.healthHistory.length - 1];

    return {
      uptime: uptime.toFixed(2) + '%',
      totalChecks,
      healthyChecks,
      unhealthyChecks: totalChecks - healthyChecks,
      avgResponseTime: avgResponseTime.toFixed(0) + 'ms',
      crashCount: this.crashEvents.length,
      autoFixCount: this.autoFixEvents.length,
      successfulFixes: this.autoFixEvents.filter(f => f.success).length,
      isMonitoring: this.monitoring,
      lastCheck: lastHealthCheck,
      recentCrashes: this.crashEvents.slice(-5),
      recentFixes: this.autoFixEvents.slice(-10),
      recentEvents: this.allEvents.slice(-20)
    };
  }

  /**
   * Get all events
   */
  getAllEvents(): MonitoringEvent[] {
    return this.allEvents;
  }

  /**
   * Get chart data for visualization
   */
  getChartData() {
    // Get last 30 health checks for the chart
    const recentHealth = this.healthHistory.slice(-30);

    // Format for line chart (uptime & response time)
    const healthChartData = recentHealth.map((check, index) => ({
      timestamp: check.timestamp.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit'
      }),
      responseTime: check.responseTime || 0,
      healthy: check.healthy ? 1 : 0,
      statusCode: check.statusCode || 0
    }));

    // Auto-fix activity over time (group by hour)
    const fixActivityMap = new Map<string, { crashes: number; fixes: number; successful: number }>();

    this.autoFixEvents.forEach(fix => {
      const hour = new Date(fix.timestamp).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit'
      });

      if (!fixActivityMap.has(hour)) {
        fixActivityMap.set(hour, { crashes: 0, fixes: 0, successful: 0 });
      }

      const data = fixActivityMap.get(hour)!;
      data.fixes += 1;
      if (fix.success) data.successful += 1;
    });

    this.crashEvents.forEach(crash => {
      const hour = new Date(crash.timestamp).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit'
      });

      if (!fixActivityMap.has(hour)) {
        fixActivityMap.set(hour, { crashes: 0, fixes: 0, successful: 0 });
      }

      const data = fixActivityMap.get(hour)!;
      data.crashes += 1;
    });

    const activityChartData = Array.from(fixActivityMap.entries()).map(([time, data]) => ({
      time,
      crashes: data.crashes,
      fixes: data.fixes,
      successful: data.successful
    }));

    return {
      healthTimeline: healthChartData,
      activityTimeline: activityChartData
    };
  }
}

/**
 * In-memory store of active monitors
 */
const activeMonitors = new Map<string, ContinuousMonitor>();

/**
 * Start monitoring a deployed service
 */
export async function startMonitoring(
  config: MonitoringConfig,
  onCrash?: (crash: CrashEvent) => Promise<void>
): Promise<ContinuousMonitor> {
  // Stop existing monitor if any
  const existingMonitor = activeMonitors.get(config.deploymentId);
  if (existingMonitor) {
    existingMonitor.stop();
  }

  // Create and start new monitor
  const monitor = new ContinuousMonitor(config);

  await monitor.start({
    onHealthy: (status) => {
      // Silent success
    },
    onUnhealthy: (status) => {
      console.log(`⚠️  [${config.serviceName}] Unhealthy: ${status.error}`);
    },
    onCrash: onCrash || (async (crash) => {
      console.log(`\n🚨 [${config.serviceName}] Service crashed!`);
      console.log(`Crash count: ${crash.crashCount}`);
      console.log(`Error: ${crash.errorMessage}`);
      // Default: just log, don't auto-fix
    })
  });

  activeMonitors.set(config.deploymentId, monitor);

  return monitor;
}

/**
 * Stop monitoring a service
 */
export function stopMonitoring(deploymentId: string): void {
  const monitor = activeMonitors.get(deploymentId);
  if (monitor) {
    monitor.stop();
    activeMonitors.delete(deploymentId);
  }
}

/**
 * Get monitor for a deployment
 */
export function getMonitor(deploymentId: string): ContinuousMonitor | undefined {
  return activeMonitors.get(deploymentId);
}

/**
 * Get all active monitors
 */
export function getAllMonitors(): Map<string, ContinuousMonitor> {
  return activeMonitors;
}
