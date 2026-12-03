const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) || "";
const API_BASE = rawBase.trim().replace(/\/+$/, "");

const TOKEN_KEY = "smartstock_access_token";

export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    const isRemote = Boolean(API_BASE);
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError(
        504,
        isRemote
          ? "Live server took too long to respond (cold start or slow network). Please retry in a few seconds."
          : "Server did not respond in time. Please ensure backend is running on port 8000."
      );
    }
    throw new ApiError(
      503,
      isRemote
        ? "Backend server is waking up or restarting after an update. Wait a few seconds and retry."
        : "Cannot connect to local backend server on port 8000."
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (Array.isArray(body.detail)) {
        detail = body.detail.map((d: { msg?: string }) => d.msg || JSON.stringify(d)).join(", ");
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export async function downloadAuthenticatedFile(path: string, filename: string): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new ApiError(res.status, "Failed to download file");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function downloadReportFile(
  reportType: string,
  format: "csv" | "xlsx" | "pdf",
  filters?: { start_date?: string; end_date?: string; product_id?: string | number; q?: string }
): Promise<void> {
  const params = new URLSearchParams({ file_format: format });
  if (filters?.start_date) params.set("start_date", filters.start_date);
  if (filters?.end_date) params.set("end_date", filters.end_date);
  if (filters?.product_id) params.set("product_id", String(filters.product_id));
  if (filters?.q) params.set("q", filters.q);
  return downloadAuthenticatedFile(
    `/api/reports/download/${reportType}?${params.toString()}`,
    `smartstock_${reportType}.${format}`
  );
}
