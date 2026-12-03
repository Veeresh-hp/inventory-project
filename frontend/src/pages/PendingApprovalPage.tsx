import { Clock, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { Button, Card, CardContent } from "../components/ui/primitives";

export function PendingApprovalPage() {
  const { user, refreshUser, logout } = useAuth();

  return (
    <div className="min-h-screen bg-[#f6f8f9] dark:bg-slate-950 flex items-center justify-center p-4">
      <Card className="w-full max-w-lg border-amber-300/60 dark:border-amber-800/50 shadow-xl">
        <CardContent className="p-8 space-y-5 text-center">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 flex items-center justify-center">
            <Clock className="h-7 w-7" />
          </div>

          <div>
            <h1 className="text-xl font-bold tracking-tight">Awaiting Boss Manager Assignment</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
              Your account is registered, and the Boss has been notified. Once the Boss assigns you as a Manager from the Boss Portal, your workspace will unlock automatically.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-left text-xs space-y-1.5">
            <div><span className="text-slate-400">Name:</span> <strong>{user?.full_name}</strong></div>
            <div><span className="text-slate-400">Email:</span> <strong>{user?.email}</strong></div>
            <div><span className="text-slate-400">Department:</span> <strong>{user?.department || "Operations"}</strong></div>
            <div className="flex items-center gap-1.5 pt-1 text-amber-600 dark:text-amber-400 font-semibold">
              <ShieldAlert className="h-3.5 w-3.5" /> Status: {user?.role.display_name || "Pending Assignment"}
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="outline" onClick={() => void refreshUser()}>
              <RefreshCw className="h-4 w-4" /> Check Approval Status
            </Button>
            <Button variant="ghost" onClick={logout}>
              <LogOut className="h-4 w-4" /> Sign Out
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
