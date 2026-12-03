import React, { useEffect, useState } from "react";
import { Building2, CheckCircle2, Database, Globe, KeyRound, Lock, Mail, MessageSquare, Shield } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { apiRequest } from "../lib/api";
import type { CompanySettings } from "../types/erp";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Textarea } from "../components/ui/primitives";

interface IntegrationStatus {
  database: { mode: string; configured_postgresql: boolean; note: string };
  authentication: { mode: string; supabase_configured: boolean };
  marketplace_apis: {
    serpapi_google_shopping: { configured: boolean; mode: string; note: string };
    rapidapi_product_search: { configured: boolean; mode: string; note: string };
    custom_supplier_api: { configured: boolean; mode: string; note: string };
    manual_verified_entry: { configured: boolean; mode: string; note: string };
  };
  communication_channels: {
    in_app: { configured: boolean; status: string };
    email_smtp: { configured: boolean; status: string; note: string };
    whatsapp_cloud_api: { configured: boolean; status: string; note: string };
  };
}

export function SettingsPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isAdmin = user?.role.name === "admin";
  const isBossOrManager = user?.role.name === "admin" || user?.role.name === "boss";

  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [companyForm, setCompanyForm] = useState<CompanySettings>({
    company_name: "",
    logo_url: "",
    address: "",
    phone: "",
    email: "",
    currency_symbol: "₹",
    gst_number: "",
  });
  const [pwForm, setPwForm] = useState({
    current_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [form, setForm] = useState({
    serpapi_key: "",
    rapidapi_key: "",
    custom_supplier_api_url: "",
    smtp_host: "",
    smtp_user: "",
    smtp_password: "",
  });

  const load = async () => {
    const [res, comp] = await Promise.all([
      apiRequest<IntegrationStatus>("/api/integrations/status"),
      apiRequest<CompanySettings>("/api/integrations/company"),
    ]);
    setStatus(res);
    setCompanyForm({
      company_name: comp.company_name || "SmartStock ERP",
      logo_url: comp.logo_url || "",
      address: comp.address || "",
      phone: comp.phone || "",
      email: comp.email || "",
      currency_symbol: comp.currency_symbol || "₹",
      gst_number: comp.gst_number || "",
    });
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/integrations/company", {
        method: "PUT",
        body: JSON.stringify(companyForm),
      });
      toast("Company profile saved", companyForm.company_name, "success");
      await load();
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.new_password !== pwForm.confirm_password) {
      toast("Passwords do not match", "Confirm your new password identically", "error");
      return;
    }
    try {
      await apiRequest("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: pwForm.current_password,
          new_password: pwForm.new_password,
        }),
      });
      toast("Password changed", "Use your new password next time you sign in", "success");
      setPwForm({ current_password: "", new_password: "", confirm_password: "" });
    } catch (err) {
      toast("Password update failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest("/api/integrations/configure", {
        method: "POST",
        body: JSON.stringify(form),
      });
      toast("Integration keys saved", "Live APIs updated", "success");
      setForm({
        serpapi_key: "",
        rapidapi_key: "",
        custom_supplier_api_url: "",
        smtp_host: "",
        smtp_user: "",
        smtp_password: "",
      });
      await load();
    } catch (err) {
      toast("Save failed", err instanceof Error ? err.message : "Error", "error");
    }
  };

  if (!status) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading settings...</div>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings, Company Profile & Security</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage your password, organization branding (₹ INR default), live marketplace APIs, and database status
        </p>
      </div>

      <div className={`grid gap-5 ${isBossOrManager ? "lg:grid-cols-2" : "max-w-xl"}`}>
        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <Lock className="h-4 w-4 text-teal-600" />
            <CardTitle>Change Password ({user?.email})</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <Label>Current Password *</Label>
                <Input
                  type="password"
                  required
                  value={pwForm.current_password}
                  onChange={(e) => setPwForm((f) => ({ ...f, current_password: e.target.value }))}
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <Label>New Password *</Label>
                  <Input
                    type="password"
                    minLength={6}
                    required
                    value={pwForm.new_password}
                    onChange={(e) => setPwForm((f) => ({ ...f, new_password: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Confirm New Password *</Label>
                  <Input
                    type="password"
                    minLength={6}
                    required
                    value={pwForm.confirm_password}
                    onChange={(e) => setPwForm((f) => ({ ...f, confirm_password: e.target.value }))}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit">Update Password</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {isBossOrManager && (
          <Card>
            <CardHeader className="flex flex-row items-center gap-2">
              <Building2 className="h-4 w-4 text-teal-600" />
              <CardTitle>Company Profile & Currency</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveCompany} className="space-y-3">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <Label>Company Name *</Label>
                    <Input
                      required
                      value={companyForm.company_name}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, company_name: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label>Currency</Label>
                    <Input
                      value={companyForm.currency_symbol}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, currency_symbol: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Phone</Label>
                    <Input
                      value={companyForm.phone || ""}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, phone: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label>Email</Label>
                    <Input
                      type="email"
                      value={companyForm.email || ""}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, email: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Company Logo URL (optional)</Label>
                    <Input
                      placeholder="https://.../logo.png"
                      value={companyForm.logo_url || ""}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, logo_url: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label>Company GSTIN</Label>
                    <Input
                      placeholder="29ABCDE1234F1Z5"
                      value={companyForm.gst_number || ""}
                      onChange={(e) => setCompanyForm((f) => ({ ...f, gst_number: e.target.value }))}
                    />
                  </div>
                </div>
                <div>
                  <Label>Registered Address</Label>
                  <Textarea
                    rows={2}
                    value={companyForm.address || ""}
                    onChange={(e) => setCompanyForm((f) => ({ ...f, address: e.target.value }))}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit">Save Company Settings</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>

      {isAdmin && (
        <Card>
          <CardHeader className="flex flex-row items-center gap-2">
            <KeyRound className="h-4 w-4 text-teal-600" />
            <CardTitle>Configure Live E-Commerce & Email Keys</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <Label>SerpAPI Key (Google Shopping India)</Label>
                <Input
                  type="password"
                  placeholder="Enter SERPAPI_KEY"
                  value={form.serpapi_key}
                  onChange={(e) => setForm((f) => ({ ...f, serpapi_key: e.target.value }))}
                />
              </div>
              <div>
                <Label>RapidAPI Key (Real-Time Product Search)</Label>
                <Input
                  type="password"
                  placeholder="Enter RAPIDAPI_KEY"
                  value={form.rapidapi_key}
                  onChange={(e) => setForm((f) => ({ ...f, rapidapi_key: e.target.value }))}
                />
              </div>
              <div>
                <Label>Custom Supplier Endpoint URL</Label>
                <Input
                  placeholder="https://api.supplier.com/products"
                  value={form.custom_supplier_api_url}
                  onChange={(e) => setForm((f) => ({ ...f, custom_supplier_api_url: e.target.value }))}
                />
              </div>
              <div>
                <Label>SMTP Host (Email)</Label>
                <Input
                  placeholder="smtp.gmail.com"
                  value={form.smtp_host}
                  onChange={(e) => setForm((f) => ({ ...f, smtp_host: e.target.value }))}
                />
              </div>
              <div>
                <Label>SMTP Username</Label>
                <Input
                  placeholder="alerts@company.com"
                  value={form.smtp_user}
                  onChange={(e) => setForm((f) => ({ ...f, smtp_user: e.target.value }))}
                />
              </div>
              <div>
                <Label>SMTP Password / App Password</Label>
                <Input
                  type="password"
                  placeholder="App password"
                  value={form.smtp_password}
                  onChange={(e) => setForm((f) => ({ ...f, smtp_password: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                <Button type="submit">Save API Configuration</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid md:grid-cols-2 gap-5">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-teal-600" />
              <CardTitle>Real-Time Price Comparison APIs</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="text-xs space-y-3">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
              <div>
                <div className="font-semibold">SerpAPI Google Shopping</div>
                <p className="text-slate-500">{status.marketplace_apis.serpapi_google_shopping.note}</p>
              </div>
              <Badge tone={status.marketplace_apis.serpapi_google_shopping.configured ? "success" : "warning"}>
                {status.marketplace_apis.serpapi_google_shopping.mode}
              </Badge>
            </div>
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
              <div>
                <div className="font-semibold">RapidAPI Real-Time Product Search</div>
                <p className="text-slate-500">{status.marketplace_apis.rapidapi_product_search.note}</p>
              </div>
              <Badge tone={status.marketplace_apis.rapidapi_product_search.configured ? "success" : "warning"}>
                {status.marketplace_apis.rapidapi_product_search.mode}
              </Badge>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">Manual Verified Store Quote</div>
                <p className="text-slate-500">{status.marketplace_apis.manual_verified_entry.note}</p>
              </div>
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" /> Active
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-teal-600" />
              <CardTitle>Database, Auth & Messaging</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="text-xs space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <span>Database Mode</span>
              <Badge tone={status.database.configured_postgresql ? "success" : "info"}>{status.database.mode}</Badge>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <span className="flex items-center gap-1"><Shield className="h-3.5 w-3.5" /> Auth Mode</span>
              <Badge tone="info">{status.authentication.mode}</Badge>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5" /> Email (SMTP)</span>
              <Badge tone={status.communication_channels.email_smtp.configured ? "success" : "warning"}>
                {status.communication_channels.email_smtp.status}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1"><MessageSquare className="h-3.5 w-3.5" /> WhatsApp Cloud API</span>
              <Badge tone={status.communication_channels.whatsapp_cloud_api.configured ? "success" : "warning"}>
                {status.communication_channels.whatsapp_cloud_api.status}
              </Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
