"use client";
import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import logo from "@/assets/logo.png";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface DeploymentStatus {
  id: string;
  repoFullName: string;
  status: 'cloning' | 'analyzing' | 'building' | 'deploying' | 'monitoring' | 'completed' | 'failed';
  progress: number;
  currentStep: string;
  logs: string[];
  error?: string;
  deploymentUrl?: string;
  selfHealing?: boolean;
}

interface MonitoringStats {
  uptime: string;
  totalChecks: number;
  healthyChecks: number;
  avgResponseTime: string;
  crashCount: number;
  autoFixCount: number;
  successfulFixes: number;
  isMonitoring: boolean;
  status: string;
  healthStatus: string;
  lastCheckTime?: Date;
  recentEvents?: Array<{
    type: string;
    timestamp: Date;
    data: any;
  }>;
  recentFixes?: Array<{
    timestamp: Date;
    errorType: string;
    diagnosis: string;
    fixesApplied: string[];
    success: boolean;
  }>;
}

interface ChartData {
  healthTimeline: Array<{
    timestamp: string;
    responseTime: number;
    healthy: number;
    statusCode: number;
  }>;
  activityTimeline: Array<{
    time: string;
    crashes: number;
    fixes: number;
    successful: number;
  }>;
}

export default function DashboardPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const deploymentId = searchParams.get('deployment');

  const [deployment, setDeployment] = useState<DeploymentStatus | null>(null);
  const [monitoring, setMonitoring] = useState<MonitoringStats | null>(null);
  const [chartData, setChartData] = useState<ChartData | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const fetchDeploymentStatus = async () => {
    if (!deploymentId) return;

    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`http://localhost:3001/api/deployment/status/${deploymentId}`, {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setDeployment(data);
        setIsLoading(false);

        // If deployment is completed or monitoring, fetch monitoring stats
        if (data.status === 'completed' || data.status === 'monitoring') {
          fetchMonitoringStats();
        }
      }
    } catch (error) {
      console.error("Failed to fetch deployment status:", error);
      setIsLoading(false);
    }
  };

  const fetchMonitoringStats = async () => {
    if (!deploymentId) return;

    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`http://localhost:3001/api/deployment/monitor/${deploymentId}`, {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        console.log('📊 Monitoring data:', data.monitoring);
        console.log('📈 Chart data:', data.chartData);
        setMonitoring(data.monitoring);
        setChartData(data.chartData || null);
      }
    } catch (error) {
      // Monitoring might not be active yet
      console.log("Monitoring not active yet");
    }
  };

  useEffect(() => {
    if (!deploymentId) return;

    setIsLoading(true);

    const pollInterval = setInterval(async () => {
      await fetchDeploymentStatus();
    }, 2000);

    fetchDeploymentStatus();

    return () => clearInterval(pollInterval);
  }, [deploymentId]);

  if (!deploymentId) {
    return (
      <div className="max-w-[80%] mx-auto min-h-screen text-white">
        <header className="flex justify-between p-2">
          <Image src={logo} alt="logo" width={240} />
          <button
            onClick={() => router.push("/")}
            className="rounded-full border px-4 py-2 hover:bg-transparent bg-white transition-colors hover:text-white text-black"
          >
            new deployment
          </button>
        </header>

        <div className="mt-32 text-center">
          <h1 className="text-7xl font-light mb-4">Dashboard</h1>
          <p className="text-2xl text-white/60 mt-8">No active deployment</p>
        </div>
      </div>
    );
  }

  if (isLoading && !deployment) {
    return (
      <div className="max-w-[80%] mx-auto min-h-screen text-white flex items-center justify-center">
        <div className="text-2xl text-white/60">Loading deployment...</div>
      </div>
    );
  }

  return (
    <div className="max-w-[80%] mx-auto min-h-screen text-white">
      <header className="flex justify-between p-2">
        <Image src={logo} alt="logo" width={240} />
        <button
          onClick={() => router.push("/")}
          className="rounded-full border px-4 py-2 hover:bg-transparent bg-white transition-colors hover:text-white text-black"
        >
          new deployment
        </button>
      </header>

      {deployment && (
        <div className="mt-10">
          {/* Title */}
          <div className="mb-12">
            <h1 className="text-7xl font-light mb-4">
              {deployment.repoFullName}
            </h1>
            <p className="text-2xl text-white/60 font-extralight">
              {deployment.currentStep}
            </p>

            {/* Live Monitoring Banner - Shows when monitoring or completed */}
            {(deployment.status === 'monitoring' || deployment.status === 'completed') && deployment.selfHealing !== false && (
              <div className="mt-6 inline-flex items-center gap-3 px-6 py-3 bg-green-500/10 border border-green-500/30 rounded-full animate-pulse-subtle">
                <div className="relative">
                  <div className="w-3 h-3 bg-green-500 rounded-full animate-ping absolute"></div>
                  <div className="w-3 h-3 bg-green-500 rounded-full"></div>
                </div>
                <span className="text-green-400 font-medium">
                🦧 Monkeey is live monitoring your deployment
                </span>
                <div className="text-xs text-green-400/60">
                  Auto-healing enabled • Checks every 30s
                </div>
              </div>
            )}
          </div>

          {/* Progress */}
          <div className="mb-12">
            <div className="flex items-center gap-4 mb-3">
              <div className="text-white/60 text-sm">{deployment.progress}%</div>
              <div className="flex-1 h-px bg-white/20">
                <div
                  className="h-full bg-white transition-all duration-500"
                  style={{ width: `${deployment.progress}%` }}
                />
              </div>
            </div>
          </div>

          {/* Status Steps */}
          <div className="flex gap-6 mb-12">
            {[
              { key: 'cloning', label: 'clone' },
              { key: 'analyzing', label: 'analyze' },
              { key: 'building', label: 'build' },
              { key: 'deploying', label: 'deploy' },
              { key: 'monitoring', label: 'monitor' }
            ].map(({ key, label }) => {
              const isActive = deployment.status === key;
              const isPast = ['cloning', 'analyzing', 'building', 'deploying', 'monitoring'].indexOf(deployment.status) >
                             ['cloning', 'analyzing', 'building', 'deploying', 'monitoring'].indexOf(key);

              return (
                <div
                  key={key}
                  className={`text-sm transition-colors ${
                    isActive ? 'text-white' :
                    isPast ? 'text-white/40' :
                    'text-white/20'
                  }`}
                >
                  {label}
                </div>
              );
            })}
          </div>

          {/* Logs */}
          <div className="border border-white/10 rounded-xl p-6">
            <h2 className="text-sm text-white/60 mb-4">Logs</h2>
            <div className="space-y-1 max-h-96 overflow-y-auto font-mono text-sm">
              {deployment.logs && deployment.logs.length > 0 ? (
                deployment.logs.map((log, idx) => (
                  <div key={idx} className="text-white/70">
                    Build {log}
                  </div>
                ))
              ) : (
                <div className="text-white/40">No logs yet...</div>
              )}
            </div>
          </div>

          {/* Success */}
          {deployment.status === 'completed' && deployment.deploymentUrl && (
            <>
              <div className="mt-12 text-center">
                <div className="text-2xl text-white/80 mb-6">Deployment successful</div>
                <a
                  href={deployment.deploymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block px-8 py-3 border border-white rounded-full hover:bg-white hover:text-black transition-colors"
                >
                  visit live app
                </a>
                <div className="mt-4 text-sm text-white/40">{deployment.deploymentUrl}</div>
              </div>

              {/* Autonomous Monitoring Section */}
              {monitoring && (
                <div className="mt-16">
                  <div className="mb-8">
                    <h2 className="text-5xl font-light mb-2">Autonomous Monitoring</h2>
                    <p className="text-white/60">Monkee is watching your app and will auto-fix crashes 24/7</p>
                  </div>

                  {/* Health Status Card */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <div className="border border-white/10 rounded-xl p-6">
                      <div className="flex items-center gap-3 mb-2">
                        <div className={`w-3 h-3 rounded-full ${monitoring.healthStatus === 'healthy' ? 'bg-green-500' : 'bg-red-500'} animate-pulse`}></div>
                        <div className="text-sm text-white/60">Status</div>
                      </div>
                      <div className="text-2xl font-light capitalize">{monitoring.healthStatus}</div>
                      <div className="text-xs text-white/40 mt-1">Last checked: just now</div>
                    </div>

                    <div className="border border-white/10 rounded-xl p-6">
                      <div className="text-sm text-white/60 mb-2">Uptime</div>
                      <div className="text-2xl font-light">{monitoring.uptime}</div>
                      <div className="text-xs text-white/40 mt-1">{monitoring.healthyChecks}/{monitoring.totalChecks} checks passed</div>
                    </div>

                    <div className="border border-white/10 rounded-xl p-6">
                      <div className="text-sm text-white/60 mb-2">Response Time</div>
                      <div className="text-2xl font-light">{monitoring.avgResponseTime}</div>
                      <div className="text-xs text-white/40 mt-1">Average latency</div>
                    </div>
                  </div>

                  {/* Health Charts */}
                  {chartData && chartData.healthTimeline.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                      {/* Response Time Chart */}
                      <div className="border border-white/10 rounded-xl p-6">
                        <h3 className="text-lg font-light mb-4">📊 Response Time & Health</h3>
                        <ResponsiveContainer width="100%" height={250}>
                          <LineChart data={chartData.healthTimeline}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                            <XAxis
                              dataKey="timestamp"
                              stroke="#ffffff40"
                              tick={{ fill: '#ffffff60', fontSize: 12 }}
                            />
                            <YAxis
                              stroke="#ffffff40"
                              tick={{ fill: '#ffffff60', fontSize: 12 }}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#1a1a1a',
                                border: '1px solid #ffffff20',
                                borderRadius: '8px',
                                color: '#ffffff'
                              }}
                            />
                            <Legend
                              wrapperStyle={{ color: '#ffffff80' }}
                            />
                            <Line
                              type="monotone"
                              dataKey="responseTime"
                              stroke="#10b981"
                              strokeWidth={2}
                              name="Response Time (ms)"
                              dot={{ fill: '#10b981', r: 3 }}
                            />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Auto-Fix Activity Chart */}
                      <div className="border border-white/10 rounded-xl p-6">
                        <h3 className="text-lg font-light mb-4">🔧 Auto-Fix Activity</h3>
                        {chartData.activityTimeline.length > 0 ? (
                          <ResponsiveContainer width="100%" height={250}>
                            <BarChart data={chartData.activityTimeline}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                              <XAxis
                                dataKey="time"
                                stroke="#ffffff40"
                                tick={{ fill: '#ffffff60', fontSize: 12 }}
                              />
                              <YAxis
                                stroke="#ffffff40"
                                tick={{ fill: '#ffffff60', fontSize: 12 }}
                              />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: '#1a1a1a',
                                  border: '1px solid #ffffff20',
                                  borderRadius: '8px',
                                  color: '#ffffff'
                                }}
                              />
                              <Legend
                                wrapperStyle={{ color: '#ffffff80' }}
                              />
                              <Bar
                                dataKey="crashes"
                                fill="#ef4444"
                                name="Crashes"
                                radius={[8, 8, 0, 0]}
                              />
                              <Bar
                                dataKey="fixes"
                                fill="#f59e0b"
                                name="Fixes Applied"
                                radius={[8, 8, 0, 0]}
                              />
                              <Bar
                                dataKey="successful"
                                fill="#10b981"
                                name="Successful Fixes"
                                radius={[8, 8, 0, 0]}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <div className="flex items-center justify-center h-[250px] text-white/40">
                            No auto-fix activity yet - your app is running smoothly!
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Auto-Fix Stats */}
                  {(monitoring.autoFixCount > 0 || monitoring.crashCount > 0) && (
                    <div className="border border-white/10 rounded-xl p-6 mb-6">
                      <h3 className="text-lg font-light mb-4">🔧 Auto-Healing Activity</h3>
                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <div className="text-sm text-white/60 mb-1">Crashes Detected</div>
                          <div className="text-3xl font-light">{monitoring.crashCount}</div>
                        </div>
                        <div>
                          <div className="text-sm text-white/60 mb-1">Auto-Fixes Applied</div>
                          <div className="text-3xl font-light">{monitoring.autoFixCount}</div>
                        </div>
                        <div>
                          <div className="text-sm text-white/60 mb-1">Success Rate</div>
                          <div className="text-3xl font-light">
                            {monitoring.autoFixCount > 0
                              ? `${((monitoring.successfulFixes / monitoring.autoFixCount) * 100).toFixed(0)}%`
                              : 'N/A'}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Recent Auto-Fixes Timeline */}
                  {monitoring.recentFixes && monitoring.recentFixes.length > 0 && (
                    <div className="border border-white/10 rounded-xl p-6 mb-6">
                      <h3 className="text-lg font-light mb-4">📋 Recent Auto-Fixes</h3>
                      <div className="space-y-4">
                        {monitoring.recentFixes.map((fix, idx) => (
                          <div key={idx} className="border-l-2 border-green-500/30 pl-4 py-2">
                            <div className="flex items-center gap-2 mb-1">
                              <span className={`text-xs px-2 py-1 rounded-full ${fix.success ? 'bg-green-500/20 text-green-300' : 'bg-red-500/20 text-red-300'}`}>
                                {fix.success ? '✓ Fixed' : '✗ Failed'}
                              </span>
                              <span className="text-xs text-white/40">
                                {new Date(fix.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                            <div className="text-sm text-white/80 mb-1">{fix.diagnosis}</div>
                            <div className="text-xs text-white/50">
                              Type: {fix.errorType} • Changes: {fix.fixesApplied.join(', ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Watchdog Info */}
                  <div className="border border-white/10 rounded-xl p-6">
                    <h3 className="text-lg font-light mb-4">👁️ Watchdog Settings</h3>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <div className="text-white/60 mb-1">Check Interval</div>
                        <div className="text-white/90">Every 30 seconds</div>
                      </div>
                      <div>
                        <div className="text-white/60 mb-1">Auto-Fix</div>
                        <div className="text-green-400">✓ Enabled</div>
                      </div>
                      <div>
                        <div className="text-white/60 mb-1">Crash Threshold</div>
                        <div className="text-white/90">3 consecutive failures</div>
                      </div>
                      <div>
                        <div className="text-white/60 mb-1">Max Fix Attempts</div>
                        <div className="text-white/90">3 per crash</div>
                      </div>
                    </div>
                  </div>

                  {/* Live Indicator */}
                  {monitoring.isMonitoring && (
                    <div className="mt-6 text-center">
                      <div className="inline-flex items-center gap-2 text-sm text-white/60">
                        <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
                        Monkee is actively monitoring your app
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Error */}
          {deployment.status === 'failed' && deployment.error && (
            <div className="mt-12">
              <div className="text-2xl text-white/80 mb-4">Deployment failed</div>
              <div className="text-white/60 font-mono text-sm mb-6">{deployment.error}</div>
              <button
                onClick={() => router.push("/")}
                className="px-6 py-2 border border-white rounded-full hover:bg-white hover:text-black transition-colors"
              >
                try again
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
