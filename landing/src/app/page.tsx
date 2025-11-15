"use client";
import Image from "next/image";
import logo from "@/assets/logo.png";
import background from "@/assets/background-img.png"
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";

interface User {
  id: string;
  username: string;
  email: string;
  avatar: string;
  githubToken: string;
}

interface Repo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  clone_url: string;
  default_branch: string;
  updated_at: string;
}

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<Repo | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);

  useEffect(() => {
    // Check if user is authenticated
    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (error) {
        console.error("Failed to parse user data:", error);
        localStorage.removeItem("user");
      }
    }
  }, []);

  // Fetch repos when user is authenticated
  useEffect(() => {
    if (user) {
      fetchRepos();
    }
  }, [user]);

  const fetchRepos = async () => {
    if (!user) return;

    setIsLoadingRepos(true);
    try {
      const token = localStorage.getItem("token");
      console.log("Fetching repos with token:", token ? "exists" : "missing");

      const response = await fetch("http://localhost:3001/github/repos", {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });

      console.log("Response status:", response.status);

      if (response.ok) {
        const data = await response.json();
        console.log("Repos fetched:", data.repos?.length || 0, data);
        setRepos(data.repos || []);
      } else {
        const error = await response.text();
        console.error("Failed to fetch repos:", response.status, error);
      }
    } catch (error) {
      console.error("Failed to fetch repos:", error);
    } finally {
      setIsLoadingRepos(false);
    }
  };

  const handleGithubAuth = async () => {
    try {
      const response = await fetch("http://localhost:3001/auth/github");
      const data = await response.json();
      if (data.authUrl) {
        window.location.href = data.authUrl;
      }
    } catch (error) {
      console.error("Failed to initiate GitHub OAuth:", error);
    }
  };

  const handleDeploy = async () => {
    if (!selectedRepo) {
      alert("Please select a repository first");
      return;
    }

    try {
      const token = localStorage.getItem("token");
      console.log("Deploying repository:", selectedRepo.full_name);

      const response = await fetch("http://localhost:3001/api/deployment/deploy", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          repoFullName: selectedRepo.full_name,
          branch: selectedRepo.default_branch
        })
      });

      if (response.ok) {
        const data = await response.json();
        console.log("Deployment initiated:", data);

        // Redirect to dashboard with deployment ID
        router.push(`/dashboard?deployment=${data.deploymentId}`);
      } else {
        const error = await response.json();
        alert(`Deployment failed: ${error.error}`);
      }
    } catch (error) {
      console.error("Deployment error:", error);
      alert("Failed to start deployment");
    }
  };

  return (
    <div className="max-w-[80%] mx-auto">
      <header className="flex justify-between p-2">
        <Image src={logo} alt="logo" width={240} />
        <button
          onClick={() => router.push("/dashboard")}
          className="rounded-full border px-3 hover:bg-transparent bg-white transition-colors hover:text-white text-black"
        >
          dashboard
        </button>
      </header>
      <section className="mt-10">
        <div className="w-280">

          <h1 className="text-7xl font-(family-name:--font-geist-sans)">
          One click Deployment infrastructure that fixes itself.
        </h1>
        <p className="text-2xl text-white/80 mt-4 font-extralight">
          Monkeey deploys agent that analyzes, fixes, and ships your code. Fully autonomous.
        </p>
        </div>
      
                <div className="min-h-160  rounded-xl mt-6 bg-main ">
          <div className="min-h-156 rounded-xl mt-6 bg-main ">
            <div className="min-h-152  rounded-xl mt-6 bg-contrast">
              <div className="min-h-149 rounded-xl mt-6 bg-pink relative overflow-hidden flex items-center justify-center">
                <Image
                  src={background}
                  alt="background"
                  fill
                  className="object-cover z-0"
                />
                <div className="relative z-10 flex flex-col items-center gap-4">
                  <div className="relative w-140">
                    <div className="bg-white p-3 rounded-full flex gap-3 items-center">
                      <div className="flex-1 relative">
                        <input
                          type="text"
                          value={selectedRepo?.full_name || ""}
                          onChange={() => {}} // Required by React, actual selection happens via dropdown
                          onFocus={() => {
                            console.log("Input focused, user:", !!user, "repos count:", repos.length);
                            if (user) setShowDropdown(true);
                          }}
                          readOnly
                          className="bg-transparent font-medium focus:outline-none text-slate-900 placeholder:text-black/50 w-full px-2 cursor-pointer"
                          placeholder={user ? (isLoadingRepos ? "loading repos..." : "select a repository") : "connect github first"}
                        />

                        {/* Dropdown */}
                        {showDropdown && (
                          <>
                            {/* Click outside to close dropdown */}
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setShowDropdown(false)}
                            />
                            <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-xl max-h-80 overflow-y-auto z-50">
                              {isLoadingRepos ? (
                                <div className="px-6 py-4 text-center text-slate-600">
                                  Loading repositories...
                                </div>
                              ) : repos.length === 0 ? (
                                <div className="px-6 py-4 text-center">
                                  <div className="text-slate-900 font-medium">No repositories found</div>
                                  <div className="text-sm text-slate-600 mt-1">
                                    Please re-authenticate to fetch your repos
                                  </div>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      // Clear old auth and re-authenticate
                                      localStorage.removeItem("user");
                                      localStorage.removeItem("token");
                                      setShowDropdown(false);
                                      handleGithubAuth();
                                    }}
                                    className="mt-3 px-4 py-2 bg-black text-white rounded-full text-sm hover:bg-black/90"
                                  >
                                    Re-authenticate
                                  </button>
                                </div>
                              ) : (
                                repos.map((repo) => (
                                  <button
                                    key={repo.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedRepo(repo);
                                      setShowDropdown(false);
                                    }}
                                    className="w-full text-left px-6 py-3 hover:bg-gray-100 transition-colors border-b border-gray-100 last:border-b-0 first:rounded-t-2xl last:rounded-b-2xl"
                                  >
                                    <div className="font-semibold text-slate-900">{repo.full_name}</div>
                                    {repo.description && (
                                      <div className="text-sm text-slate-600 truncate">{repo.description}</div>
                                    )}
                                    <div className="flex gap-2 items-center mt-1">
                                      {repo.private && (
                                        <span className="text-xs bg-brown-100 text-stone-800 px-2 py-0.5 rounded-full">Private</span>
                                      )}
                                      <span className="text-xs text-slate-500">
                                        Updated {new Date(repo.updated_at).toLocaleDateString()}
                                      </span>
                                    </div>
                                  </button>
                                ))
                              )}
                            </div>
                          </>
                        )}
                      </div>
                      <button
                        onClick={handleDeploy}
                        disabled={!selectedRepo}
                        className="bg-black text-white rounded-full px-6 py-2 hover:bg-black/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        deploy
                      </button>
                    </div>
                  </div>

                  <button
                    onClick={handleGithubAuth}
                    className="rounded-full border border-white px-6 py-2 bg-white/10 backdrop-blur-sm hover:bg-white/20 transition-colors text-white -mt-2"
                  >
                    {user ? user.username : "connect github"}
                  </button>
                </div>
              </div>
            </div>          
          </div>
        </div>
      </section>
    </div>
  );
}
