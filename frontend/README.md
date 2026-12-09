# Frontend

The web app lives in [`../client`](../client) (React 18 + Vite). This folder is a pointer to match the project plan.

## Structure

```
client/src/
  api/          one small module per API area, all built on ApiClient.js
  components/   ui/ (Button, Input, Select, DataTable, Pagination, CapsuleCard, Modal, ...), charts/ (LineChart),
                files/ (FileCard, FileFilterBar), common/ (PermissionGate, ConfirmDialog, ...)
  hooks/        useAuth, useCan(module, action), useDashboardWidgets, ...
  layouts/      AppLayout, Sidebar, Topbar, AuthLayout
  pages/        one folder per feature (dashboard, classes, marks, files, notices, attendance, ...)
  routes/       AppRoutes, ProtectedRoute, RoleRoute (role- and permission-gated routes)
  styles/       tokens.css (design tokens), theme.css, classroom.css, components.css, charts.js (chart palette and helpers)
  utils/        constants.js (roles, labels, page sizes) and formatters
```

## Commands

`npm run dev` (http://localhost:5174, proxies `/api` to the server) and `npm run build` from the project root.

Menu items and routes are gated by the same permission matrix the API enforces; hiding a button is a convenience, the server remains the authority.
