import type { Permission } from "@/lib/permissions/keys";

export type SessionDepartment = { id: string; name: string; code: string; isPrimary: boolean };

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  username: string | null;
  employeeId: string | null;
  positionTitle: string | null;
  avatarPath: string | null;
  roleKey: string;
  roleName: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  departments: SessionDepartment[];
  primaryDepartment: SessionDepartment | null;
  permissions: Permission[];
};
