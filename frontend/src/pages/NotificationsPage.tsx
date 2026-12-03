import { useEffect, useState } from "react";
import { Bell, CheckCheck, Shield } from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatDateTime } from "../lib/utils";
import type { NotificationItem } from "../types/erp";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "../components/ui/primitives";

interface AuditEntry {
  id: number;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id?: number | null;
  details: Record<string, unknown>;
  created_at: string;
}

export function NotificationsPage({ onUnreadChange }: { onUnreadChange: (count: number) => void }) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [audits, setAudits] = useState<AuditEntry[]>([]);

  const load = async () => {
    const [nData, aData] = await Promise.all([
      apiRequest<{ unread_count: number; items: NotificationItem[] }>("/api/notifications"),
      apiRequest<AuditEntry[]>("/api/notifications/audit-logs?limit=50"),
    ]);
    setNotifications(nData.items);
    setAudits(aData);
    onUnreadChange(nData.unread_count);
  };

  useEffect(() => {
    void load();
  }, []);

  const markRead = async (id: number) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: "POST" });
    await load();
  };

  const markAllRead = async () => {
    await apiRequest("/api/notifications/read-all", { method: "POST" });
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Notifications & Immutable Audit Trail</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time operational alerts and complete chronological audit log of every ERP action
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={markAllRead}>
          <CheckCheck className="h-4 w-4" /> Mark All Read
        </Button>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <Bell className="h-4 w-4 text-blue-600" />
            <CardTitle>Alert Feed ({notifications.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 flex items-start justify-between gap-3 ${
                  !n.is_read ? "bg-blue-50/40 dark:bg-blue-950/20" : ""
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={n.category.includes("out") ? "danger" : n.category.includes("low") ? "warning" : "info"}>
                      {n.category.replace(/_/g, " ")}
                    </Badge>
                    <span className="text-[11px] text-slate-400">{formatDateTime(n.created_at)}</span>
                  </div>
                  <div className="text-sm font-semibold">{n.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                </div>
                {!n.is_read && (
                  <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>
                    Mark read
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-600" />
            <CardTitle>System Audit Logs ({audits.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Timestamp</th>
                  <th className="px-3 py-2.5">Actor</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {audits.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 text-slate-500">{formatDateTime(a.created_at)}</td>
                    <td className="px-3 py-2 font-mono">{a.actor_email}</td>
                    <td className="px-3 py-2 font-semibold">{a.action}</td>
                    <td className="px-3 py-2">{a.entity_type} {a.entity_id ? `#${a.entity_id}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
