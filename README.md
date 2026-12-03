# SmartStock ERP – Inventory & Procurement Management System

Full-stack enterprise Inventory & Procurement ERP built with **React + TypeScript + Tailwind CSS + Recharts** and **Python FastAPI + SQLAlchemy + Supabase PostgreSQL / Auth**.

## Architecture Highlights
- **21-Table Relational Schema**: Ready-to-run Supabase PostgreSQL migrations in [001_smartstock_schema.sql](supabase/migrations/001_smartstock_schema.sql) and [002_seed_data.sql](supabase/migrations/002_seed_data.sql), plus zero-config local SQLite fallback for instant local startup.
- **Role-Based Access Control (2 Roles)**:
  - **Manager** (`manager@smartstock.erp` / `Manager@123`)
  - **Boss** (`boss@smartstock.erp` / `Boss@123`)
- **Enforced Real-World Business Rules**:
  1. Checks all internal warehouses, godowns, stockrooms, and bulk storage racks before recommending external purchase.
  2. Calculates exact shortage quantities when partial stock is available.
  3. Intelligent Price Comparison Engine calculates unit price, GST, shipping, total landed cost, savings vs regular vendor, and composite **Best Value** score (never blindly picking the lowest advertised price).
  4. Never fabricates live marketplace prices: uses configured APIs (`SERPAPI_KEY`, `CUSTOM_SUPPLIER_API_URL`) or clearly tagged verified manual marketplace quotes.
  5. Enforces Boss-only approval before Purchase Order generation, never auto-approves or auto-pays, and updates inventory **only** after physical Goods Receipt (GRN) verification.
- **Reports**: Server-generated downloadable **PDF**, **Excel (.xlsx)**, and **CSV** exports.

## Quick Start (Local Development)

### 1. Start Backend (FastAPI)
```powershell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
API docs available at `http://localhost:8000/docs`.

### 2. Start Frontend (React + Vite)
```powershell
cd frontend
npm run dev
```
Open `http://localhost:5173`.

## Switching to Supabase PostgreSQL & Supabase Auth
1. Run `supabase/migrations/001_smartstock_schema.sql` and `002_seed_data.sql` in your Supabase SQL Editor.
2. Copy `.env.example` to `.env` and fill `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_JWT_SECRET`.
3. Optionally configure `SERPAPI_KEY`, `SMTP_*`, and `WHATSAPP_*` for live external integrations.
