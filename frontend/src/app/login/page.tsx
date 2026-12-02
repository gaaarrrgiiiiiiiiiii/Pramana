"use client";

import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BadgeCheck, CircleAlert, LoaderCircle, Shield, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, type DemoUser } from "@/lib/apiFetch";
import styles from "./login.module.css";

const demoEnabled = process.env.NEXT_PUBLIC_DEMO_LOGIN === "true";
const demoRoles = [
  { id: "inspector", name: "Inspector", scope: "Bengaluru", Icon: BadgeCheck },
  { id: "superintendent", name: "Superintendent", scope: "Bengaluru + Mysuru", Icon: Shield },
  { id: "dgp", name: "DGP", scope: "Statewide", Icon: ShieldCheck },
] as const;
type DemoRole = (typeof demoRoles)[number]["id"];

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [demoRole, setDemoRole] = useState<DemoRole>("inspector");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState<"demo" | "credentials" | null>(null);
  const [slowSignIn, setSlowSignIn] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setSlowSignIn(true), 7000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  const signIn = async (
    mode: "demo" | "credentials",
    payload: { role: DemoRole } | { username: string; password: string },
  ) => {
    if (loading) return;
    setLoading(mode);
    setSlowSignIn(false);
    setError("");

    const result = await apiFetch<{ access_token: string; user: DemoUser }>(
      mode === "demo" ? "/api/demo-login" : "/api/login",
      { method: "POST", json: payload, timeoutMs: 95000 },
    );
    if (result.ok) {
      sessionStorage.setItem("token", result.data.access_token);
      sessionStorage.setItem("user", JSON.stringify(result.data.user));
      router.push("/dashboard");
    } else {
      setError(result.error);
      setLoading(null);
    }
  };

  const selectedRole = demoRoles.find((role) => role.id === demoRole) ?? demoRoles[0];

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername && password) {
      void signIn("credentials", { username: cleanUsername, password });
    }
  };

  const credentialForm = (
    <form onSubmit={handleLogin} className={styles.form} aria-busy={loading === "credentials"}>
      <div className={styles.field}>
        <label htmlFor="username">Username</label>
        <input
          id="username"
          name="username"
          type="text"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="e.g. demo_officer"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={error ? "login-error" : undefined}
          required
        />
      </div>

      <div className={styles.field}>
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          aria-describedby={error ? "login-error" : undefined}
          required
        />
      </div>

      <button className={styles.submit} type="submit" disabled={loading !== null}>
        {loading === "credentials" ? "Signing in…" : "Sign in"}
        {loading === "credentials" ? (
          <LoaderCircle size={17} className={styles.spinner} aria-hidden="true" />
        ) : (
          <ArrowRight size={17} aria-hidden="true" />
        )}
      </button>
    </form>
  );

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/landing" className={styles.wordmark} aria-label="PRAMANA home">
          PRAMANA
        </Link>
        <Link href="/landing" className={styles.back}>
          <ArrowLeft size={15} aria-hidden="true" />
          Back to overview
        </Link>
      </header>

      <div className={styles.layout}>
        <div className={styles.feature}>
          <div className={styles.featureCopy}>
            <p className={styles.featureTitle}>Case <strong>explorer</strong></p>
            <p>Explore historical FIR counts, crime hotspots, and reporting areas in English or Kannada.</p>
          </div>
          <Image
            className={styles.globe}
            src="/pramana-earth.webp"
            alt=""
            width={1600}
            height={610}
          />
        </div>

        <section className={styles.panel} aria-labelledby="login-heading">
          <div className={styles.card}>
            <h1 id="login-heading">Demo sign-in</h1>
            <p className={styles.intro}>
              {demoEnabled ? "Choose an officer role to explore historical FIR data." : "Use your assigned demo credentials."}
            </p>

            {error && (
              <div id="login-error" className={styles.error} role="alert">
                <CircleAlert size={17} aria-hidden="true" />
                {error}
              </div>
            )}
            {loading && slowSignIn && (
              <p className={styles.intro} role="status">The server may be waking up. The first sign-in can take about a minute.</p>
            )}
            {demoEnabled ? (
              <>
                <fieldset className={styles.roles} disabled={loading !== null}>
                  <legend className="sr-only">Demo officer role</legend>
                  {demoRoles.map(({ id, name, scope, Icon }) => (
                    <label key={id} className={styles.role}>
                      <input type="radio" name="demo-role" value={id} checked={demoRole === id}
                             onChange={() => setDemoRole(id)} />
                      <Icon size={17} aria-hidden="true" />
                      <span><strong>{name}</strong><small>{scope}</small></span>
                    </label>
                  ))}
                </fieldset>
                <button className={styles.submit + " " + styles.demo} type="button"
                        disabled={loading !== null} aria-busy={loading === "demo"}
                        onClick={() => void signIn("demo", { role: demoRole })}>
                  {loading === "demo" ? "Opening demo…" : `Continue as ${selectedRole.name}`}
                  {loading === "demo" ? (
                    <LoaderCircle size={17} className={styles.spinner} aria-hidden="true" />
                  ) : (
                    <ArrowRight size={17} aria-hidden="true" />
                  )}
                </button>
                <details className={styles.credentials}>
                  <summary>Sign in with assigned credentials</summary>
                  {credentialForm}
                </details>
              </>
            ) : credentialForm}
          </div>
        </section>
      </div>
    </main>
  );
}
