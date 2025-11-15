"use client";
import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function AuthSuccess() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const data = searchParams.get("data");
    if (data) {
      try {
        const userData = JSON.parse(decodeURIComponent(data));
        // Store user data and token in localStorage
        localStorage.setItem("user", JSON.stringify(userData.user));
        localStorage.setItem("token", userData.token);

        // Redirect to home page
        router.push("/");
      } catch (error) {
        console.error("Failed to parse auth data:", error);
        router.push("/");
      }
    } else {
      router.push("/");
    }
  }, [searchParams, router]);

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-white text-xl">Authenticating...</div>
    </div>
  );
}
