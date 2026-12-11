import type { Permission } from "@/lib/permissions/keys";

export type ModuleDef = {
  title: string;
  description: string;
  phase: 2 | 3 | 4 | 5 | 6;
  /** User needs at least one of these to open the module. */
  anyOf: readonly Permission[];
  /** Tables already created by the Phase 1 migrations that this module will use. */
  tables: readonly string[];
};

export const MODULES = {
  "paper-trail": {
    title: "Paper Trail",
    description: "Register documents and follow each one from receipt to completion.",
    phase: 3,
    anyOf: ["documents.view", "documents.view_all", "documents.view_registry", "documents.register"],
    tables: ["documents", "document_transactions", "document_attachments"],
  },
  "incoming-documents": {
    title: "Incoming Documents",
    description: "Register and receive documents arriving from outside or from other departments.",
    phase: 3,
    anyOf: ["documents.view", "documents.view_all", "documents.view_registry", "documents.register"],
    tables: ["documents", "document_transactions"],
  },
  "outgoing-documents": {
    title: "Outgoing Documents",
    description: "Register and release documents leaving the organization.",
    phase: 3,
    anyOf: ["documents.view", "documents.view_all", "documents.view_registry", "documents.register"],
    tables: ["documents", "document_transactions"],
  },
  "document-registry": {
    title: "Document Registry",
    description: "Search and filter every document you are authorized to see.",
    phase: 3,
    anyOf: ["documents.view", "documents.view_all", "documents.view_registry"],
    tables: ["documents", "document_types"],
  },
  "document-routing": {
    title: "Document Routing",
    description: "Forward, assign, receive, approve and return documents.",
    phase: 3,
    anyOf: ["documents.forward", "documents.receive", "documents.assign", "documents.approve"],
    tables: ["documents", "document_assignments", "document_approvals", "document_transactions"],
  },
  "qr-tracking": {
    title: "QR Code Tracking",
    description: "Scan document QR codes, print labels and review scan history.",
    phase: 4,
    anyOf: ["qr.scan", "qr.generate"],
    tables: ["document_qr_codes", "document_scan_logs"],
  },
  "aging-monitor": {
    title: "Document Aging Monitor",
    description: "Find delayed, overdue and critical documents before they are forgotten.",
    phase: 5,
    anyOf: ["aging.view", "aging.view_all"],
    tables: ["document_aging_history", "aging_threshold_settings", "aging_notification_logs"],
  },
  accountability: {
    title: "Document Accountability",
    description: "See who holds each document, since when, and who handled it before.",
    phase: 5,
    anyOf: ["accountability.view", "accountability.view_all"],
    tables: ["document_assignments", "document_aging_history", "document_transactions"],
  },
  departments: {
    title: "Departments",
    description: "Create departments, assign heads and staff, and review department activity.",
    phase: 2,
    anyOf: ["departments.view", "departments.manage"],
    tables: ["departments", "user_departments"],
  },
  "provincial-departments": {
    title: "Provincial Departments",
    description: "Maintain the list of Provincial Government departments that papers are forwarded to.",
    phase: 2,
    anyOf: ["provincial_departments.view", "provincial_departments.manage"],
    tables: ["provincial_departments"],
  },
  users: {
    title: "User Management",
    description: "Create accounts, assign roles and departments, and review user activity.",
    phase: 2,
    anyOf: ["users.view", "users.view_all", "users.manage"],
    tables: ["profiles", "user_departments", "user_permission_overrides"],
  },
  roles: {
    title: "Roles and Permissions",
    description: "Configure what each role, and each individual user, is allowed to do.",
    phase: 2,
    anyOf: ["roles.manage", "permissions.manage"],
    tables: ["roles", "permissions", "role_permissions", "user_permission_overrides"],
  },
  "audit-trail": {
    title: "Audit Trail",
    description: "Search, filter and export the append-only record of system activity.",
    phase: 6,
    anyOf: ["audit.view_department", "audit.view_all"],
    tables: ["audit_logs"],
  },
  reports: {
    title: "Reports and Analytics",
    description: "Generate registry, routing, accountability and summary reports with PDF and CSV export.",
    phase: 6,
    anyOf: ["reports.view", "reports.view_all"],
    tables: ["documents", "document_transactions", "audit_logs"],
  },
  "reports/qr-scans": {
    title: "QR Scan Reports",
    description: "Review who scanned which document, when, and from which department.",
    phase: 6,
    anyOf: ["qr.view_logs"],
    tables: ["document_scan_logs"],
  },
  "reports/aging": {
    title: "Aging Reports",
    description: "Department and employee accountability reports based on document aging.",
    phase: 6,
    anyOf: ["aging.view_all", "reports.view", "reports.view_all"],
    tables: ["document_aging_history", "aging_threshold_settings"],
  },
  settings: {
    title: "System Settings",
    description: "Organization details, tracking number format, aging thresholds and notification rules.",
    phase: 2,
    anyOf: ["settings.manage", "categories.manage", "aging.configure"],
    tables: ["system_settings", "aging_threshold_settings", "document_types"],
  },
} as const satisfies Record<string, ModuleDef>;

export type ModuleSlug = keyof typeof MODULES;
