import React, { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Mail,
  Moon,
  Phone,
  Receipt,
  Sun,
  UserPlus,
  UserRound,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../context/ToastContext";
import { Button, Input, Label } from "../components/ui/primitives";

export function LoginPage() {
  const { login, signup } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [showPass, setShowPass] = useState(false);

  // Sign In fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Sign Up fields
  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [department, setDepartment] = useState("Operations");
  const [regPassword, setRegPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [submitting, setSubmitting] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login(email, password);
      toast("Signed in to SmartStock ERP", undefined, "success");
    } catch (err) {
      toast("Sign in failed", err instanceof Error ? err.message : "Invalid credentials", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regPassword !== confirmPassword) {
      toast("Passwords do not match", "Please re-enter matching passwords.", "error");
      return;
    }
    setSubmitting(true);
    try {
      await signup({
        full_name: fullName,
        email: regEmail,
        password: regPassword,
        phone: phone || undefined,
        department: department || "Operations",
      });
      toast(
        "Account Created!",
        "Signed in as User. Boss can also promote your account to Manager anytime.",
        "success"
      );
    } catch (err) {
      toast("Sign up failed", err instanceof Error ? err.message : "Could not create account", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#f5f7fa] dark:bg-[#070b14]">
      {/* Left Architectural Showcase Panel */}
      <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden bg-[#080d1a] text-white p-12 flex-col justify-between border-r border-slate-800/80">
        {/* Ambient Gradients */}
        <div className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-teal-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-amber-500/15 blur-3xl" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage: "radial-gradient(#94a3b8 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        />

        {/* Brand Header */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-600 text-slate-950 flex items-center justify-center shadow-lg shadow-teal-500/20">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight text-white">SmartStock ERP</div>
              <div className="text-xs text-teal-400 font-medium">Inventory, Procurement &amp; GST Suite</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live SerpAPI Ready
          </span>
        </div>

        {/* Hero Messaging & Role Highlights */}
        <div className="relative z-10 max-w-lg space-y-8 my-auto py-8">
          <div>
            <h1 className="text-3xl xl:text-4xl font-bold tracking-tight leading-tight">
              Run stock, approvals &amp;{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-teal-300 via-emerald-300 to-amber-300">
                GST invoicing
              </span>{" "}
              in one place.
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Separate executive Boss controls and independent Manager workspaces — built around live supplier pricing and clean accountability.
            </p>
          </div>

          <div className="space-y-3">
            <div className="rounded-2xl border border-amber-500/25 bg-white/[0.03] backdrop-blur p-4 flex items-start gap-3.5">
              <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                <Crown className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-amber-200">Boss Command Portal</div>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Assign registered accounts as Managers, route goods orders to a chosen Manager, guide selling prices, and sign off PRs.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-teal-500/25 bg-white/[0.03] backdrop-blur p-4 flex items-start gap-3.5">
              <div className="h-9 w-9 rounded-xl bg-teal-500/15 text-teal-300 flex items-center justify-center shrink-0">
                <Globe className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-teal-200">Independent Manager Sourcing</div>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Compare top live Google Shopping India prices alongside regular vendors, split partial stock dispatches, and submit POs cleanly.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-700/70 bg-white/[0.02] backdrop-blur p-4 flex items-start gap-3.5">
              <div className="h-9 w-9 rounded-xl bg-indigo-500/15 text-indigo-300 flex items-center justify-center shrink-0">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-200">Automated GST &amp; PDF Documents</div>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Clear Without GST and After GST accounting with instant GST Invoice, PO, Delivery Challan, and QR Rack Label PDFs.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Status Footer */}
        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400 border-t border-slate-800/80 pt-5">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Independent Tab Sessions
          </span>
          <span>SQLite / Supabase Ready</span>
        </div>
      </div>

      {/* Right Authentication Workspace */}
      <div className="lg:col-span-6 relative flex flex-col justify-center items-center p-6 sm:p-10 bg-[#f5f7fa] dark:bg-[#0b1120]">
        <button
          type="button"
          onClick={toggleTheme}
          title="Toggle light/dark mode"
          className="absolute top-5 right-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shadow-sm"
        >
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* Mobile Brand Header */}
        <div className="lg:hidden flex items-center gap-2.5 mb-7">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">SmartStock ERP</div>
            <div className="text-[11px] text-teal-600 dark:text-teal-400 font-medium">Boss &amp; Manager Portal</div>
          </div>
        </div>

        <div className="w-full max-w-[430px] rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/95 p-7 sm:p-8 shadow-xl shadow-slate-900/5 dark:shadow-black/30">
          {/* Segmented Mode Switch */}
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-950 p-1 mb-6 border border-slate-200/70 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMode("signin")}
              className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                mode === "signin"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode("signup")}
              className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                mode === "signup"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              Create Account
            </button>
          </div>

          {mode === "signin" ? (
            <>
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Sign in to workspace
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Enter your independent Boss or Manager credentials below.
                </p>
              </div>

              <form onSubmit={handleSignIn} className="mt-6 space-y-4">
                <div>
                  <Label htmlFor="email">Email address</Label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      required
                      placeholder="name@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-9 h-10"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      id="password"
                      type={showPass ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pl-9 pr-10 h-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      aria-label={showPass ? "Hide password" : "Show password"}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button type="submit" disabled={submitting} className="w-full h-10 font-semibold">
                  {submitting ? "Signing in..." : "Sign In"}
                  {!submitting && <ArrowRight className="h-4 w-4" />}
                </Button>
              </form>

              <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
                New team member?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className="font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Create an account
                </button>
              </p>
            </>
          ) : (
            <>
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Create account
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Start right away as a User — Boss can promote you to Manager if needed.
                </p>
              </div>

              <form onSubmit={handleSignUp} className="mt-5 space-y-3.5">
                <div>
                  <Label htmlFor="reg-name">Full Name *</Label>
                  <div className="relative">
                    <UserRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      id="reg-name"
                      required
                      placeholder="e.g., Priya Sharma"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="pl-9 h-10"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="reg-email">Work Email *</Label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      id="reg-email"
                      type="email"
                      required
                      placeholder="priya@company.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="pl-9 h-10"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="reg-phone">Phone</Label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <Input
                        id="reg-phone"
                        placeholder="+91 98..."
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="pl-9 h-10"
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="reg-dept">Department</Label>
                    <div className="relative">
                      <Building2 className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <Input
                        id="reg-dept"
                        placeholder="Procurement"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        className="pl-9 h-10"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="reg-pass">Password *</Label>
                    <Input
                      id="reg-pass"
                      type={showPass ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="Min 6 chars"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="h-10"
                    />
                  </div>
                  <div>
                    <Label htmlFor="reg-pass2">Confirm *</Label>
                    <Input
                      id="reg-pass2"
                      type={showPass ? "text" : "password"}
                      required
                      minLength={6}
                      placeholder="Repeat"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="h-10"
                    />
                  </div>
                </div>

                <Button type="submit" disabled={submitting} className="w-full h-10 font-semibold">
                  <UserPlus className="h-4 w-4" />
                  {submitting ? "Creating account..." : "Create User Account"}
                </Button>
              </form>

              <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Already registered?{" "}
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className="font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Sign in here
                </button>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
